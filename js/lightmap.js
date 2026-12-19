// Tidelight 8.19: the light map. Replaces the light dial. A map of the spot with the day's light drawn on it:
// a sun-path ring around the pin (the sun's track across the sky, seen from above: the higher it climbs,
// the closer to the pin), rays for sunrise, sunset, the sun and the moon at the chosen time, and a timeline
// along the bottom to drag through the day. Drag the pin to try another standpoint, or tap "Line it up" and
// then something on the map to find the dates the sun or moon rises or sets behind it.
import { cap, compass, esc, fmtTime, fmtDayDate, getPosition, toast } from './util.js?v=8.21';
import { BAND, day3am, lightBand, phaseAt } from './forecast.js?v=8.21';
import { dayPhases, moonPhaseName } from './tools.js?v=8.21';
import { searchPlaces } from './api.js?v=8.21';
import { S } from './core.js?v=8.21';

const D2R = Math.PI / 180, R2D = 180 / Math.PI;
const COL = { sunrise: '#F7B267', sunset: '#FF7B54', sun: '#FFD866', moon: '#9FD8FF', moonrs: '#9FB5D6', target: '#F2EEE8' };
const PH = { dark: BAND.night, twilight: BAND.twilight, 'blue hour': BAND.blue, 'golden hour': BAND.golden, daylight: '#5E7A8A' };
let LM = null;

const sunAt = (t, lat, lon) => { const p = window.SunCalc.getPosition(new Date(t * 1000), lat, lon); return { az: (p.azimuth * R2D + 180 + 360) % 360, alt: p.altitude * R2D }; };
const moonAt = (t, lat, lon) => { const p = window.SunCalc.getMoonPosition(new Date(t * 1000), lat, lon); return { az: (p.azimuth * R2D + 180 + 360) % 360, alt: p.altitude * R2D }; };
const ok = d => d instanceof Date && !isNaN(d);
const sec = d => (ok(d) ? d.getTime() / 1000 : null);
const bearing = (a, b) => { const p1 = a.lat * D2R, p2 = b.lat * D2R, dl = (b.lon - a.lon) * D2R;
  return (Math.atan2(Math.sin(dl) * Math.cos(p2), Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl)) * R2D + 360) % 360; };
const km = (a, b) => { const dLat = (b.lat - a.lat) * D2R, dLon = (b.lon - a.lon) * D2R;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * D2R) * Math.cos(b.lat * D2R) * Math.sin(dLon / 2) ** 2; return 12742 * Math.asin(Math.sqrt(h)); };
const ICON = {
  back: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>',
  prev: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>',
  next: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>',
  locate: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg>',
  layers: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l9 5-9 5-9-5 9-5z"/><path d="M3 13l9 5 9-5"/></svg>',
  centre: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>',
  sky: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M3 18h18"/><path d="M5 18a7 7 0 0 1 14 0"/><path d="M12 4v2M5 7l1.4 1.4M19 7l-1.4 1.4"/></svg>',
  cloud: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M7.5 18.5h9.8a4.2 4.2 0 0 0 .6-8.4 5.8 5.8 0 0 0-11.2-1.2A4.8 4.8 0 0 0 7.5 18.5z"/></svg>',
  search: '<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>',
  target: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 1v4M12 19v4M1 12h4M19 12h4"/></svg>',
};

export function closeLightMap() {
  if (!LM) return;
  try { LM.map.remove(); } catch {}
  LM.root.remove(); document.body.classList.remove('noscroll');
  window.removeEventListener('resize', LM.onResize);
  LM = null;
}

export function openLightMap({ name, lat, lon, offset, t, back = null }) {
  if (!window.SunCalc || !window.L) { toast("The map didn't load. Check your connection and try again.", 4000); return; }
  closeLightMap();
  const root = document.createElement('div');
  root.className = 'lm'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-label', 'Light map');
  root.innerHTML = `
    <div class="lm-map" id="lmMap"></div>
    <canvas class="lm-over" aria-hidden="true"></canvas>
    <div class="lm-top">
      <button class="lm-round" data-lm="close" aria-label="Close">${ICON.back}</button>
      <div class="lm-title"><b>Light map</b><span class="lm-place"></span></div>
      <button class="lm-round" data-lm="search" aria-label="Find a place" aria-expanded="false">${ICON.search}</button>
    </div>
    <div class="lm-search" hidden>
      <input type="search" class="lm-q" placeholder="Your spots, or search any place" aria-label="Find a place" enterkeyhint="search" autocomplete="off">
      <div class="lm-results" role="listbox" aria-label="Places"></div>
    </div>
    <div class="lm-chips" role="group" aria-label="The day's light"></div>
    <div class="lm-tools">
      <button class="lm-round" data-lm="locate" aria-label="Move the pin to where you are">${ICON.locate}</button>
      <button class="lm-round" data-lm="centre" aria-label="Centre on the pin">${ICON.centre}</button>
      <button class="lm-round" data-lm="layers" aria-label="Switch between satellite and map">${ICON.layers}</button>
    </div>
    <div class="lm-hint" hidden></div>
    <div class="lm-panel">
      <div class="lm-read"></div>
      <canvas class="lm-line" role="slider" tabindex="0" aria-label="Time of day"></canvas>
      <div class="lm-when">
        <button class="lm-day" data-lm="prev" aria-label="Day before">${ICON.prev}</button>
        <div class="lm-when-mid"><b class="lm-time num"></b><span class="lm-date"></span></div>
        <button class="lm-day" data-lm="next" aria-label="Day after">${ICON.next}</button>
        <button class="lm-now" data-lm="now">Now</button>
      </div>
      <div class="lm-acts">
        <button data-lm="sky">${ICON.sky}<span>Sky view</span></button>
        <button data-lm="cloud">${ICON.cloud}<span>Cloud map</span></button>
        <button data-lm="target">${ICON.target}<span>Line it up</span></button>
      </div>
    </div>`;
  document.body.appendChild(root); document.body.classList.add('noscroll');

  const L = window.L;
  const map = L.map(root.querySelector('#lmMap'), { zoomControl: false, attributionControl: false, minZoom: 3, maxZoom: 18 }).setView([lat, lon], 14);
  L.control.attribution({ position: 'topright', prefix: false }).addTo(map);
  const base = {
    sat: L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 18, maxNativeZoom: 18, attribution: 'Imagery &copy; Esri, Maxar, Earthstar Geographics' }),
    map: L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, maxNativeZoom: 19, className: 'v8-tiles', attribution: '&copy; OpenStreetMap' }),
  };
  let layer = 'sat'; try { layer = localStorage.getItem('tidelight:lmLayer') || 'sat'; } catch {}
  base[layer].addTo(map);
  const pin = L.marker([lat, lon], { draggable: true, keyboard: false, icon: L.divIcon({ className: 'lm-pin', html: '<span></span>', iconSize: [30, 30], iconAnchor: [15, 15] }) }).addTo(map);

  const dayStart = x => { const d = new Date((x + offset) * 1000); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) / 1000 - offset; };
  LM = { back, root, map, base, layer, pin, name, lat, lon, offset, cur: Math.round(t / 300) * 300, midnight: 0, day: null, target: null, targetMode: false, tmark: null, onResize: null };
  LM.midnight = dayStart(LM.cur);
  const q = s => root.querySelector(s);
  q('.lm-place').textContent = name;

  /* ---------- the day: rise and set times, the sun's and moon's paths ---------- */
  const computeDay = () => {
    const { lat: la, lon: lo, midnight } = LM;
    const T = window.SunCalc.getTimes(new Date((midnight + 43200) * 1000), la, lo);
    const mt = window.SunCalc.getMoonTimes(new Date((midnight + 43200) * 1000 - 43200e3 + 1), la, lo);
    const inDay = x => x != null && x >= midnight && x < midnight + 86400;
    const rise = sec(T.sunrise), set = sec(T.sunset), mrise = sec(mt.rise), mset = sec(mt.set);
    const sunPath = [], moonPath = [];
    for (let k = 0; k <= 288; k++) {
      const tt = midnight + k * 300;
      sunPath.push({ t: tt, ...sunAt(tt, la, lo) }); moonPath.push({ t: tt, ...moonAt(tt, la, lo) });
    }
    const ill = window.SunCalc.getMoonIllumination(new Date((midnight + 43200) * 1000));
    LM.day = { T, rise: inDay(rise) ? rise : null, set: inDay(set) ? set : null, mrise: inDay(mrise) ? mrise : null, mset: inDay(mset) ? mset : null,
      riseAz: inDay(rise) ? sunAt(rise, la, lo).az : null, setAz: inDay(set) ? sunAt(set, la, lo).az : null,
      mriseAz: inDay(mrise) ? moonAt(mrise, la, lo).az : null, msetAz: inDay(mset) ? moonAt(mset, la, lo).az : null,
      sunPath, moonPath, ill, phases: dayPhases({ lat: la, lon: lo }, midnight) };
  };
  // the light phase at a time; the day's marks are worked out once and kept
  const marksCache = new Map();
  const phaseOf = tt => {
    try {
      const k = `${day3am(tt, offset)}|${LM.lat.toFixed(3)}|${LM.lon.toFixed(3)}`;
      if (!marksCache.has(k)) { if (marksCache.size > 8) marksCache.clear(); marksCache.set(k, lightBand(day3am(tt, offset), { lat: LM.lat, lon: LM.lon }).marks); }
      return phaseAt(marksCache.get(k), tt);
    } catch { return 'daylight'; }
  };

  /* ---------- chips: the day's light at a glance; tap one to go there ---------- */
  const chips = () => {
    const d = LM.day, T = d.T, items = [];
    const add = (key, label, tt, col) => { if (tt != null && tt >= LM.midnight && tt < LM.midnight + 86400) items.push({ key, label, t: tt, col }); };
    add('first', 'First light', sec(T.nightEnd), BAND.twilight);
    add('blue1', 'Blue hour', sec(T.dawn), BAND.blue);
    add('rise', 'Sunrise', d.rise, COL.sunrise);
    add('gold1', 'Golden hour ends', sec(T.goldenHourEnd), BAND.golden);
    add('gold2', 'Golden hour', sec(T.goldenHour), BAND.golden);
    add('set', 'Sunset', d.set, COL.sunset);
    add('blue2', 'Blue hour ends', sec(T.dusk), BAND.blue);
    add('last', 'Last light', sec(T.night), BAND.twilight);
    add('mrise', 'Moonrise', d.mrise, COL.moon);
    add('mset', 'Moonset', d.mset, COL.moonrs);
    items.sort((a, b) => a.t - b.t);
    q('.lm-chips').innerHTML = items.map(c => `<button class="lm-chip" data-jump="${c.t}" style="--c:${c.col}"><i></i><span>${c.label}</span><b class="num">${fmtTime(c.t, offset)}</b></button>`).join('');
    root.querySelectorAll('[data-jump]').forEach(b => b.onclick = () => setTime(Number(b.dataset.jump), true));
  };

  /* ---------- the map overlay: the ring and the rays ---------- */
  const over = q('.lm-over'), oc = over.getContext('2d');
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  const sizeOver = () => { const r = map.getContainer().getBoundingClientRect(); over.width = r.width * dpr; over.height = r.height * dpr; over.style.width = `${r.width}px`; over.style.height = `${r.height}px`; };
  const drawOver = () => {
    if (!LM) return;
    const g = oc, W = over.width / dpr, H = over.height / dpr;
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    const p = map.latLngToContainerPoint([LM.lat, LM.lon]);
    const R = Math.max(64, Math.min(W, H) * 0.2);
    const dir = az => [Math.sin(az * D2R), -Math.cos(az * D2R)];
    const ray = (az, col, w, dash, alpha = 1) => {
      const [dx, dy] = dir(az), len = Math.hypot(W, H) * 1.5;
      g.save(); g.globalAlpha = alpha; g.lineCap = 'round';
      g.strokeStyle = col; g.globalAlpha = alpha * 0.22; g.lineWidth = w * 3.2; g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(p.x + dx * len, p.y + dy * len); g.stroke();
      g.globalAlpha = alpha; g.lineWidth = w; if (dash) g.setLineDash(dash);
      g.beginPath(); g.moveTo(p.x + dx * 8, p.y + dy * 8); g.lineTo(p.x + dx * len, p.y + dy * len); g.stroke(); g.restore();
    };
    const tag = (az, text, col, rr) => {
      const [dx, dy] = dir(az), x = p.x + dx * rr, y = p.y + dy * rr;
      g.font = '600 12px Manrope, Inter, sans-serif';
      const w = g.measureText(text).width + 22, h = 22;
      g.fillStyle = 'rgba(12,16,26,.82)'; g.strokeStyle = col; g.lineWidth = 1;
      g.beginPath(); if (g.roundRect) g.roundRect(x - w / 2, y - h / 2, w, h, 11); else g.rect(x - w / 2, y - h / 2, w, h); g.fill(); g.stroke();
      g.fillStyle = col; g.beginPath(); g.arc(x - w / 2 + 10, y, 3.2, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#F2EEE8'; g.textBaseline = 'middle'; g.textAlign = 'left'; g.fillText(text, x - w / 2 + 17, y + 0.5);
    };
    const d = LM.day, o = LM.offset;
    // the target and the line to it
    if (LM.target) {
      const tp = map.latLngToContainerPoint([LM.target.lat, LM.target.lon]);
      g.save(); g.strokeStyle = COL.target; g.lineWidth = 1.6; g.setLineDash([6, 6]); g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(tp.x, tp.y); g.stroke(); g.restore();
    }
    // rays: rise and set first (underneath), then the moon and the sun now
    if (d.mriseAz != null) ray(d.mriseAz, COL.moonrs, 1.6, [5, 7], 0.85);
    if (d.msetAz != null) ray(d.msetAz, COL.moonrs, 1.6, [5, 7], 0.85);
    if (d.riseAz != null) ray(d.riseAz, COL.sunrise, 3);
    if (d.setAz != null) ray(d.setAz, COL.sunset, 3);
    const s = sunAt(LM.cur, LM.lat, LM.lon), m = moonAt(LM.cur, LM.lat, LM.lon);
    if (m.alt > -1) ray(m.az, COL.moon, 2.4, null, 0.95);
    if (s.alt > -6) ray(s.az, COL.sun, 3.4, null, s.alt > 0 ? 1 : 0.6);
    // the ring: the horizon seen from above, with the sun's and moon's tracks inside it
    g.save();
    g.fillStyle = 'rgba(10,14,24,.35)'; g.beginPath(); g.arc(p.x, p.y, R, 0, Math.PI * 2); g.fill();
    g.strokeStyle = 'rgba(242,238,232,.55)'; g.lineWidth = 1.2; g.beginPath(); g.arc(p.x, p.y, R, 0, Math.PI * 2); g.stroke();
    g.strokeStyle = 'rgba(242,238,232,.18)'; g.setLineDash([2, 4]); g.beginPath(); g.arc(p.x, p.y, R * 2 / 3, 0, Math.PI * 2); g.stroke(); g.beginPath(); g.arc(p.x, p.y, R / 3, 0, Math.PI * 2); g.stroke(); g.setLineDash([]);
    for (let a = 0; a < 360; a += 30) { const [dx, dy] = dir(a), k = a % 90 ? 0.94 : 0.88; g.strokeStyle = 'rgba(242,238,232,.6)'; g.beginPath(); g.moveTo(p.x + dx * R * k, p.y + dy * R * k); g.lineTo(p.x + dx * R, p.y + dy * R); g.stroke(); }
    g.font = '700 11px Manrope, Inter, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    [['N', 0], ['E', 90], ['S', 180], ['W', 270]].forEach(([l, a]) => { const [dx, dy] = dir(a); g.fillStyle = l === 'N' ? '#FFB37A' : 'rgba(242,238,232,.8)'; g.fillText(l, p.x + dx * (R + 12), p.y + dy * (R + 12)); });
    const ringPt = (az, alt) => { const r = R * (1 - Math.max(0, alt) / 90); const [dx, dy] = dir(az); return [p.x + dx * r, p.y + dy * r]; };
    // the moon's track (dashed), then the sun's, coloured by the light
    g.lineWidth = 2; g.setLineDash([3, 4]); g.strokeStyle = 'rgba(159,216,255,.75)'; g.beginPath();
    let on = false; for (const pt of d.moonPath) { if (pt.alt < 0) { on = false; continue; } const [x, y] = ringPt(pt.az, pt.alt); if (!on) { g.moveTo(x, y); on = true; } else g.lineTo(x, y); } g.stroke(); g.setLineDash([]);
    g.lineWidth = 4; g.lineCap = 'round';
    for (let i = 1; i < d.sunPath.length; i++) {
      const a = d.sunPath[i - 1], b = d.sunPath[i];
      if (a.alt < 0 && b.alt < 0) continue;
      const [x1, y1] = ringPt(a.az, a.alt), [x2, y2] = ringPt(b.az, b.alt);
      g.strokeStyle = PH[phaseOf(b.t)] || BAND.golden; g.globalAlpha = b.alt < 6 ? 1 : 0.85;
      if (b.alt < 6 && b.alt > -1) g.strokeStyle = BAND.golden;
      g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
    }
    g.globalAlpha = 1;
    // the sun and moon at the chosen time
    const disc = (az, alt, col, r) => { const [x, y] = ringPt(az, alt); const gr = g.createRadialGradient(x, y, 0, x, y, r * 3); gr.addColorStop(0, col); gr.addColorStop(1, col + '00'); g.fillStyle = gr; g.beginPath(); g.arc(x, y, r * 3, 0, Math.PI * 2); g.fill(); g.fillStyle = col; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); g.strokeStyle = 'rgba(10,14,24,.8)'; g.lineWidth = 1.5; g.stroke(); };
    if (m.alt > 0) disc(m.az, m.alt, COL.moon, 6);
    if (s.alt > -6) disc(s.az, Math.max(0, s.alt), COL.sun, 7.5);
    g.restore();
    // labels just outside the ring
    if (d.riseAz != null) tag(d.riseAz, `Sunrise ${fmtTime(d.rise, o)}`, COL.sunrise, R + 40);
    if (d.setAz != null) tag(d.setAz, `Sunset ${fmtTime(d.set, o)}`, COL.sunset, R + 40);
    if (d.mriseAz != null) tag(d.mriseAz, `Moonrise ${fmtTime(d.mrise, o)}`, COL.moon, R + 74);
    if (d.msetAz != null) tag(d.msetAz, `Moonset ${fmtTime(d.mset, o)}`, COL.moonrs, R + 74);
  };

  /* ---------- the timeline ---------- */
  const line = q('.lm-line'), lc = line.getContext('2d');
  const sizeLine = () => { const r = line.getBoundingClientRect(); line.width = r.width * dpr; line.height = r.height * dpr; };
  const drawLine = () => {
    if (!LM) return;
    const g = lc, W = line.width / dpr, H = line.height / dpr, pad = 6, x0 = pad, x1 = W - pad, top = 4, bot = H - 16;
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    const X = tt => x0 + (tt - LM.midnight) / 86400 * (x1 - x0);
    const mid = top + (bot - top) * 0.58, Y = alt => mid - alt / 90 * (bot - top) * 0.95;
    g.save(); g.beginPath(); if (g.roundRect) g.roundRect(x0, top, x1 - x0, bot - top, 12); else g.rect(x0, top, x1 - x0, bot - top); g.clip();
    for (let x = x0; x < x1; x += 3) { const tt = LM.midnight + (x - x0) / (x1 - x0) * 86400; g.fillStyle = PH[phaseOf(tt)] || BAND.night; g.fillRect(x, top, 3.5, bot - top); }
    g.strokeStyle = 'rgba(242,238,232,.35)'; g.lineWidth = 1; g.beginPath(); g.moveTo(x0, mid); g.lineTo(x1, mid); g.stroke();
    const curve = (path, col, dash) => { g.strokeStyle = col; g.lineWidth = 2; g.setLineDash(dash || []); g.beginPath(); path.forEach((pt, i) => { const x = X(pt.t), y = Y(pt.alt); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.stroke(); g.setLineDash([]); };
    curve(LM.day.moonPath, 'rgba(159,216,255,.85)', [4, 4]); curve(LM.day.sunPath, COL.sun);
    g.restore();
    g.fillStyle = 'rgba(242,238,232,.7)'; g.font = '500 10px Manrope, Inter, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    for (let h = 3; h < 24; h += 3) { const x = x0 + h / 24 * (x1 - x0); g.fillText(h === 12 ? '12pm' : h < 12 ? `${h}am` : `${h - 12}pm`, x, H - 3); }
    const x = X(LM.cur), s = sunAt(LM.cur, LM.lat, LM.lon), m = moonAt(LM.cur, LM.lat, LM.lon);
    g.strokeStyle = '#F2EEE8'; g.lineWidth = 2; g.beginPath(); g.moveTo(x, top - 2); g.lineTo(x, bot + 2); g.stroke();
    const dot = (alt, col, r) => { g.fillStyle = col; g.strokeStyle = 'rgba(10,14,24,.85)'; g.lineWidth = 1.5; g.beginPath(); g.arc(x, Math.max(top + r, Math.min(bot - r, Y(alt))), r, 0, Math.PI * 2); g.fill(); g.stroke(); };
    dot(m.alt, COL.moon, 5); dot(s.alt, COL.sun, 6.5);
  };

  /* ---------- the words: where the sun and moon are, and what the light is doing ---------- */
  const read = () => {
    const s = sunAt(LM.cur, LM.lat, LM.lon), m = moonAt(LM.cur, LM.lat, LM.lon), ph = phaseOf(LM.cur), d = LM.day;
    const shadow = s.alt > 0.5 ? 1 / Math.tan(s.alt * D2R) : null;
    const sunTxt = s.alt > 0 ? `${Math.round(s.alt)}° up, ${Math.round(s.az)}° ${compass(s.az)}` : `${Math.round(-s.alt)}° below the horizon`;
    const lit = Math.round((d.ill.fraction || 0) * 100);
    const moonTxt = m.alt > 0 ? `${Math.round(m.alt)}° up, ${Math.round(m.az)}° ${compass(m.az)}` : d.mrise && d.mrise > LM.cur ? `rises ${fmtTime(d.mrise, offset)}` : 'below the horizon';
    let tgt = '';
    if (LM.target) {
      const b = bearing(LM, LM.target), dist = km(LM, LM.target);
      tgt = `<p class="lm-r tgt"><i style="--c:${COL.target}"></i><b>Target</b><span>${Math.round(b)}° ${compass(b)}, ${dist < 1 ? `${Math.round(dist * 1000)} m` : `${dist.toFixed(1)} km`} away${s.alt > -1 ? `. The sun is ${Math.round(Math.abs(((s.az - b + 540) % 360) - 180))}° off it` : ''}</span></p>`;
    }
    q('.lm-read').innerHTML = `
      <p class="lm-phase" style="--c:${PH[ph] || BAND.night}"><i></i>${esc(cap(ph))}${shadow != null && shadow < 12 ? `<span>Shadows ${shadow >= 3 ? Math.round(shadow) : shadow.toFixed(1)}× as long as things are tall</span>` : ''}</p>
      <p class="lm-r"><i style="--c:${COL.sun}"></i><b>Sun</b><span>${sunTxt}</span></p>
      <p class="lm-r"><i style="--c:${COL.moon}"></i><b>Moon</b><span>${esc(moonPhaseName(d.ill.phase))}, ${lit}% lit, ${moonTxt}</span></p>${tgt}`;
    q('.lm-time').textContent = fmtTime(LM.cur, offset);
    q('.lm-date').textContent = fmtDayDate(LM.midnight + 43200, offset);
    line.setAttribute('aria-valuetext', `${fmtTime(LM.cur, offset)}, ${ph}`);
    root.querySelectorAll('.lm-chip').forEach(c => c.classList.toggle('on', Math.abs(Number(c.dataset.jump) - LM.cur) < 450));
  };
  // keep the pin in the middle of the map you can see, between the chips and the panel
  const centreOn = (ll, zoom) => {
    map.setView(ll, zoom ?? map.getZoom(), { animate: false });
    const H = root.clientHeight, topY = (q('.lm-chips').getBoundingClientRect().bottom || 110), botY = H - (q('.lm-panel').offsetHeight + 16);
    map.panBy([0, Math.round(H / 2 - (topY + botY) / 2)], { animate: false });
  };
  const redraw = () => { drawOver(); drawLine(); read(); root.style.setProperty('--lm-panel', `${q('.lm-panel').offsetHeight + 8}px`); };
  const setTime = (tt, snap) => { LM.cur = Math.max(LM.midnight, Math.min(LM.midnight + 86340, snap ? tt : Math.round(tt / 300) * 300)); redraw(); };
  const setDay = () => { computeDay(); chips(); redraw(); if (LM.root.style.getPropertyValue('--lm-panel')) sizePanel(); };

  /* ---------- find a place: your spots first, then a search of anywhere (8.20) ---------- */
  const movePin = (la, lo, nm) => {
    LM.lat = la; LM.lon = lo; pin.setLatLng([la, lo]); q('.lm-place').textContent = nm;
    marksCache.clear(); centreOn([la, lo], Math.max(map.getZoom(), 14)); setDay();
  };
  const closeSearch = () => { q('.lm-search').hidden = true; root.classList.remove('searching'); q('[data-lm="search"]').setAttribute('aria-expanded', 'false'); };
  let found = [], seq = 0, timer = null;
  const row = (r, i, kind) => `<button class="lm-res" role="option" data-pick="${kind}:${i}"><b>${esc(r.name)}</b>${r.detail ? `<small>${esc(r.detail)}</small>` : ''}</button>`;
  const showResults = (spots, places, state) => {
    found = { spots, places };
    q('.lm-results').innerHTML = `${spots.length ? `<p class="lm-res-h">Your spots</p>${spots.map((r, i) => row(r, i, 's')).join('')}` : ''}
      ${state === 'loading' ? '<p class="lm-res-h">Searching…</p>' : places.length ? `<p class="lm-res-h">Places</p>${places.map((r, i) => row(r, i, 'p')).join('')}` : state === 'none' ? '<p class="lm-res-none">No places found. Try a nearby town, or a beach or lookout name.</p>' : state === 'error' ? '<p class="lm-res-none">Search isn\'t available right now. You can still drag the pin.</p>' : ''}`;
    root.querySelectorAll('[data-pick]').forEach(b => b.onclick = () => {
      const [k, i] = b.dataset.pick.split(':'); const r = (k === 's' ? found.spots : found.places)[Number(i)];
      if (!r) return; closeSearch(); movePin(r.lat, r.lon, r.name);
    });
  };
  const mySpots = text => {
    const t = text.trim().toLowerCase(), here = { lat: LM.lat, lon: LM.lon };
    return S().spots.filter(sp => sp.lat != null && (!t || sp.name.toLowerCase().includes(t)))
      .map(sp => ({ name: sp.name, detail: `${km(here, sp) < 1 ? 'Here' : `${Math.round(km(here, sp))} km away`}`, lat: sp.lat, lon: sp.lon, d: km(here, sp) }))
      .sort((a, b) => a.d - b.d).slice(0, t ? 8 : 6);
  };
  const runSearch = () => {
    const text = q('.lm-q').value, spots = mySpots(text);
    clearTimeout(timer);
    if (text.trim().length < 3) { showResults(spots, [], ''); return; }
    showResults(spots, [], 'loading');
    const my = ++seq;
    timer = setTimeout(async () => {
      try { const res = await searchPlaces(text.trim(), S().settings.home || { lat: LM.lat, lon: LM.lon }); if (my === seq && LM) showResults(spots, res, res.length ? '' : 'none'); }
      catch { if (my === seq && LM) showResults(spots, [], 'error'); }
    }, 550);   // the place search allows about one request a second
  };
  q('.lm-q').addEventListener('input', runSearch);
  q('.lm-q').addEventListener('keydown', ev => {
    if (ev.key === 'Escape') closeSearch();
    if (ev.key === 'Enter') { ev.preventDefault(); const first = root.querySelector('[data-pick]'); if (first) first.click(); }
  });

  /* ---------- wiring ---------- */
  const fromLine = ev => { const r = line.getBoundingClientRect(); setTime(LM.midnight + (ev.clientX - r.left - 6) / (r.width - 12) * 86400); };
  let drag = false;
  line.addEventListener('pointerdown', ev => { drag = true; try { line.setPointerCapture(ev.pointerId); } catch {} fromLine(ev); });
  line.addEventListener('pointermove', ev => { if (drag) fromLine(ev); });
  line.addEventListener('pointerup', () => { drag = false; }); line.addEventListener('pointercancel', () => { drag = false; });
  line.addEventListener('keydown', ev => { const st = { ArrowRight: 300, ArrowLeft: -300, PageUp: 3600, PageDown: -3600 }[ev.key]; if (st) { ev.preventDefault(); setTime(LM.cur + st); } });
  map.on('move zoom resize viewreset', drawOver);
  pin.on('drag', () => { const ll = pin.getLatLng(); LM.lat = ll.lat; LM.lon = ll.lng; drawOver(); });
  pin.on('dragend', () => { const ll = pin.getLatLng(); LM.lat = ll.lat; LM.lon = ll.lng; q('.lm-place').textContent = 'Dropped pin'; setDay(); });
  const hint = (text) => { const h = q('.lm-hint'); h.hidden = !text; h.textContent = text || ''; };
  map.on('click', ev => {
    if (!q('.lm-search').hidden) { closeSearch(); return; }
    if (!LM.targetMode) return;
    LM.targetMode = false; root.classList.remove('picking'); hint('');
    LM.target = { lat: ev.latlng.lat, lon: ev.latlng.lng };
    if (LM.tmark) LM.tmark.remove();
    LM.tmark = L.marker(ev.latlng, { keyboard: false, icon: L.divIcon({ className: 'lm-tgt', html: '<span></span>', iconSize: [22, 22], iconAnchor: [11, 11] }) }).addTo(map);
    redraw();
    q('[data-lm="target"] span').textContent = 'Find dates';
  });
  const sizePanel = () => root.style.setProperty('--lm-panel', `${q('.lm-panel').offsetHeight + 8}px`);
  LM.onResize = () => { sizePanel(); sizeOver(); sizeLine(); redraw(); };
  window.addEventListener('resize', LM.onResize);
  root.addEventListener('click', async ev => {
    const b = ev.target.closest('[data-lm]'); if (!b) return;
    const a = b.dataset.lm;
    if (a === 'search') {
      const box = q('.lm-search'), open = box.hidden;
      if (!open) return closeSearch();
      box.hidden = false; root.classList.add('searching'); b.setAttribute('aria-expanded', 'true');
      q('.lm-q').value = ''; runSearch(); setTimeout(() => q('.lm-q').focus(), 30); return;
    }
    if (a === 'close') { const bk = LM.back; closeLightMap(); if (bk) bk(); return; }
    if (a === 'prev' || a === 'next') { const k = a === 'prev' ? -86400 : 86400; LM.midnight = dayStart(LM.midnight + 43200 + k); LM.cur += k; setDay(); return; }
    if (a === 'now') { const n = Date.now() / 1000; LM.midnight = dayStart(n); LM.cur = Math.round(n / 300) * 300; setDay(); return; }
    if (a === 'centre') { centreOn([LM.lat, LM.lon], Math.max(map.getZoom(), 13)); return; }
    if (a === 'layers') { map.removeLayer(base[LM.layer]); LM.layer = LM.layer === 'sat' ? 'map' : 'sat'; base[LM.layer].addTo(map); try { localStorage.setItem('tidelight:lmLayer', LM.layer); } catch {} toast(LM.layer === 'sat' ? 'Satellite view' : 'Map view'); return; }
    if (a === 'locate') {
      try { const pos = await getPosition(); LM.lat = pos.lat; LM.lon = pos.lon; pin.setLatLng([pos.lat, pos.lon]); centreOn([pos.lat, pos.lon], Math.max(map.getZoom(), 14)); q('.lm-place').textContent = 'Where you are now'; setDay(); }
      catch { toast("Couldn't find you. Check location is on for Tidelight.", 4000); }
      return;
    }
    if (a === 'sky') { import('./skyar.js?v=8.21').then(mod => mod.openSkyAR({ lat: LM.lat, lon: LM.lon, name: q('.lm-place').textContent, time: LM.cur })); return; }
    if (a === 'cloud') { const keep = { t: LM.cur, lat: LM.lat, lon: LM.lon, zoom: 9 }; closeLightMap(); import('./cloudmap.js?v=8.21').then(mod => mod.openCloudMap(keep)); return; }
    if (a === 'target') {
      if (LM.target && !LM.targetMode && b.querySelector('span').textContent === 'Find dates') {
        const pl = await import('./planners.js?v=8.21'), al = pl.alignState();
        al.stand = { lat: LM.lat, lon: LM.lon, name: q('.lm-place').textContent };
        al.target = { lat: LM.target.lat, lon: LM.target.lon, name: 'Your target' }; al.bearing = bearing(LM, LM.target); al.open = null;
        closeLightMap(); pl.openAligner(); return;
      }
      LM.targetMode = true; root.classList.add('picking');
      hint('Tap the thing you want the sun or moon behind: a lighthouse, a peak, a tree.');
    }
  });

  requestAnimationFrame(() => { sizeOver(); sizeLine(); map.invalidateSize(); setDay(); sizePanel(); centreOn([lat, lon], 14); drawOver(); });
}

// From the Tools tab: where you are now, or home.
export async function openLightMapHere() {
  let pos = null;
  try { pos = await getPosition(); } catch { pos = null; }
  const { S } = await import('./core.js?v=8.21');
  const st = S(), fb = st.settings.home || st.spots[0] || null;
  const p = pos || fb;
  if (!p) { toast('Turn on location, or set your home under You, to use the light map.', 5000); return; }
  openLightMap({ name: pos ? 'Where you are now' : p.name || 'Home', lat: p.lat, lon: p.lon, offset: -new Date().getTimezoneOffset() * 60, t: Date.now() / 1000 });
}
