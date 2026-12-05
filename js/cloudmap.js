// Tidelight: cloud map (7.9). Low, mid and high cloud painted over a zoomable map, hour by hour for
// four days. Cloud is read for a grid of points across whatever's on screen, blended smoothly between
// neighbouring points, with a hard cut-off under 15% so cloud banks keep clear edges (no blur).
import { esc, fmtTime, fmtDay, clamp } from './util.js?v=7.9';
import { S } from './core.js?v=7.9';
import { fetchCloudPoints, cloudPoint, CLOUD_MODELS, placeName } from './api.js?v=7.9';
import { openHereAt } from './here.js?v=7.9';
import { openSpotDetail } from './spots.js?v=7.9';

const LAYERS = { low: [94, 143, 168], mid: [217, 160, 102], high: [237, 227, 255], total: [214, 220, 226] };
const LABEL = { low: 'Low', mid: 'Mid', high: 'High', total: 'Total' };
const CUT = 15;   // under this much cover, draw nothing: keeps edges sharp and the clear sky clear
const alphaOf = v => (v == null || v < CUT ? 0 : 0.26 + 0.5 * ((v - CUT) / (100 - CUT)));
const STEPS = [0.1, 0.15, 0.2, 0.25, 0.3, 0.4, 0.5, 0.75, 1, 1.5, 2];
const MAX_PTS = 460;

let cm = null;   // the open map's state

const pref = (k, d) => { try { const v = localStorage.getItem(`tidelight:cm:${k}`); return v == null ? d : JSON.parse(v); } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(`tidelight:cm:${k}`, JSON.stringify(v)); } catch {} };

const mercY = lat => Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360));
const latOfY = y => (2 * Math.atan(Math.exp(y)) - Math.PI / 2) * 180 / Math.PI;

export function openCloudMap({ t = null, lat = null, lon = null, zoom = null } = {}) {
  if (!window.L) { import('./core.js?v=7.9').then(m => m.openSheet('<h2>Cloud map</h2><p class="muted">The map library didn\'t load. Check your connection and try again.</p>')); return; }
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

  const map = window.L.map(el.querySelector('#cmMap'), { zoomControl: false, attributionControl: true, minZoom: 4, maxZoom: 11 }).setView([c.lat, c.lon], zoom || 7);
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
  const s = b.getSouth(), n = b.getNorth(), w = b.getWest(), e = b.getEast();
  const padLat = (n - s) * 0.15, padLon = (e - w) * 0.15;
  const area = (n - s + 2 * padLat) * (e - w + 2 * padLon);
  const z = cm.map.getZoom();
  const zStep = z >= 9 ? 0.1 : z >= 8 ? 0.15 : z >= 7 ? 0.25 : z >= 6 ? 0.5 : 1;
  const step = STEPS.find(x => x >= zStep && area / (x * x) <= MAX_PTS) || 2;
  const lat0 = Math.floor((s - padLat) / step) * step, lat1 = Math.ceil((n + padLat) / step) * step;
  const lon0 = Math.floor((w - padLon) / step) * step, lon1 = Math.ceil((e + padLon) / step) * step;
  const lats = [], lons = [];
  for (let la = lat1; la >= lat0 - 1e-9; la -= step) lats.push(+la.toFixed(2));   // north to south
  for (let lo = lon0; lo <= lon1 + 1e-9; lo += step) lons.push(+lo.toFixed(2));
  return { step, lats, lons };
}
async function load() {
  if (!cm) return;
  const seq = ++cm.seq;
  const g = gridFor();
  const pts = g.lats.flatMap(la => g.lons.map(lo => ({ lat: la, lon: lo })));
  const missing = pts.filter(p => !cloudPoint(cm.model, p.lat, p.lon)).length;
  if (missing) status(missing === pts.length ? 'Reading the cloud…' : 'Filling in the edges…');
  try { await fetchCloudPoints(pts, cm.model); status(''); }
  catch (e) { if (seq === cm?.seq) status(e.message || "Couldn't read the cloud here."); }
  if (!cm || seq !== cm.seq) return;
  cm.grid = g;
  setupTimes();
  paint();
  refreshCard();
}

/* ---------- time ---------- */
function setupTimes() {
  const ref = cloudPoint(cm.model, cm.grid.lats[Math.floor(cm.grid.lats.length / 2)], cm.grid.lons[Math.floor(cm.grid.lons.length / 2)])
    || cm.grid.lats.flatMap(la => cm.grid.lons.map(lo => cloudPoint(cm.model, la, lo))).find(Boolean);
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
  for (let m = mid(ts[0]) + 86400; m < ts[ts.length - 1]; m += 86400) days.push(`<span style="left:${pos(m + 43200)}%">${esc(new Date((m + cm.offset) * 1000).toUTCString().slice(0, 3).toUpperCase())} ${new Date((m + cm.offset) * 1000).getUTCDate()}</span>`);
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
function valuesAt(t) {
  // One 2D array per layer for the hour, rows north→south, columns west→east.
  const g = cm.grid, out = { low: [], mid: [], high: [], total: [] };
  for (const la of g.lats) {
    const rows = { low: [], mid: [], high: [], total: [] };
    for (const lo of g.lons) {
      const p = cloudPoint(cm.model, la, lo);
      const i = p ? p.time.indexOf(t) : -1;
      for (const k in rows) rows[k].push(i >= 0 ? p[k][i] : null);
    }
    for (const k in out) out[k].push(rows[k]);
  }
  return out;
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
  const order = cm.layers.total ? ['total'] : ['low', 'mid', 'high'].filter(k => cm.layers[k]);
  const lerp = (A, r, c) => {
    const r0 = Math.floor(r), c0 = Math.floor(c);
    if (r0 < 0 || c0 < 0 || r0 >= nr - 1 || c0 >= nc - 1) return null;
    const fr = r - r0, fc = c - c0;
    const a = A[r0][c0], b2 = A[r0][c0 + 1], c2 = A[r0 + 1][c0], d = A[r0 + 1][c0 + 1];
    if (a == null || b2 == null || c2 == null || d == null) { const v = [a, b2, c2, d].filter(x => x != null); return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null; }
    return (a * (1 - fc) + b2 * fc) * (1 - fr) + (c2 * (1 - fc) + d * fc) * fr;
  };
  for (let y = 0; y < H; y++) {
    const r = rowF[y];
    for (let x = 0; x < W; x++) {
      const c = colF[x];
      let R = 0, G = 0, B = 0, A = 0;
      for (const k of order) {
        const a = alphaOf(lerp(V[k], r, c));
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
  const near = S().spots.map(sp => ({ sp, d: Math.hypot((sp.lat - lat) * 111, (sp.lon - lon) * 111 * Math.cos(lat * Math.PI / 180)) })).sort((a, b) => a.d - b.d)[0];
  if (near && near.d <= 8) { cm.point.spot = near.sp; cm.point.name = `Near ${near.sp.name}`; }
  refreshCard();
  if (!cm.point.name) { const n = await placeName(lat, lon); if (cm?.point && cm.point.lat === lat) { cm.point.name = n ? `Near ${n}` : 'This spot'; refreshCard(); } }
}
function refreshCard() {
  const card = cm?.el.querySelector('#cmCard');
  if (!card) return;
  const p = cm.point;
  if (!p) { card.hidden = true; return; }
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
    <p class="cm-sub">Next 12 hours</p>
    <div class="cm-next" aria-hidden="true">${next}</div>
    <div class="cm-next-t" aria-hidden="true">${labels}</div>
    <div class="row">${p.spot ? `<button class="btn primary" data-cm="spot">Open the spot</button>` : ''}<button class="btn ${p.spot ? '' : 'primary'}" data-cm="here">Forecast here</button></div>`;
  card.querySelector('[data-cm="cardclose"]').onclick = () => { cm.point = null; card.hidden = true; };
  const sp = card.querySelector('[data-cm="spot"]');
  if (sp) sp.onclick = () => { const id = p.spot.id; closeCloudMap(); openSpotDetail(id); };
  card.querySelector('[data-cm="here"]').onclick = () => openHereAt({ lat: p.lat, lon: p.lon, name: (p.name || '').replace(/^Near /, '') || null });
}
