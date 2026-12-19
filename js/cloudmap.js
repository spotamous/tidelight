// Tidelight: cloud map (7.9, redrawn for 8.0). Cloud over a zoomable map, hour by hour for four days.
// Cloud is read for a grid of points across whatever's on screen and blended smoothly between them; 8.0
// draws it from real cloud artwork seen from above (cloudsat.js), with rain as radar-style cells.
import { esc, fmtTime, fmtDay, clamp, toast } from './util.js?v=8.21';
import { S } from './core.js?v=8.21';
import { fetchCloudPoints, cloudPoint, loadCloudCache, CLOUD_MODELS, placeName } from './api.js?v=8.21';
import { openHereAt } from './here.js?v=8.21';
import { openSpotDetail } from './spots.js?v=8.21';
import { compass16, COMPASS_NAME } from './seas.js?v=8.21';
import { drawLightScene } from './lightscene.js?v=8.21';
import { loadCloudArt, loadCloudTex, loadFogTex, paintCloudsArt, paintFog, paintRain } from './cloudsat.js?v=8.21';
import { STORM_POINTS } from './storms.js?v=8.21';

const LAYERS = { low: [79, 209, 165], mid: [167, 139, 250], high: [96, 165, 250], total: [214, 220, 226], fog: [203, 213, 225] };   // the card's dots and bars
const LABEL = { low: 'Low', mid: 'Mid', high: 'High', total: 'Total', fog: 'Fog' };
const CUT = 15;   // under this much cover, draw nothing: keeps edges sharp and the clear sky clear
const alphaOf = v => (v == null || v < CUT ? 0 : 0.26 + 0.5 * ((v - CUT) / (100 - CUT)));
// Sample on the weather model's own grid. Asking for points closer together than the model's grid
// just returns the same value several times, which paints as square blocks.
const RES = { best_match: 0.25, ecmwf_ifs025: 0.25, gfs_seamless: 0.25, icon_seamless: 0.125, bom_access_global: 0.15 };
const MULT = [1, 2, 3, 4, 6, 8, 12];
const MAX_PTS = 200;

let cm = null;   // the open map's state

const pref = (k, d) => { try { const v = localStorage.getItem(`tidelight:cm:${k}`); return v == null ? d : JSON.parse(v); } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(`tidelight:cm:${k}`, JSON.stringify(v)); } catch {} };

const mercY = lat => Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360));
const latOfY = y => (2 * Math.atan(Math.exp(y)) - Math.PI / 2) * 180 / Math.PI;

export function openCloudMap({ t = null, lat = null, lon = null, zoom = null } = {}) {
  if (!window.L) { import('./core.js?v=8.21').then(m => m.openSheet('<h2>Cloud map</h2><p class="muted">The map library didn\'t load. Check your connection and try again.</p>')); return; }
  closeCloudMap();
  const st = S();
  const c = lat != null ? { lat, lon } : st.settings.home || st.spots[0] || { lat: -37.8, lon: 144.96 };
  const el = document.createElement('div');
  el.className = 'cm';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', 'Cloud map');
  el.innerHTML = `
    <div class="cm-map" id="cmMap"></div>
    <div class="cm-top">
      <button class="cm-round" data-cm="close" aria-label="Close cloud map"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
      <h1 class="cm-title">Cloud map</h1>
      <label class="cm-model"><span class="sr-only">Weather model</span><select data-cm="model">${CLOUD_MODELS.map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('')}</select></label>
    </div>
    <div class="cm-layers" role="group" aria-label="Cloud layers">
      ${['low', 'mid', 'high'].map(k => `<button data-layer="${k}">${LABEL[k]}</button>`).join('')}
      <button data-layer="total">Total</button>
      <button data-layer="fog">Fog</button>
    </div>
    <p class="cm-status" aria-live="polite" hidden></p>
    <div class="cm-panel">
      <button class="cm-lp" data-cm="light" aria-label="Show the light path: a side view of the sun, the cloud and you"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M3 18h18"/><path d="M7 18a5 5 0 0 1 10 0"/><path d="M12 9V7M6.5 11.5 5 10M17.5 11.5 19 10"/><path d="M2.5 13.5c4-3.5 8-5 12.5-5" stroke-dasharray="1.6 2.4"/></svg><span>Light path</span></button>
      <div class="cm-time">
        <div><b class="cm-clock num" id="cmClock">–</b><small id="cmDay"></small></div>
        <div class="cm-steps">
          <button class="cm-round" data-cm="back" aria-label="One hour back">−1h</button>
          <button class="cm-round cm-play" data-cm="play" aria-label="Play"><svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M7 4l13 8-13 8z"/></svg></button>
          <button class="cm-round" data-cm="fwd" aria-label="One hour on">+1h</button>
        </div>
      </div>
      <div class="cm-track"><div class="cm-sun" id="cmSun" aria-hidden="true"></div><input type="range" id="cmRange" min="0" max="0" value="0" aria-label="Forecast hour"></div>
      <div class="cm-days" id="cmDays" aria-hidden="true"></div>
      <p class="cm-key"><span class="cm-key-c"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M7.5 18.5h9.8a4.2 4.2 0 0 0 .6-8.4 5.8 5.8 0 0 0-11.2-1.2A4.8 4.8 0 0 0 7.5 18.5z"/></svg>Cloud</span><span class="cm-key-r"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M8 6l-3 12M13 6l-3 12M18 6l-3 12"/></svg>Rain</span><span>Light</span><i class="cm-key-bar" aria-hidden="true"></i><span>Heavy</span><span class="cm-key-f"><i aria-hidden="true"></i>Fog</span></p><p class="cm-key cm-key-note">Thin cloud breaks into patches; thick cloud shows whole. Ticks mark sunrise and sunset.</p>
    </div>
    <div class="cm-card" id="cmCard" hidden></div>`;
  document.body.appendChild(el);
  document.body.classList.add('noscroll');

  const map = window.L.map(el.querySelector('#cmMap'), { zoomControl: false, attributionControl: false, minZoom: 4, maxZoom: 11 }).setView([c.lat, c.lon], zoom || 7);
  window.L.control.attribution({ position: 'topright', prefix: false }).addTo(map);
  window.L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 11, className: 'v8-tiles', attribution: '&copy; OpenStreetMap · Cloud: Open-Meteo' }).addTo(map);
  const rainCanvas = document.createElement('canvas');
  rainCanvas.className = 'cm-canvas cm-rain';
  map.getContainer().appendChild(rainCanvas);
  const canvas = document.createElement('canvas');
  canvas.className = 'cm-canvas';
  map.getContainer().appendChild(canvas);
  // Place names sit above the cloud (Leaflet's own labels sit under it), so you can always tell where you're looking.
  const labels = document.createElement('div');
  labels.className = 'cm-labels';
  labels.setAttribute('aria-hidden', 'true');
  map.getContainer().appendChild(labels);
  const places = [
    ...st.spots.map(sp => ({ name: sp.name, lat: sp.lat, lon: sp.lon, spot: true })),
    ...[...STORM_POINTS, ...EXTRA_TOWNS].filter(p => !st.spots.some(sp => Math.abs(sp.lat - p.lat) < 0.05 && Math.abs(sp.lon - p.lon) < 0.05))
      .map(p => ({ ...p, big: BIG_TOWNS.has(p.name) })),
  ];
  labels.innerHTML = places.map((p, i) => `<span class="cm-lab ${p.spot ? 'spot' : p.big ? 'big' : ''}" data-i="${i}">${p.spot ? '<i></i>' : ''}${esc(p.name)}</span>`).join('');
  const labEls = [...labels.children];
  const widths = labEls.map(el => el.offsetWidth || 0);
  // Your spots first, then the big towns, then the rest. A label that would sit on top of one already
  // placed tries the other side of its dot, and a town that still doesn't fit is left out.
  const order = places.map((p, i) => i).sort((i, j) => (places[j].spot - places[i].spot) || (places[j].big - places[i].big));
  const placeLabels = () => {
    const z = map.getZoom(), size = map.getSize(), taken = [];
    const hits = r => taken.some(q => r.x < q.x + q.w && q.x < r.x + r.w && r.y < q.y + q.h && q.y < r.y + r.h);
    for (const i of order) {
      const p = places[i], el = labEls[i];
      const show = p.spot || (p.big ? z >= 5 : z >= 7);
      const pt = show ? map.latLngToContainerPoint([p.lat, p.lon]) : null;
      if (!pt || pt.x < -80 || pt.y < -20 || pt.x > size.x + 20 || pt.y > size.y + 20) { el.hidden = true; continue; }
      const w = widths[i] || (widths[i] = (el.hidden = false, el.offsetWidth)), h = p.spot ? 22 : 16;
      // Beside the dot on the right, then the left; spots may also step up or down to stay readable.
      const tries = [[0, 0, 'r'], [0, 0, 'l'], ...(p.spot ? [[0, -h - 2, 'r'], [0, h + 2, 'r'], [0, -h - 2, 'l'], [0, h + 2, 'l']] : [])];
      const box = ([, dy, sd]) => ({ x: sd === 'r' ? pt.x - 8 : pt.x - w + 6, y: pt.y - h / 2 + dy, w: w + 4, h });
      const pick = tries.find(t => !hits(box(t))) || (p.spot ? tries[0] : null);
      if (!pick) { el.hidden = true; continue; }
      const b = box(pick);
      taken.push(b);
      el.hidden = false;
      el.classList.toggle('left', pick[2] === 'l');
      el.style.transform = `translate(${Math.round(pick[2] === 'r' ? pt.x : pt.x - w + 6)}px, ${Math.round(pt.y + pick[1])}px)`;
    }
  };
  map.on('move zoom zoomend resize viewreset', placeLabels);
  placeLabels();

  cm = { el, map, canvas, rainCanvas, model: pref('model', 'best_match'), layers: { fog: true, ...pref('layers', { low: true, mid: true, high: true, total: false }) }, want: t, times: [], idx: 0, grid: null, play: null, anchor: null, seq: 0 };
  el.querySelector('[data-cm="model"]').value = cm.model;
  drawLayerButtons();

  el.querySelector('[data-cm="close"]').onclick = closeCloudMap;
  el.querySelector('[data-cm="model"]').onchange = e => { cm.model = e.target.value; save('model', cm.model); load(); };
  el.querySelectorAll('[data-layer]').forEach(b => b.onclick = () => {
    const k = b.dataset.layer, L = cm.layers;
    // 8.16: fog can be shown on its own. Cloud layers can all be turned off while Fog is on;
    // something always stays on, so the map is never empty.
    const anyCloud = x => x.total || x.low || x.mid || x.high;
    if (k === 'fog') { cm.layers = { ...L, fog: !L.fog }; if (!cm.layers.fog && !anyCloud(cm.layers)) Object.assign(cm.layers, { low: true, mid: true, high: true }); }
    else if (k === 'total') { const on = !L.total; cm.layers = { ...L, low: !on, mid: !on, high: !on, total: on }; }
    else { L[k] = !L[k]; L.total = false; if (!anyCloud(L) && !L.fog) L[k] = true; }
    const only = cm.layers.fog && !anyCloud(cm.layers);
    if (only && !cm.fogOnlyHinted) { cm.fogOnlyHinted = true; toast('Showing fog only.'); }
    save('layers', cm.layers); drawLayerButtons(); paint(); refreshCard();
  });
  const range = el.querySelector('#cmRange');
  range.oninput = () => { setIdx(+range.value); };
  el.querySelector('[data-cm="back"]').onclick = () => setIdx(cm.idx - 1);
  el.querySelector('[data-cm="fwd"]').onclick = () => setIdx(cm.idx + 1);
  el.querySelector('[data-cm="play"]').onclick = togglePlay;
  el.addEventListener('keydown', e => { if (e.key === 'Escape') closeCloudMap(); });

  // While panning, slide the painted layer along; repaint when the map settles.
  map.on('movestart', () => { cm.anchor = cm.anchor || { ll: map.containerPointToLatLng([0, 0]) }; });
  map.on('move', () => { if (!cm.anchor) return; const p = map.latLngToContainerPoint(cm.anchor.ll); canvas.style.transform = rainCanvas.style.transform = `translate(${p.x}px, ${p.y}px)`; });
  map.on('zoomstart', () => { canvas.style.opacity = rainCanvas.style.opacity = '0'; });
  map.on('moveend', () => { canvas.style.transform = rainCanvas.style.transform = ''; canvas.style.opacity = rainCanvas.style.opacity = ''; cm.anchor = null; load(); });
  map.on('click', e => showPoint(e.latlng.lat, e.latlng.lng));
  // The light path, without having to know you can tap the map: start from home, or the middle of the map.
  el.querySelector('[data-cm="light"]').onclick = () => {
    const h = S().settings.home, size = map.getSize();
    const hp = h ? map.latLngToContainerPoint([h.lat, h.lon]) : null;
    const onScreen = hp && hp.x >= 0 && hp.y >= 0 && hp.x <= size.x && hp.y <= size.y;
    const at = onScreen ? { lat: h.lat, lng: h.lon } : map.getCenter();
    showPoint(at.lat, at.lng);
    try { localStorage.setItem('tidelight:lpSeen', '1'); } catch {}
    el.querySelector('.cm-lp')?.classList.remove('new');
  };
  try { if (!localStorage.getItem('tidelight:lpSeen')) el.querySelector('.cm-lp').classList.add('new'); } catch {}
  window.addEventListener('resize', onResize);
  el.querySelector('[data-cm="close"]').focus();
  load();
  Promise.all([loadCloudArt(), loadCloudTex(), loadFogTex()]).then(() => paint());
}
function onResize() { if (cm) { cm.map.invalidateSize(); paint(); } }
export function closeCloudMap() {
  if (!cm) return;
  clearInterval(cm.play);
  clearTimeout(cm.retry);
  window.removeEventListener('resize', onResize);
  try { cm.map.remove(); } catch {}
  cm.el.remove();
  cm = null;
  document.body.classList.remove('noscroll');
}
function drawLayerButtons() {
  cm.el.querySelectorAll('[data-layer]').forEach(b => { const on = !!cm.layers[b.dataset.layer]; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
}
function status(msg) { const s = cm.el.querySelector('.cm-status'); s.hidden = !msg; s.textContent = msg || ''; }

/* ---------- the grid for what's on screen ---------- */
function gridFor() {
  const b = cm.map.getBounds();
  return gridForBounds({ s: b.getSouth(), n: b.getNorth(), w: b.getWest(), e: b.getEast() }, cm.model);
}
// The grid of points for an area: on the model's own grid, as fine as MAX_PTS allows, with a margin.
function gridForBounds({ s, n, w, e }, model, maxPts = MAX_PTS, minMult = 1) {
  const padLat = (n - s) * 0.15, padLon = (e - w) * 0.15;
  const area = (n - s + 2 * padLat) * (e - w + 2 * padLon);
  const res = RES[model] || 0.25;
  const step = +(res * (MULT.find(m => m >= minMult && area / ((res * m) ** 2) <= maxPts) || 16)).toFixed(3);
  const lat0 = Math.floor((s - padLat) / step) * step, lat1 = Math.ceil((n + padLat) / step) * step;
  const lon0 = Math.floor((w - padLon) / step) * step, lon1 = Math.ceil((e + padLon) / step) * step;
  const lats = [], lons = [];
  for (let k = 0, la = lat1; la >= lat0 - 1e-9; k++, la = lat1 - k * step) lats.push(+la.toFixed(3));   // north to south
  for (let k = 0, lo = lon0; lo <= lon1 + 1e-9; k++, lo = lon0 + k * step) lons.push(+lo.toFixed(3));
  return { step, lats, lons, bounds: { s, n, w, e } };
}
// A rough grid over the same area that fits in one round of requests: it comes back in about a second and
// shows straight away. Its points are on the fine grid too, so none of it is fetched twice.
function coarseOf(g, model) {
  const res = RES[model] || 0.25, mult = Math.round(g.step / res);
  return gridForBounds(g.bounds, model, 150, mult * 2);
}
const ptsOf = g => g.lats.flatMap(la => g.lons.map(lo => ({ lat: la, lon: lo })));
const missingIn = (g, model) => ptsOf(g).filter(p => !cloudPoint(model, p.lat, p.lon)).length;

async function load() {
  if (!cm) return;
  const seq = ++cm.seq;
  await loadCloudCache();
  if (!cm || seq !== cm.seq) return;
  const g = gridFor();
  // Repaint straight away from what's already loaded (the last view plus its margin), so the cloud stays
  // pinned to the map while the new view loads. It used to sit where it was on screen until then.
  if (cm.grid && cm.times.length) paint();
  let failed = 0;
  const fine = missingIn(g, cm.model), total = g.lats.length * g.lons.length;
  if (fine) {
    // Rough map first, if the fine one is mostly missing.
    const c = coarseOf(g, cm.model);
    // Only worth it when the detail needs more than one round of requests (two batches of 80 at once).
    if (fine > total / 2 && fine > 160 && c.step > g.step) {
      if (missingIn(c, cm.model)) status('Reading the cloud…');
      try { await fetchCloudPoints(ptsOf(c), cm.model); } catch {}
      if (!cm || seq !== cm.seq) return;
      cm.coarse = c; cm.grid = g; setupTimes(); paint();
    } else if (!cm.coarse || cm.coarse.step <= g.step) cm.coarse = null;
    cm.grid = g;
    status('Sharpening…');
    // Then the detail, drawn batch by batch (gaps filled from the rough map until they arrive).
    let pending = false;
    const onBatch = () => { if (pending || !cm || seq !== cm.seq) return; pending = true; setTimeout(() => { pending = false; if (cm && seq === cm.seq) { setupTimes(); paint(); } }, 250); };
    try { failed = await fetchCloudPoints(ptsOf(g), cm.model, { onBatch }); status(failed ? 'Part of the map is still loading…' : ''); }
    catch (e) { failed = 1; if (seq === cm?.seq) status(e.message || "Couldn't read the cloud here."); }
  } else status('');
  if (!cm || seq !== cm.seq) return;   // closed or moved on while loading (8.11: this used to throw)
  clearTimeout(cm.retry);
  if (failed) cm.retry = setTimeout(() => { if (cm && seq === cm.seq) load(); }, 20000);
  cm.grid = g;
  setupTimes();
  paint();
  refreshCard();
}

// Load the cloud around home in the background while the Forecast page is open, so the map is ready
// when it's opened. At most every 45 minutes, and not on a data saver.
const lastPrefetch = new Map();
export function prefetchCloud(centres = []) {
  if (cm || navigator.connection?.saveData || !navigator.onLine) return;
  const st = S();
  // Where the map will open: the session you're looking at, and home. At most every 45 minutes each.
  const list = [...centres, st.settings.home || st.spots[0]].filter(c => c && c.lat != null)
    .filter((c, i, a) => a.findIndex(d => Math.abs(d.lat - c.lat) < 0.3 && Math.abs(d.lon - c.lon) < 0.3) === i)
    .filter(c => Date.now() - (lastPrefetch.get(`${c.lat.toFixed(1)},${c.lon.toFixed(1)}`) || 0) > 45 * 60e3);
  if (!list.length) return;
  const model = pref('model', 'best_match'), z = 7, W = 256 * 2 ** z;
  const w = window.innerWidth || 390, h = window.innerHeight || 800;
  const lonAt = px => px / W * 360 - 180, latAt = py => latOfY((0.5 - py / W) * 2 * Math.PI);
  const run = async () => {
    for (const c of list) {
      lastPrefetch.set(`${c.lat.toFixed(1)},${c.lon.toFixed(1)}`, Date.now());
      const x = (c.lon + 180) / 360 * W, y = (0.5 - mercY(c.lat) / (2 * Math.PI)) * W;
      const g = gridForBounds({ s: latAt(y + h / 2), n: latAt(y - h / 2), w: lonAt(x - w / 2), e: lonAt(x + w / 2) }, model);
      try { await fetchCloudPoints(ptsOf(g), model); } catch {}
    }
  };
  (window.requestIdleCallback || (f => setTimeout(f, 1500)))(() => run(), { timeout: 3000 });
}

/* ---------- time ---------- */
function setupTimes() {
  const ref = cloudPoint(cm.model, cm.grid.lats[Math.floor(cm.grid.lats.length / 2)], cm.grid.lons[Math.floor(cm.grid.lons.length / 2)])
    || [cm.grid, cm.coarse].filter(Boolean).flatMap(g => g.lats.flatMap(la => g.lons.map(lo => cloudPoint(cm.model, la, lo)))).find(Boolean);
  if (!ref) return;
  const now = Date.now() / 1000;
  const times = ref.time.filter(t => t >= now - 3600);
  const changed = times[0] !== cm.times[0] || times.length !== cm.times.length;
  if (changed) {
    const keep = cm.times[cm.idx];
    cm.times = times;
    cm.offset = cm.offset ?? -new Date().getTimezoneOffset() * 60;
    const target = cm.want ?? keep ?? now;
    cm.want = null;
    cm.idx = Math.max(0, times.findIndex((t, i) => i === times.length - 1 || Math.abs(t - target) <= 1800 || t > target));
    const r = cm.el.querySelector('#cmRange');
    r.max = String(times.length - 1);
    drawTrack();
  }
  showTime();
}
function setIdx(i) {
  if (!cm || !cm.times.length) return;
  cm.idx = clamp(i, 0, cm.times.length - 1);
  showTime(); paint(); refreshCard();
}
function showTime() {
  const t = cm.times[cm.idx];
  if (t == null) return;
  const r = cm.el.querySelector('#cmRange');
  r.value = String(cm.idx);
  r.style.setProperty('--val', `${(cm.idx / Math.max(1, cm.times.length - 1) * 100).toFixed(1)}%`);
  r.setAttribute('aria-valuetext', `${fmtDay(t, cm.offset)} ${fmtTime(t, cm.offset)}`);
  cm.el.querySelector('#cmClock').textContent = fmtTime(t, cm.offset);
  const sun = sunNear(t);
  cm.el.querySelector('#cmDay').textContent = `${fmtDay(t, cm.offset)}${sun ? ` · ${sun}` : ''}`;
}
function sunNear(t) {
  const SC = window.SunCalc;
  if (!SC) return '';
  const c = cm.map.getCenter();
  const T = SC.getTimes(new Date(t * 1000), c.lat, c.lng);
  for (const [k, w] of [['sunrise', 'sunrise'], ['sunset', 'sunset']]) { const x = T[k]?.getTime() / 1000; if (x && Math.abs(x - t) <= 1800) return w; }
  return '';
}
function drawTrack() {
  const SC = window.SunCalc, ts = cm.times;
  if (!ts.length) return;
  const span = ts[ts.length - 1] - ts[0] || 1, pos = x => ((x - ts[0]) / span * 100).toFixed(2);
  const c = cm.map.getCenter();
  const ticks = [], days = [];
  for (let d = 0; d < 6; d++) {
    const at = ts[0] + d * 86400;
    if (SC) { const T = SC.getTimes(new Date(at * 1000), c.lat, c.lng); for (const k of ['sunrise', 'sunset']) { const x = T[k]?.getTime() / 1000; if (x >= ts[0] && x <= ts[ts.length - 1]) ticks.push(`<span class="${k}" style="left:${pos(x)}%"></span>`); } }
  }
  const mid = t => { const d = new Date((t + cm.offset) * 1000); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) / 1000 - cm.offset; };
  for (let m = mid(ts[0]) + 86400; m < ts[ts.length - 1]; m += 86400) if (+pos(m + 43200) <= 93) days.push(`<span style="left:${pos(m + 43200)}%">${esc(new Date((m + cm.offset) * 1000).toUTCString().slice(0, 3).toUpperCase())} ${new Date((m + cm.offset) * 1000).getUTCDate()}</span>`);
  cm.el.querySelector('#cmSun').innerHTML = ticks.join('');
  cm.el.querySelector('#cmDays').innerHTML = days.join('');
}
function togglePlay() {
  const b = cm.el.querySelector('[data-cm="play"]');
  if (cm.play) { clearInterval(cm.play); cm.play = null; b.setAttribute('aria-label', 'Play'); b.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M7 4l13 8-13 8z"/></svg>'; return; }
  if (cm.idx >= cm.times.length - 1) setIdx(0);
  b.setAttribute('aria-label', 'Pause');
  b.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M6 4h4v16H6zM14 4h4v16h-4z"/></svg>';
  cm.play = setInterval(() => { if (!cm) return; if (cm.idx >= cm.times.length - 1) togglePlay(); else setIdx(cm.idx + 1); }, 650);
}

/* ---------- painting ---------- */
// While the detail loads: a missing fine point borrows its value from the rough grid around it.
function coarseAt(k, lat, lon, t) {
  const c = cm.coarse;
  if (!c) return null;
  const r = (c.lats[0] - lat) / c.step, q = (lon - c.lons[0]) / c.step, r0 = Math.floor(r), q0 = Math.floor(q);
  if (r0 < 0 || q0 < 0 || r0 >= c.lats.length - 1 || q0 >= c.lons.length - 1) return null;
  const v = (i, j) => { const p = cloudPoint(cm.model, c.lats[i], c.lons[j]); const x = p ? p.time.indexOf(t) : -1; return x >= 0 ? (p[k] ? p[k][x] : 0) : null; };
  const a = v(r0, q0), b = v(r0, q0 + 1), cc = v(r0 + 1, q0), d = v(r0 + 1, q0 + 1);
  if (a == null || b == null || cc == null || d == null) return null;
  const fr = r - r0, fq = q - q0;
  return (a * (1 - fq) + b * fq) * (1 - fr) + (cc * (1 - fq) + d * fq) * fr;
}
function valuesAt(t) {
  // One 2D array per layer for the hour, rows north→south, columns west→east.
  const g = cm.grid, out = { low: [], mid: [], high: [], total: [], rain: [], fog: [] };
  for (const la of g.lats) {
    const rows = { low: [], mid: [], high: [], total: [], rain: [], fog: [] };
    for (const lo of g.lons) {
      const p = cloudPoint(cm.model, la, lo);
      const i = p ? p.time.indexOf(t) : -1;
      for (const k in rows) rows[k].push(i >= 0 ? (p[k] ? p[k][i] : 0) : coarseAt(k, la, lo, t));
    }
    for (const k in out) out[k].push(rows[k]);
  }
  return out;
}
// Catmull-Rom weights: smooth curves through the grid points, so cloud edges come out as clean
// curves rather than the diamonds and steps that straight-line blending leaves on a coarse grid.
function cubicW(t) {
  const t2 = t * t, t3 = t2 * t;
  return [(-t3 + 2 * t2 - t) / 2, (3 * t3 - 5 * t2 + 2) / 2, (-3 * t3 + 4 * t2 + t) / 2, (t3 - t2) / 2];
}
function axis(f, n) {
  // For each pixel along one axis: the four grid indices around it and their weights (or null off-grid).
  return Array.from(f, v => {
    const i = Math.floor(v);
    if (!(i >= 0) || i >= n - 1) return null;   // also off-grid when the map has no size yet (NaN)
    const w = cubicW(v - i), idx = [i - 1, i, i + 1, i + 2].map(k => Math.min(n - 1, Math.max(0, k)));
    return { idx, w, i, t: v - i };
  });
}
const BIG_TOWNS = new Set(['Denpasar', 'Melbourne', 'Geelong', 'Ballarat', 'Bendigo', 'Mildura', 'Warrnambool', 'Shepparton', 'Traralgon', 'Horsham', 'Wodonga', 'Sale', 'Bairnsdale', 'Hamilton', 'Portland']);
const EXTRA_TOWNS = [
  { name: 'Portland', lat: -38.34, lon: 141.6 }, { name: 'Port Campbell', lat: -38.62, lon: 142.99 }, { name: 'Apollo Bay', lat: -38.76, lon: 143.67 },
  { name: 'Lorne', lat: -38.54, lon: 143.97 }, { name: 'Cowes', lat: -38.45, lon: 145.24 }, { name: 'Halls Gap', lat: -37.14, lon: 142.52 },
  { name: 'Daylesford', lat: -37.35, lon: 144.14 }, { name: 'Mansfield', lat: -37.05, lon: 146.08 }, { name: 'Bright', lat: -36.73, lon: 146.96 },
  { name: 'Marysville', lat: -37.51, lon: 145.75 }, { name: 'Lakes Entrance', lat: -37.88, lon: 147.98 }, { name: 'Mount Gambier', lat: -37.83, lon: 140.78 },
  // 8.18: Bali, for Tyson's trip and anyone else shooting there
  { name: 'Denpasar', lat: -8.65, lon: 115.22 }, { name: 'Ubud', lat: -8.507, lon: 115.263 }, { name: 'Canggu', lat: -8.647, lon: 115.138 }, { name: 'Uluwatu', lat: -8.829, lon: 115.085 },
  { name: 'Sanur', lat: -8.69, lon: 115.262 }, { name: 'Tanah Lot', lat: -8.621, lon: 115.087 }, { name: 'Mount Batur', lat: -8.242, lon: 115.375 }, { name: 'Mount Agung', lat: -8.343, lon: 115.508 },
  { name: 'Amed', lat: -8.335, lon: 115.66 }, { name: 'Lovina', lat: -8.16, lon: 115.03 }, { name: 'Nusa Penida', lat: -8.73, lon: 115.54 }, { name: 'Munduk', lat: -8.265, lon: 115.07 },
];
function paint() {
  if (!cm || !cm.grid || !cm.times.length) return;
  const map = cm.map, size = map.getSize(), canvas = cm.canvas, rainC = cm.rainCanvas;
  for (const c of [canvas, rainC]) { c.style.width = `${size.x}px`; c.style.height = `${size.y}px`; }
  // The forecast, sampled on a screen grid every few pixels (smooth curves through the model's points).
  const STEP = 8, gw = Math.ceil(size.x / STEP) + 1, gh = Math.ceil(size.y / STEP) + 1;
  const g = cm.grid, V = valuesAt(cm.times[cm.idx]);
  const b = map.getBounds(), yN = mercY(b.getNorth()), yS = mercY(b.getSouth()), w = b.getWest(), e = b.getEast();
  const lat0 = g.lats[0], lon0 = g.lons[0], step = g.step, nr = g.lats.length, nc = g.lons.length;
  const colF = new Float32Array(gw), rowF = new Float32Array(gh);
  for (let x = 0; x < gw; x++) colF[x] = ((w + (e - w) * Math.min(1, x * STEP / size.x)) - lon0) / step;
  for (let y = 0; y < gh; y++) rowF[y] = (lat0 - latOfY(yN + (yS - yN) * Math.min(1, y * STEP / size.y))) / step;
  const CX = axis(colF, nc), RY = axis(rowF, nr);
  const bilin = (A, ry, cx) => {
    const r0 = A[ry.i], r1 = A[ry.i + 1], a = r0[cx.i], b2 = r0[cx.i + 1], c2 = r1[cx.i], d = r1[cx.i + 1];
    if (a == null || b2 == null || c2 == null || d == null) return null;
    return (a * (1 - cx.t) + b2 * cx.t) * (1 - ry.t) + (c2 * (1 - cx.t) + d * cx.t) * ry.t;
  };
  const sample = (A, ry, cx) => {
    let s = 0;
    for (let q = 0; q < 4; q++) {
      const row = A[ry.idx[q]];
      let rs = 0;
      for (let r = 0; r < 4; r++) { const v = row[cx.idx[r]]; if (v == null) return bilin(A, ry, cx); rs += v * cx.w[r]; }
      s += rs * ry.w[q];
    }
    return s;
  };
  const show = cm.layers.total ? { low: true, mid: true, high: true } : cm.layers;
  const grid = { gw, gh, low: new Float32Array(gw * gh), mid: new Float32Array(gw * gh), high: new Float32Array(gw * gh), rain: new Float32Array(gw * gh), fog: new Float32Array(gw * gh) };
  for (let y = 0; y < gh; y++) {
    const ry = RY[y]; if (!ry) continue;
    for (let x = 0; x < gw; x++) {
      const cx = CX[x]; if (!cx) continue;
      const i = y * gw + x;
      for (const k of ['low', 'mid', 'high']) if (show[k]) { const v = sample(V[k], ry, cx); grid[k][i] = v == null ? 0 : clamp(v / 100, 0, 1); }
      const r = bilin(V.rain, ry, cx); grid.rain[i] = r == null ? 0 : clamp(r / 4, 0, 1);   // 4 mm an hour is heavy
      if (cm.layers.fog) { const f = sample(V.fog, ry, cx); grid.fog[i] = f == null ? 0 : clamp(f / 100, 0, 1); }
    }
  }
  // The map's top-left corner in world pixels, so the cloud artwork stays fixed to the ground as you pan.
  const Wz = 256 * 2 ** map.getZoom(), px = { x: (w + 180) / 360 * Wz, y: (0.5 - yN / (2 * Math.PI)) * Wz }, zoom = 2 ** (map.getZoom() - 7);
  // Drawn at one pixel per screen point: soft cloud needs no more, and it keeps the hour slider quick.
  paintRain(rainC, grid, { dpr: 1 });
  paintCloudsArt(canvas, grid, { dpr: 1, ox: px.x, oy: px.y, zoom });
  if (cm.layers.fog) paintFog(canvas, grid, { ox: px.x, oy: px.y, zoom });
}

/* ---------- the light path (7.9.8) ---------- */
// Around sunrise and sunset, cloud above you lights up only if sunlight can reach it from under the
// horizon. That light travels a long, low path towards the sun: a ray that ends 9 km up over your head
// dips to its lowest point hundreds of kilometres away, then climbs again. Any cloud that path passes
// through, or the curve of the earth itself, cuts the light off. This traces that path through the
// forecast cloud, layer by layer.
const R_EARTH = 6371;
const LAYER_KM = { low: [0.3, 3], mid: [3, 8], high: [8, 12] };   // Open-Meteo's cloud levels
const TARGET_KM = { high: 9, mid: 5 };                              // a typical cloud height above you
const horizonKm = h => Math.sqrt(2 * R_EARTH * h);                  // how far away cloud at h still shows on your horizon
const PATH_STEP = 25, PATH_MAX = 600;
function destPoint(lat, lon, brg, km) {
  const d = km / R_EARTH, b = brg * Math.PI / 180, p1 = lat * Math.PI / 180, l1 = lon * Math.PI / 180;
  const p2 = Math.asin(Math.sin(p1) * Math.cos(d) + Math.cos(p1) * Math.sin(d) * Math.cos(b));
  const l2 = l1 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(p1), Math.cos(d) - Math.sin(p1) * Math.sin(p2));
  return { lat: p2 * 180 / Math.PI, lon: ((l2 * 180 / Math.PI + 540) % 360) - 180 };
}
const sunAt = (t, lat, lon) => { const p = window.SunCalc.getPosition(new Date(t * 1000), lat, lon); return { alt: p.altitude, az: (p.azimuth * 180 / Math.PI + 180 + 360) % 360 }; };
// The sunrise or sunset nearest the map's time, at this point.
function nearestLight(lat, lon, t) {
  const SC = window.SunCalc;
  if (!SC) return null;
  let best = null;
  for (const d of [-1, 0, 1]) {
    const T = SC.getTimes(new Date((t + d * 86400) * 1000), lat, lon);
    for (const kind of ['sunrise', 'sunset']) {
      const x = T[kind]?.getTime() / 1000;
      if (x && (!best || Math.abs(x - t) < Math.abs(best.t - t))) best = { kind, t: x };
    }
  }
  return best && Math.abs(best.t - t) < 12 * 3600 ? best : null;
}
const pathKey = (p, brg) => `${p.lat.toFixed(3)},${p.lon.toFixed(3)},${Math.round(brg)}`;
function pathPoints(p, brg) {
  const out = [];
  for (let km = PATH_STEP; km <= PATH_MAX; km += PATH_STEP) { const q = destPoint(p.lat, p.lon, brg, km); out.push({ km, lat: +q.lat.toFixed(2), lon: +q.lon.toFixed(2) }); }
  return out;
}
// Cloud (0–1) for a layer at a path point at time t, eased between the forecast hours.
function cloudOnPath(q, k, t) {
  const p = cloudPoint(cm.model, q.lat, q.lon);
  if (!p) return null;
  const i = p.time.findIndex(x => x >= t);
  if (i < 0) return null;
  if (i === 0 || p.time[i] === t) return p[k][i] == null ? null : p[k][i] / 100;
  const a = p[k][i - 1], b = p[k][i];
  if (a == null || b == null) return (a ?? b) == null ? null : (a ?? b) / 100;
  return (a + (b - a) * (t - p.time[i - 1]) / (p.time[i] - p.time[i - 1])) / 100;
}
// Follow the light to cloud `target` km above the point at time t. Returns how much gets through (0–1),
// what stopped it and where, and each step's state for drawing.
function traceLight(p, pts, target, t) {
  const sun = sunAt(t, p.lat, p.lon), tanA = Math.tan(sun.alt);
  let through = 1, stop = null;
  const steps = [];
  for (const q of pts) {
    const h = target + q.km * tanA + (q.km * q.km) / (2 * R_EARTH);   // the ray's height above the ground here
    if (h > 12) { steps.push({ q, h, state: 'above' }); continue; }   // above the weather here: nothing to stop it
    if (h <= 0.05) { steps.push({ q, h, state: 'earth' }); if (!stop) stop = { by: 'earth', km: q.km }; through = 0; break; }
    const k = h < LAYER_KM.low[1] ? 'low' : h < LAYER_KM.mid[1] ? 'mid' : 'high';
    const c = cloudOnPath(q, k, t);
    if (c == null) { steps.push({ q, h, state: 'unknown' }); continue; }
    const loss = c * (k === 'high' ? 0.18 : 0.45);   // thin cirrus dims the light, a low or mid deck stops it
    through *= 1 - loss;
    steps.push({ q, h, k, c, state: c >= 0.5 ? 'cloud' : 'clear' });
    if (!stop && through < 0.4) stop = { by: k, km: q.km };
  }
  return { sun, through, stop, steps };
}
// The sunlight beam (7.9.9): a soft gold fan towards the sun, fading with distance, turning red where
// cloud blocks the light and ending where the earth's curve does.
const BEAM_HALF = 7;   // degrees either side of the sun's direction
function drawPath(trace) {
  cm.pathLayer?.remove();
  if (!trace || !window.L) return;
  const L = window.L, g = L.layerGroup();
  const p = cm.point, brg = trace.brg;
  const edge = km => [destPoint(p.lat, p.lon, brg - BEAM_HALF, km), destPoint(p.lat, p.lon, brg + BEAM_HALF, km)];
  let prevKm = 0, end = 0;
  for (const st of trace.steps) {
    if (st.state === 'earth') break;
    const [a1, b1] = prevKm ? edge(prevKm) : [p, p], [a2, b2] = edge(st.q.km);
    const fade = 0.5 - 0.42 * (st.q.km / PATH_MAX);
    const style = st.state === 'cloud' ? { fillColor: '#E07A6E', fillOpacity: 0.55 }
      : st.state === 'unknown' ? { fillColor: '#8A8F8D', fillOpacity: 0.18 }
      : { fillColor: '#F3C38E', fillOpacity: Math.max(0.08, fade) };
    L.polygon([[a1.lat, a1.lon], [a2.lat, a2.lon], [b2.lat, b2.lon], [b1.lat, b1.lon]], { ...style, stroke: false, interactive: false }).addTo(g);
    prevKm = st.q.km; end = st.q.km;
  }
  // A thin dashed line down the middle, to where the light runs out.
  if (end) { const q = destPoint(p.lat, p.lon, brg, end); L.polyline([[p.lat, p.lon], [q.lat, q.lon]], { color: '#F3C38E', weight: 1.5, opacity: 0.9, dashArray: '3 5', interactive: false }).addTo(g); }
  g.addTo(cm.map);
  cm.pathLayer = g;
  // The first time for a tap, frame the point and its beam above the card so you can see it.
  if (cm.framedFor !== cm.point) {
    cm.framedFor = cm.point;
    const card = cm.el.querySelector('#cmCard');
    const q = destPoint(p.lat, p.lon, brg, Math.max(end, 150));
    setTimeout(() => { try { cm?.map.fitBounds([[p.lat, p.lon], [q.lat, q.lon]], { paddingTopLeft: [40, 130], paddingBottomRight: [40, (card?.offsetHeight || 300) + 30], maxZoom: 8 }); } catch {} }, 50);
  }
}

// When the light reaches cloud at `target` above the point, minute by minute around sunrise or sunset.
function litWindow(p, pts, target, ev) {
  let from = null, to = null;
  for (let m = -40; m <= 60; m += 2) {
    const t = ev.t + m * 60;
    const sun = sunAt(t, p.lat, p.lon);
    if (sun.alt > 5 * Math.PI / 180) continue;          // the sun's too high for colour
    const ok = traceLight(p, pts, target, t).through >= 0.4;
    if (ok && from == null) from = t;
    if (ok) to = t;
  }
  return from == null ? null : { from, to };
}
async function updateLightPath() {
  const p = cm?.point, t = cm?.times[cm.idx];
  if (!p || t == null || !window.SunCalc) { drawPath(null); return null; }
  const ev = nearestLight(p.lat, p.lon, t);
  if (!ev) { drawPath(null); return null; }
  const brg = sunAt(ev.t, p.lat, p.lon).az;
  const key = pathKey(p, brg);
  const pts = pathPoints(p, brg);
  // For the side view: the other way too (away from the sun, 300 km), and the point itself.
  const away = pathPoints(p, (brg + 180) % 360).filter(q => q.km <= 300);
  const centre = { km: 0, lat: +p.lat.toFixed(2), lon: +p.lon.toFixed(2) };
  const all = [centre, ...pts, ...away];
  if (cm.pathKey !== key || all.some(q => !cloudPoint(cm.model, q.lat, q.lon))) {
    cm.pathKey = key;
    try { await fetchCloudPoints(all, cm.model); } catch {}
    if (!cm || cm.point !== p) return null;
  }
  // Draw the path for the map's time if it's close to the light, else for 10 minutes after sunset
  // (or before sunrise), about when the colour peaks.
  const near = Math.abs(t - ev.t) <= 75 * 60;
  const tt = near ? t : ev.t + (ev.kind === 'sunset' ? 600 : -600);
  const trace = traceLight(p, pts, TARGET_KM.high, tt);
  trace.brg = brg;
  drawPath(trace);
  // The scene follows the map's time slider when that moves near sunrise or sunset.
  if (cm.sceneFor !== key || (near && cm.lastMapT !== t)) { cm.sceneFor = key; cm.sceneT = tt; }
  cm.lastMapT = t;
  return { ev, brg, tt, near, trace, pts, away, centre, high: litWindow(p, pts, TARGET_KM.high, ev), mid: litWindow(p, pts, TARGET_KM.mid, ev), unknown: trace.steps.some(x => x.state === 'unknown') };
}
// The light scene in the card (7.10): the side view drawn as a picture, with its own minute-by-minute
// time slider around sunrise or sunset. Scrubbing it moves the sun, recolours the clouds and moves the
// beam on the map.
function sceneRange(lp) {
  const before = lp.ev.kind === 'sunset' ? 120 : 60, after = lp.ev.kind === 'sunset' ? 60 : 120;
  return { from: lp.ev.t - before * 60, to: lp.ev.t + after * 60 };
}
function lightPathHtml(lp) {
  if (!lp) return '<div class="cm-scene-wait">Working out the light path…</div>';
  const o = cm.offset, dir = COMPASS_NAME[compass16(lp.brg)] || '';
  const r = sceneRange(lp), win = lp.high || lp.mid;
  const lead = win ? `Sunlight should reach the ${lp.high ? 'high' : 'mid'} cloud above you from about ${fmtTime(win.from, o)} to ${fmtTime(win.to, o)}.` : 'Sunlight is unlikely to reach the cloud above you this time.';
  const pct = x => `${((x - r.from) / (r.to - r.from) * 100).toFixed(1)}%`;
  return `<div class="cm-scene-wrap">
    <canvas class="cm-scene" id="cmScene" role="img" aria-label="Side view towards the ${esc(dir)}: the curve of the earth, you on your hill, the cloud layers and the sunlight's path"></canvas>
    <div class="cm-scene-text">
      <p class="cm-scene-ev"><b>${lp.ev.kind === 'sunset' ? 'Sunset' : 'Sunrise'} ${esc(fmtTime(lp.ev.t, o))}</b> <span>towards the ${esc(dir)}</span></p>
      <p>${esc(lead)}</p>
      <p class="cm-scene-now" id="cmSceneNow"></p>
    </div>
    <div class="cm-scene-time">
      <div class="cm-scene-track"><span class="cm-scene-sun" style="left:${pct(lp.ev.t)}" aria-hidden="true"></span><input type="range" id="cmSceneT" min="${r.from}" max="${r.to}" step="60" value="${Math.min(r.to, Math.max(r.from, cm.sceneT ?? lp.tt))}" aria-label="Time for the light path"></div>
      <div class="cm-scene-ends"><span>${esc(fmtTime(r.from, o))}</span><b id="cmSceneClock"></b><span>${esc(fmtTime(r.to, o))}</span></div>
    </div>
    <div class="cm-legend" id="cmLegend"></div>
    ${lp.unknown ? '<p class="cm-scene-note">Part of the path is beyond the forecast area, so it shows as clear.</p>' : ''}
  </div>`;
}
let sceneRaf = 0;
function renderScene() {
  const lp = cm?.light, p = cm?.point, canvas = cm?.el.querySelector('#cmScene');
  if (!lp || !p || !canvas) return;
  const T = cm.sceneT ?? lp.tt, o = cm.offset;
  const at = (q, k) => cloudOnPath(q, k, T);
  const sample = q => ({ low: at(q, 'low'), mid: at(q, 'mid'), high: at(q, 'high') });
  const trace = traceLight(p, lp.pts, TARGET_KM.high, T);
  trace.brg = lp.brg;
  drawPath(trace);
  const sun = sunAt(T, p.lat, p.lon);
  drawLightScene(canvas, { alt: sun.alt, toward: lp.pts.filter(q => q.km <= 450).map(sample), away: lp.away.map(sample), over: sample(lp.centre), target: TARGET_KM.high, stopKm: trace.stop ? trace.stop.km : null });
  const dir = COMPASS_NAME[compass16(lp.brg)] || '';
  const stop = trace.stop;
  const now = sun.alt > 8 * Math.PI / 180 ? 'The sun is still high, so the cloud is lit from above.'
    : !stop ? 'The path is clear, so sunlight gets under the cloud.'
    : stop.by === 'earth' ? (T < lp.ev.t && lp.ev.kind === 'sunrise' ? "The sun is still too far below the horizon. The earth's curve blocks the light." : "The sun has dropped too far. The earth's curve blocks the light.")
    : `${stop.by === 'low' ? 'Low' : stop.by === 'mid' ? 'Mid' : 'High'} cloud about ${stop.km} km to the ${dir} blocks the light.`;
  const el = id => cm.el.querySelector(id);
  if (el('#cmSceneNow')) el('#cmSceneNow').textContent = `At ${fmtTime(T, o)}: ${now}`;
  if (el('#cmSceneClock')) el('#cmSceneClock').textContent = fmtTime(T, o);
  const r = el('#cmSceneT');
  if (r) { r.style.setProperty('--val', `${((T - +r.min) / (+r.max - +r.min) * 100).toFixed(1)}%`); r.setAttribute('aria-valuetext', fmtTime(T, o)); }
  const over = sample(lp.centre);
  const row = (k, range) => `<div><i style="background:rgb(${LAYERS[k]})"></i><span>${LABEL[k]} cloud</span><small>${range}</small><b class="num">${over[k] == null ? '–' : `${Math.round(over[k] * 100)}%`}</b></div>`;
  if (el('#cmLegend')) el('#cmLegend').innerHTML = `${row('low', 'below 3 km')}${row('mid', '3 to 8 km')}${row('high', 'above 8 km')}<p>Above you at ${esc(fmtTime(T, o))}</p>`;
}
function wireScene() {
  const r = cm?.el.querySelector('#cmSceneT');
  if (!r) return;
  r.oninput = () => { cm.sceneT = +r.value; cancelAnimationFrame(sceneRaf); sceneRaf = requestAnimationFrame(renderScene); };
  renderScene();
}

/* ---------- tap a point ---------- */
function pointSeries(lat, lon) {
  const g = cm.grid;
  if (!g) return null;
  const r = (g.lats[0] - lat) / g.step, c = (lon - g.lons[0]) / g.step;
  const r0 = Math.floor(r), c0 = Math.floor(c);
  const corners = [[r0, c0], [r0, c0 + 1], [r0 + 1, c0], [r0 + 1, c0 + 1]].map(([i, j]) => (g.lats[i] != null && g.lons[j] != null ? cloudPoint(cm.model, g.lats[i], g.lons[j]) : null));
  if (corners.some(p => !p)) return null;
  const fr = r - r0, fc = c - c0, wts = [(1 - fr) * (1 - fc), (1 - fr) * fc, fr * (1 - fc), fr * fc];
  const at = (k, t) => { let s = 0, n = 0; corners.forEach((p, q) => { const i = p.time.indexOf(t); if (i >= 0 && p[k]?.[i] != null) { s += p[k][i] * wts[q]; n += wts[q]; } }); return n ? Math.round(s / n) : null; };
  return { at };
}
function verdict(l, m, h) {
  if (l == null) return '';
  if (l < CUT && m < CUT && h < CUT) return 'Clear sky. Good for stars, but plain for a sunset.';
  if (l >= 70) return 'Thick low cloud. The sky is likely blocked.';
  if (m >= 60) return 'A mid-level deck. Colour is likely to be muted.';
  if (h >= 30 && l < 40 && m < 50) return 'High cloud with little below it. A good setup for colour.';
  if (l < 40 && m >= 20) return 'Broken mid cloud. Can catch colour if the horizon is clear.';
  return 'Broken cloud at mixed heights.';
}
async function showPoint(lat, lon) {
  cm.point = { lat, lon, name: null, spot: null };
  cm.light = null;
  const near = S().spots.map(sp => ({ sp, d: Math.hypot((sp.lat - lat) * 111, (sp.lon - lon) * 111 * Math.cos(lat * Math.PI / 180)) })).sort((a, b) => a.d - b.d)[0];
  if (near && near.d <= 8) { cm.point.spot = near.sp; cm.point.name = `Near ${near.sp.name}`; }
  refreshCard();
  if (!cm.point.name) { const n = await placeName(lat, lon); if (cm?.point && cm.point.lat === lat) { cm.point.name = n ? `Near ${n}` : 'This spot'; refreshCard(); } }
}
let lightSeq = 0;
function refreshLight() {
  const seq = ++lightSeq;
  updateLightPath().then(lp => {
    if (!cm || seq !== lightSeq) return;
    cm.light = lp;
    const box = cm.el.querySelector('#cmLight');
    if (box) { box.innerHTML = lightPathHtml(lp); wireScene(); }
  });
}
function refreshCard() {
  const card = cm?.el.querySelector('#cmCard');
  if (!card) return;
  const p = cm.point;
  if (!p) { card.hidden = true; drawPath(null); return; }
  refreshLight();
  const s = pointSeries(p.lat, p.lon), t = cm.times[cm.idx];
  if (!s || t == null) { card.hidden = true; return; }
  const l = s.at('low', t), m = s.at('mid', t), h = s.at('high', t);
  const fogV = s.at('fog', t) ?? 0;
  const bar = (k, v) => `<div class="cm-bar"><span>${LABEL[k]}</span><i><b style="width:${v ?? 0}%;background:rgb(${LAYERS[k]})"></b></i><em class="num">${v == null ? '–' : `${v}%`}</em></div>`;
  const next = cm.times.slice(cm.idx, cm.idx + 12).map(tt => {
    const a = s.at('low', tt) ?? 0, b = s.at('mid', tt) ?? 0, c = s.at('high', tt) ?? 0, tot = Math.max(1, a + b + c), H = Math.max(4, Math.min(100, Math.max(a, b, c)));
    return `<span style="height:${H}%;background:linear-gradient(rgb(${LAYERS.high}) 0 ${(c / tot * 100).toFixed(0)}%, rgb(${LAYERS.mid}) 0 ${((c + b) / tot * 100).toFixed(0)}%, rgb(${LAYERS.low}) 0)" title="${esc(fmtTime(tt, cm.offset))}"></span>`;
  }).join('');
  const labels = cm.times.slice(cm.idx, cm.idx + 12).filter((_, i) => i % 3 === 0).map(tt => `<span>${esc(fmtTime(tt, cm.offset).replace(':00', ''))}</span>`).join('');
  card.hidden = false;
  card.innerHTML = `
    <div class="cm-card-head"><div><h2>${esc(fogV >= 50 ? 'Fog on the ground' : verdict(l, m, h))}</h2><p>${esc(p.name || 'Reading the place…')} · ${esc(fmtDay(t, cm.offset))}, ${esc(fmtTime(t, cm.offset))}</p></div>
      <span class="cm-total" title="Total cloud"><svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M7 18a4 4 0 0 1-.6-7.96A5.5 5.5 0 0 1 17 9.5a3.75 3.75 0 0 1 .25 7.5H7z"/></svg><b class="num">${s.at('total', t) ?? '–'}%</b><span class="sr-only">total cloud</span></span>
      <button class="cm-round" data-cm="cardclose" aria-label="Close"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>
    ${fogV >= 15 ? `<p class="cm-fog"><b>Fog ${fogV}%.</b> Cloud is sitting on the ground here. The forecast's low cloud may really be fog where you stand.</p>` : ''}
    <div id="cmLight">${lightPathHtml(cm.light)}</div>
    <p class="cm-tap-hint">Tap anywhere on the map to see the light path from there.</p>
    <p class="cm-sub">Next 12 hours</p>
    <div class="cm-next" aria-hidden="true">${next}</div>
    <div class="cm-next-t" aria-hidden="true">${labels}</div>
    <div class="row">${p.spot ? `<button class="btn primary" data-cm="spot">Open the spot</button>` : ''}<button class="btn ${p.spot ? '' : 'primary'}" data-cm="here">Forecast here</button></div>`;
  wireScene();
  card.querySelector('[data-cm="cardclose"]').onclick = () => { cm.point = null; cm.light = null; card.hidden = true; drawPath(null); };
  const sp = card.querySelector('[data-cm="spot"]');
  if (sp) sp.onclick = () => { const id = p.spot.id; closeCloudMap(); openSpotDetail(id); };
  card.querySelector('[data-cm="here"]').onclick = () => openHereAt({ lat: p.lat, lon: p.lon, name: (p.name || '').replace(/^Near /, '') || null });
}
