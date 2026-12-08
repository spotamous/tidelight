// Tidelight: cloud map (7.9). Low, mid and high cloud painted over a zoomable map, hour by hour for
// four days. Cloud is read for a grid of points across whatever's on screen, blended smoothly between
// neighbouring points, with a hard cut-off under 15% so cloud banks keep clear edges (no blur).
import { esc, fmtTime, fmtDay, clamp } from './util.js?v=7.9.9';
import { S } from './core.js?v=7.9.9';
import { fetchCloudPoints, cloudPoint, loadCloudCache, CLOUD_MODELS, placeName } from './api.js?v=7.9.9';
import { openHereAt } from './here.js?v=7.9.9';
import { openSpotDetail } from './spots.js?v=7.9.9';
import { compass16, COMPASS_NAME } from './seas.js?v=7.9.9';

const LAYERS = { low: [94, 143, 168], mid: [217, 160, 102], high: [237, 227, 255], total: [214, 220, 226] };
const LABEL = { low: 'Low', mid: 'Mid', high: 'High', total: 'Total' };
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
  if (!window.L) { import('./core.js?v=7.9.9').then(m => m.openSheet('<h2>Cloud map</h2><p class="muted">The map library didn\'t load. Check your connection and try again.</p>')); return; }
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
      ${['low', 'mid', 'high'].map(k => `<button data-layer="${k}"><i style="background:rgb(${LAYERS[k]})"></i>${LABEL[k]}</button>`).join('')}
      <button data-layer="total">Total</button>
    </div>
    <p class="cm-status" aria-live="polite" hidden></p>
    <div class="cm-panel">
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
      <p class="cm-key">Colour shows the height of the cloud. Stronger colour means thicker cloud. Ticks mark sunrise and sunset.</p>
    </div>
    <div class="cm-card" id="cmCard" hidden></div>`;
  document.body.appendChild(el);
  document.body.classList.add('noscroll');

  const map = window.L.map(el.querySelector('#cmMap'), { zoomControl: false, attributionControl: false, minZoom: 4, maxZoom: 11 }).setView([c.lat, c.lon], zoom || 7);
  window.L.control.attribution({ position: 'topright', prefix: false }).addTo(map);
  window.L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 11, className: 'base-tiles', attribution: '&copy; OpenStreetMap · Cloud: Open-Meteo' }).addTo(map);
  const canvas = document.createElement('canvas');
  canvas.className = 'cm-canvas';
  map.getContainer().appendChild(canvas);
  st.spots.forEach(sp => window.L.circleMarker([sp.lat, sp.lon], { radius: 6, color: '#0F1111', weight: 2, fillColor: '#D9A066', fillOpacity: 1 })
    .bindTooltip(esc(sp.name), { permanent: map.getZoom() >= 7, direction: 'right', className: 'cm-tip', offset: [6, 0] }).addTo(map));

  cm = { el, map, canvas, model: pref('model', 'best_match'), layers: pref('layers', { low: true, mid: true, high: true, total: false }), want: t, times: [], idx: 0, grid: null, play: null, anchor: null, seq: 0 };
  el.querySelector('[data-cm="model"]').value = cm.model;
  drawLayerButtons();

  el.querySelector('[data-cm="close"]').onclick = closeCloudMap;
  el.querySelector('[data-cm="model"]').onchange = e => { cm.model = e.target.value; save('model', cm.model); load(); };
  el.querySelectorAll('[data-layer]').forEach(b => b.onclick = () => {
    const k = b.dataset.layer, L = cm.layers;
    if (k === 'total') { const on = !L.total; cm.layers = { low: !on, mid: !on, high: !on, total: on }; }
    else { L[k] = !L[k]; L.total = false; if (!L.low && !L.mid && !L.high) L[k] = true; }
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
  map.on('move', () => { if (!cm.anchor) return; const p = map.latLngToContainerPoint(cm.anchor.ll); canvas.style.transform = `translate(${p.x}px, ${p.y}px)`; });
  map.on('zoomstart', () => { canvas.style.opacity = '0'; });
  map.on('moveend', () => { canvas.style.transform = ''; canvas.style.opacity = ''; cm.anchor = null; load(); });
  map.on('click', e => showPoint(e.latlng.lat, e.latlng.lng));
  window.addEventListener('resize', onResize);
  el.querySelector('[data-cm="close"]').focus();
  load();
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
  clearTimeout(cm.retry);
  if (failed) cm.retry = setTimeout(() => { if (cm && seq === cm.seq) load(); }, 20000);
  if (!cm || seq !== cm.seq) return;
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
  const v = (i, j) => { const p = cloudPoint(cm.model, c.lats[i], c.lons[j]); const x = p ? p.time.indexOf(t) : -1; return x >= 0 ? p[k][x] : null; };
  const a = v(r0, q0), b = v(r0, q0 + 1), cc = v(r0 + 1, q0), d = v(r0 + 1, q0 + 1);
  if (a == null || b == null || cc == null || d == null) return null;
  const fr = r - r0, fq = q - q0;
  return (a * (1 - fq) + b * fq) * (1 - fr) + (cc * (1 - fq) + d * fq) * fr;
}
function valuesAt(t) {
  // One 2D array per layer for the hour, rows north→south, columns west→east.
  const g = cm.grid, out = { low: [], mid: [], high: [], total: [] };
  for (const la of g.lats) {
    const rows = { low: [], mid: [], high: [], total: [] };
    for (const lo of g.lons) {
      const p = cloudPoint(cm.model, la, lo);
      const i = p ? p.time.indexOf(t) : -1;
      for (const k in rows) rows[k].push(i >= 0 ? p[k][i] : coarseAt(k, la, lo, t));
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
    if (i < 0 || i >= n - 1) return null;
    const w = cubicW(v - i), idx = [i - 1, i, i + 1, i + 2].map(k => Math.min(n - 1, Math.max(0, k)));
    return { idx, w, i, t: v - i };
  });
}
function paint() {
  if (!cm || !cm.grid || !cm.times.length) return;
  const map = cm.map, size = map.getSize(), canvas = cm.canvas;
  const sc = Math.min(1.5, window.devicePixelRatio || 1);
  const W = Math.round(size.x * sc), H = Math.round(size.y * sc);
  canvas.width = W; canvas.height = H;
  canvas.style.width = `${size.x}px`; canvas.style.height = `${size.y}px`;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(W, H), px = img.data;
  const g = cm.grid, V = valuesAt(cm.times[cm.idx]);
  const b = map.getBounds(), yN = mercY(b.getNorth()), yS = mercY(b.getSouth()), w = b.getWest(), e = b.getEast();
  const lat0 = g.lats[0], lon0 = g.lons[0], step = g.step, nr = g.lats.length, nc = g.lons.length;
  const colF = new Float32Array(W), rowF = new Float32Array(H);
  for (let x = 0; x < W; x++) colF[x] = ((w + (e - w) * (x + 0.5) / W) - lon0) / step;
  for (let y = 0; y < H; y++) rowF[y] = (lat0 - latOfY(yN + (yS - yN) * (y + 0.5) / H)) / step;
  const CX = axis(colF, nc), RY = axis(rowF, nr);
  const order = cm.layers.total ? ['total'] : ['low', 'mid', 'high'].filter(k => cm.layers[k]);
  const sample = (A, ry, cx) => {
    let s = 0;
    for (let a = 0; a < 4; a++) {
      const row = A[ry.idx[a]];
      let rs = 0;
      for (let q = 0; q < 4; q++) { const v = row[cx.idx[q]]; if (v == null) return bilin(A, ry, cx); rs += v * cx.w[q]; }
      s += rs * ry.w[a];
    }
    return s < 0 ? 0 : s > 100 ? 100 : s;
  };
  const bilin = (A, ry, cx) => {
    const r0 = A[ry.i], r1 = A[ry.i + 1], a = r0[cx.i], b2 = r0[cx.i + 1], c2 = r1[cx.i], d = r1[cx.i + 1];
    if (a == null || b2 == null || c2 == null || d == null) return null;
    return (a * (1 - cx.t) + b2 * cx.t) * (1 - ry.t) + (c2 * (1 - cx.t) + d * cx.t) * ry.t;
  };
  for (let y = 0; y < H; y++) {
    const ry = RY[y];
    if (!ry) continue;
    for (let x = 0; x < W; x++) {
      const cx = CX[x];
      if (!cx) continue;
      let R = 0, G = 0, B = 0, A = 0;
      for (const k of order) {
        const a = alphaOf(sample(V[k], ry, cx));
        if (!a) continue;
        const [cr, cg, cb] = LAYERS[k];
        R = cr * a + R * (1 - a); G = cg * a + G * (1 - a); B = cb * a + B * (1 - a); A = a + A * (1 - a);
      }
      if (!A) continue;
      const o = (y * W + x) * 4;
      px[o] = R / A; px[o + 1] = G / A; px[o + 2] = B / A; px[o + 3] = A * 255;
    }
  }
  ctx.putImageData(img, 0, 0);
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

// The side view (7.9.9): the ray from below the horizon to the cloud above you, with the cloud layers
// along the way and where the light is stopped. Heights are above the ground beneath the ray.
function sideView(lp) {
  const W = 340, H = 168, top = 16, ground = H - 22, maxH = 12;
  const steps = lp.trace.steps, lastKm = Math.min(PATH_MAX, Math.max(150, ...steps.map(s => s.q.km)));
  const X = km => W - 30 - (km / lastKm) * (W - 44);                  // you on the right, the sun to the left
  const Y = h => ground - (Math.max(0, Math.min(maxH, h)) / maxH) * (ground - top);
  const bands = [];
  for (const st of steps) {
    const x1 = X(st.q.km), x0 = X(Math.max(0, st.q.km - PATH_STEP));
    for (const k of ['low', 'mid', 'high']) {
      const c = cloudOnPath(st.q, k, lp.tt);
      if (c == null || c < 0.12) continue;
      const [lo, hi] = LAYER_KM[k];
      bands.push(`<rect x="${x1.toFixed(1)}" y="${Y(hi).toFixed(1)}" width="${(x0 - x1 + 0.6).toFixed(1)}" height="${(Y(lo) - Y(hi)).toFixed(1)}" fill="rgb(${LAYERS[k]})" opacity="${(0.15 + 0.7 * c).toFixed(2)}"/>`);
    }
  }
  // The ray, from you outwards, until the earth or the stop.
  const tanA = Math.tan(lp.trace.sun.alt), Ht = TARGET_KM.high;
  const ray = [];
  for (let km = 0; km <= lastKm; km += 5) {
    const h = Ht + km * tanA + (km * km) / (2 * R_EARTH);
    ray.push(`${X(km).toFixed(1)},${Y(h).toFixed(1)}`);
    if (h <= 0 || h > maxH) break;
  }
  const stop = lp.trace.stop;
  const stopDot = stop ? (() => { const h = Ht + stop.km * tanA + (stop.km * stop.km) / (2 * R_EARTH); return `<circle cx="${X(stop.km).toFixed(1)}" cy="${Y(h).toFixed(1)}" r="5" fill="#E07A6E" stroke="#0E1214" stroke-width="1.5"/>`; })() : '';
  const ticks = [100, 200, 300, 400, 500].filter(km => km < lastKm).map(km => `<line x1="${X(km)}" x2="${X(km)}" y1="${ground}" y2="${ground + 4}" stroke="#5A6266"/><text x="${X(km)}" y="${ground + 15}" text-anchor="middle">${km}</text>`).join('');
  const dir = COMPASS_NAME[compass16(lp.brg)] || '';
  const label = `Side view towards the ${dir}: the sunlight's path to high cloud above you${stop ? stop.by === 'earth' ? ', cut off by the curve of the earth' : `, blocked by ${stop.by} cloud about ${stop.km} km out` : ', clear all the way'}.`;
  return `<svg class="cm-side" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}">
    <defs><linearGradient id="cmSky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#121820"/><stop offset="1" stop-color="#2A3542"/></linearGradient></defs>
    <rect width="${W}" height="${H}" rx="12" fill="url(#cmSky)"/>
    ${bands.join('')}
    <rect x="0" y="${ground}" width="${W}" height="${H - ground}" fill="#1B2023"/>
    <g class="cm-side-t">${ticks}<text x="8" y="12">TOWARDS THE SUN · ${esc(dir.toUpperCase())}</text><text x="${W - 6}" y="${ground + 15}" text-anchor="end">km</text></g>
    <polyline points="${ray.join(' ')}" fill="none" stroke="#F3C38E" stroke-width="2.5" stroke-dasharray="5 4"/>
    ${stopDot}
    <circle cx="${X(0)}" cy="${Y(Ht)}" r="4" fill="#EDE3FF"/>
    <line x1="${X(0)}" x2="${X(0)}" y1="${Y(Ht) + 5}" y2="${ground}" stroke="#ECE8E1" stroke-width="1" stroke-dasharray="2 3" opacity=".6"/>
    <text class="cm-side-you" x="${X(0) + 6}" y="${ground - 4}">you</text>
  </svg>`;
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
  if (cm.pathKey !== key || pts.some(q => !cloudPoint(cm.model, q.lat, q.lon))) {
    cm.pathKey = key;
    try { await fetchCloudPoints(pts, cm.model); } catch {}
    if (!cm || cm.point !== p) return null;
  }
  // Draw the path for the map's time if it's close to the light, else for 10 minutes after sunset
  // (or before sunrise), about when the colour peaks.
  const near = Math.abs(t - ev.t) <= 75 * 60;
  const tt = near ? t : ev.t + (ev.kind === 'sunset' ? 600 : -600);
  const trace = traceLight(p, pts, TARGET_KM.high, tt);
  trace.brg = brg;
  drawPath(trace);
  return { ev, brg, tt, near, trace, pts, high: litWindow(p, pts, TARGET_KM.high, ev), mid: litWindow(p, pts, TARGET_KM.mid, ev), unknown: trace.steps.some(x => x.state === 'unknown') };
}
function lightPathHtml(lp) {
  if (!lp) return '';
  const o = cm.offset, dir = COMPASS_NAME[compass16(lp.brg)] || '';
  const when = w => (w ? `${fmtTime(w.from, o)} to ${fmtTime(w.to, o)}` : null);
  const stop = lp.trace.stop;
  const stopText = !stop ? 'The path is clear, so sunlight should get under the cloud.'
    : stop.by === 'earth' ? `${lp.ev.kind === 'sunrise' && lp.tt < lp.ev.t ? 'The sun is still too far below the horizon' : 'The sun has dropped too far'}, so the earth's curve blocks the light about ${stop.km} km out.`
    : `${stop.by === 'low' ? 'Low' : stop.by === 'mid' ? 'Mid' : 'High'} cloud about ${stop.km} km to the ${dir} blocks the light.`;
  return `<div class="cm-light">
    <p class="cm-sub">Light path · ${esc(lp.ev.kind)} ${esc(fmtTime(lp.ev.t, o))}, towards the ${esc(dir)}</p>
    <p><b>High cloud above you</b> ${lp.high ? `should light up from ${esc(when(lp.high))}.` : 'is unlikely to light up.'}<br><b>Mid cloud above you</b> ${lp.mid ? `should light up from ${esc(when(lp.mid))}.` : 'is unlikely to light up.'}</p>
    ${sideView(lp)}
    <p class="cm-light-now">${lp.near ? `At ${esc(fmtTime(lp.tt, o))}` : `At ${esc(fmtTime(lp.tt, o))}, 10 minutes ${lp.ev.kind === 'sunset' ? 'after sunset' : 'before sunrise'}`}. ${esc(stopText)}${lp.unknown ? ' Part of the path is beyond the forecast area.' : ''}</p>
    <p class="cm-key-row"><span><i class="k-clear"></i>Sunlight gets through</span><span><i class="k-cloud"></i>Cloud in the way</span><span><i class="k-dot"></i>Where it stops</span></p>
  </div>`;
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
  const at = (k, t) => { let s = 0, n = 0; corners.forEach((p, q) => { const i = p.time.indexOf(t); if (i >= 0 && p[k][i] != null) { s += p[k][i] * wts[q]; n += wts[q]; } }); return n ? Math.round(s / n) : null; };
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
    if (box) box.innerHTML = lightPathHtml(lp);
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
  const bar = (k, v) => `<div class="cm-bar"><span>${LABEL[k]}</span><i><b style="width:${v ?? 0}%;background:rgb(${LAYERS[k]})"></b></i><em class="num">${v == null ? '–' : `${v}%`}</em></div>`;
  const next = cm.times.slice(cm.idx, cm.idx + 12).map(tt => {
    const a = s.at('low', tt) ?? 0, b = s.at('mid', tt) ?? 0, c = s.at('high', tt) ?? 0, tot = Math.max(1, a + b + c), H = Math.max(4, Math.min(100, Math.max(a, b, c)));
    return `<span style="height:${H}%;background:linear-gradient(rgb(${LAYERS.high}) 0 ${(c / tot * 100).toFixed(0)}%, rgb(${LAYERS.mid}) 0 ${((c + b) / tot * 100).toFixed(0)}%, rgb(${LAYERS.low}) 0)" title="${esc(fmtTime(tt, cm.offset))}"></span>`;
  }).join('');
  const labels = cm.times.slice(cm.idx, cm.idx + 12).filter((_, i) => i % 3 === 0).map(tt => `<span>${esc(fmtTime(tt, cm.offset).replace(':00', ''))}</span>`).join('');
  card.hidden = false;
  card.innerHTML = `
    <div class="cm-card-head"><div><h2>${esc(p.name || 'Reading the place…')}</h2><p>${esc(fmtDay(t, cm.offset))}, ${esc(fmtTime(t, cm.offset))}</p></div>
      <button class="cm-round" data-cm="cardclose" aria-label="Close"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>
    ${bar('high', h)}${bar('mid', m)}${bar('low', l)}
    <p class="cm-verdict">${esc(verdict(l, m, h))}</p>
    <div id="cmLight">${lightPathHtml(cm.light)}</div>
    <p class="cm-sub">Next 12 hours</p>
    <div class="cm-next" aria-hidden="true">${next}</div>
    <div class="cm-next-t" aria-hidden="true">${labels}</div>
    <div class="row">${p.spot ? `<button class="btn primary" data-cm="spot">Open the spot</button>` : ''}<button class="btn ${p.spot ? '' : 'primary'}" data-cm="here">Forecast here</button></div>`;
  card.querySelector('[data-cm="cardclose"]').onclick = () => { cm.point = null; cm.light = null; card.hidden = true; drawPath(null); };
  const sp = card.querySelector('[data-cm="spot"]');
  if (sp) sp.onclick = () => { const id = p.spot.id; closeCloudMap(); openSpotDetail(id); };
  card.querySelector('[data-cm="here"]').onclick = () => openHereAt({ lat: p.lat, lon: p.lon, name: (p.name || '').replace(/^Near /, '') || null });
}
