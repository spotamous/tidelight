// Tidelight 8.24: chase mode. A full-screen live view for when you're out after storms: the latest radar
// with the heavy cells tracked, you on the map by GPS, a lightning-safety warning when a cell is close or
// coming at you, storm light and rainbow chances from the low sun, BOM's thunderstorm warnings, and an
// intercept plan for any cell you tap. The radar refreshes every 5 minutes and the screen stays awake.
import { esc, fmtTime, haversineKm, angleDiff, toast, getPosition } from './util.js?v=8.25';
import { placeName } from './api.js?v=8.25';
import { SUPABASE_URL } from './config.js?v=8.25';
import { scanRadar, retrack, whereAmI, steerFrom, drawCells, cellLine, rainAt, bearing, dirWord, D2R } from './stormradar.js?v=8.25';
import { isStormWarning, districtsOf } from './bom.js?v=8.25';

const REFRESH = 5 * 60e3;
const ROAD = 1.3, KMH = 70;          // roads wind about 30% past a straight line; country driving pace
const AHEAD_KM = 20;                 // stand this far in front of a cell's path: the structure, not the core
const off = () => -new Date().getTimezoneOffset() * 60;
const SC = () => window.SunCalc;
const sunAt = (t, p) => { const s = SC().getPosition(new Date(t * 1000), p.lat, p.lon); return { alt: s.altitude / D2R, az: (s.azimuth / D2R + 180 + 360) % 360 }; };
const move = (p, brg, km) => {
  const d = km / 6371, b = brg * D2R, p1 = p.lat * D2R, l1 = p.lon * D2R;
  const p2 = Math.asin(Math.sin(p1) * Math.cos(d) + Math.cos(p1) * Math.sin(d) * Math.cos(b));
  return { lat: p2 / D2R, lon: (l1 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(p1), Math.cos(d) - Math.sin(p1) * Math.sin(p2))) / D2R };
};
const after = (c, min) => (c.v ? { lat: c.lat + (c.v[1] * min / 60) / 111, lon: c.lon + (c.v[0] * min / 60) / (111 * Math.cos(c.lat * D2R)) } : { lat: c.lat, lon: c.lon });
const mapsLink = p => (/iPhone|iPad|Macintosh/.test(navigator.userAgent) && 'ontouchend' in document
  ? `https://maps.apple.com/?daddr=${p.lat.toFixed(5)},${p.lon.toFixed(5)}&dirflg=d`
  : `https://www.google.com/maps/dir/?api=1&destination=${p.lat.toFixed(5)},${p.lon.toFixed(5)}&travelmode=driving`);
const roundT = t => Math.round(t / 300) * 300;

/* ---------- BOM warnings, through the bom-warnings function ---------- */
let warnCache = null;
export async function fetchWarnings() {
  if (warnCache && Date.now() - warnCache.at < 3 * 60e3) return warnCache.items;
  const ac = new AbortController(), timer = setTimeout(() => ac.abort(), 10000);
  try {
    const r = await fetch(`${SUPABASE_URL}/functions/v1/bom-warnings`, { signal: ac.signal });
    const j = await r.json();
    const items = (j.items || []).filter(isStormWarning);
    warnCache = { at: Date.now(), items };
    return items;
  } finally { clearTimeout(timer); }
}
export function warningsHtml(items) {
  if (!items?.length) return '';
  return `<div class="bom-warn" role="alert">${items.slice(0, 3).map(w => `
    <a class="bom-item" href="${esc(w.link)}" target="_blank" rel="noopener">
      <b>${esc(/severe/i.test(w.title) ? 'Severe thunderstorm warning' : 'Thunderstorm warning')}</b>
      <span>${esc(districtsOf(w.title).join(', ') || w.title)}</span>
      <small>From the Bureau of Meteorology. Tap for the warning ›</small>
    </a>`).join('')}<p class="small muted">Always check BOM and VicEmergency. Tidelight isn't a warning service.</p></div>`;
}

/* ---------- the plan for one cell ---------- */
// Where to stand to get ahead of a moving cell: a point 20 km in front of where it will be when you can
// get there by road, with 10 minutes to set up. The first time that works wins.
export function intercept(here, c, now = Date.now() / 1000) {
  if (!c.v || c.speed < 8) return { still: true };
  const head = c.heading;
  // every spot along its path you can reach in time; the least driving wins, with a nudge towards sooner
  let pick = null;
  for (let T = 10; T <= 180; T += 5) {
    const P = after(c, T), V = move(P, head, AHEAD_KM);
    const km = haversineKm(here, V), drive = (km * ROAD) / KMH * 60 + 5;
    if (drive > T - 10) continue;
    const cost = drive + 0.25 * T;
    if (!pick || cost < pick.cost) pick = { cost, T, V, km, drive };
  }
  if (pick) {
    const { T, V, km, drive } = pick;
    // be set up 10 minutes before the cell is 20 km off; leave in time for the drive
    const ready = now + (T - 10) * 60, leave = Math.max(now, ready - drive * 60), A = after(c, T);
    const facing = bearing(V, A), dist = haversineKm(V, A);
    const sun = SC() ? sunAt(now + T * 60, V) : null;
    let light = '';
    if (sun && sun.alt > 0 && sun.alt < 30) {
      const d = angleDiff(sun.az, facing);
      light = d >= 120 ? 'Low sun behind you will light up the storm.' : d <= 50 ? "You'll be looking towards the sun. Expect silhouettes and backlit rain." : 'Side light on the storm. Good for texture in the base.';
    } else if (sun && sun.alt <= 0 && sun.alt > -12) light = 'Dusk light. Good for lightning once it gets darker.';
    const coming = c.closeKm != null && c.closeKm < 15;
    return { V, km: Math.round(km), drive: Math.round(drive), ready, leave, leaveNow: leave - now < 300, cellArrive: now + T * 60, facing, dist: Math.round(dist), light, coming, T, stay: km < 5 };
  }
  return { none: true };
}

/* ---------- what the low sun could do right now ---------- */
export function liveLight(scan, now = Date.now() / 1000) {
  const here = scan.here;
  if (!SC()) return [];
  const sun = sunAt(now, here), anti = (sun.az + 180) % 360, lines = [];
  const clearToSun = () => [5, 10, 15, 20, 25].every(km => { const p = move(here, sun.az, km); return rainAt(scan.frame, p.lat, p.lon) < 2; });
  if (sun.alt > 0 && sun.alt < 42 && rainAt(scan.frame, here.lat, here.lon) < 1 && clearToSun()) {
    const rain = [3, 6, 10, 15, 20, 30, 40].some(km => { const p = move(here, anti, km); return rainAt(scan.frame, p.lat, p.lon) >= 1; });
    if (rain) lines.push({ k: 'rainbow', t: `Rainbow chance now. There's rain to the ${dirWord(anti)} and sun on you. Look ${dirWord(anti)}: the top of the bow sits about ${Math.round(42 - sun.alt)}° up.` });
  }
  if (sun.alt > -1 && sun.alt < 15 && clearToSun()) {
    const lit = scan.list.find(c => c.km >= 15 && c.km <= 150 && angleDiff(c.from, anti) <= 60);
    if (lit) lines.push({ k: 'lit', t: `Low sun on the cell ${Math.round(lit.km)} km to the ${dirWord(lit.from)}. Its tower should be lit up. Stand with the sun at your back.` });
  }
  if (sun.alt > -5 && sun.alt < 10) {
    const going = scan.list.find(c => c.km <= 40 && c.v && (c.v[0] * Math.sin(c.from * D2R) + c.v[1] * Math.cos(c.from * D2R)) > 5);
    if (going) lines.push({ k: 'mammatus', t: `A storm ${Math.round(going.km)} km ${dirWord(going.from)} is moving away near sunset. Look up and back under its anvil for mammatus.` });
  }
  if (sun.alt >= 15) {
    const T = SC().getTimes(new Date(now * 1000), here.lat, here.lon).sunset?.getTime() / 1000;
    if (T && T > now && T - now < 2.5 * 3600) {
      const sAz = sunAt(T, here).az, sAnti = (sAz + 180) % 360, mins = (T - now) / 60;
      const c = scan.list.find(x => { const p = after(x, mins), km = haversineKm(here, p); return km >= 20 && km <= 120 && angleDiff(bearing(here, p), sAnti) <= 45; });
      if (c) lines.push({ k: 'sunset', t: `At sunset (${fmtTime(roundT(T), off())}) the cell now ${Math.round(c.km)} km ${dirWord(c.from)} should sit opposite the sun from here. That's the set-up for a lit-up storm.` });
    }
  }
  return lines;
}

/* ---------- the screen ---------- */
let st = null;
const ICON_X = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
const ICON_R = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.3-5.6"/><path d="M20 4v5h-5"/></svg>';
const ICON_ME = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="3.5"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg>';

export async function openChase({ steer = null } = {}) {
  if (st) closeChase();
  const L = window.L;
  if (!L) { toast('The map is still loading. Try again in a moment.'); return; }
  const el = document.createElement('div');
  el.className = 'chase lm';
  el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Chase mode');
  el.innerHTML = `
    <div class="lm-map" id="chMap"></div>
    <div class="lm-top">
      <button class="lm-round" id="chClose" aria-label="Close chase mode">${ICON_X}</button>
      <div class="lm-title"><b>Chase mode</b><span class="lm-place" id="chStatus">Reading the radar…</span></div>
      <button class="lm-round" id="chMe" aria-label="Centre on me">${ICON_ME}</button>
      <button class="lm-round" id="chRefresh" aria-label="Refresh the radar">${ICON_R}</button>
    </div>
    <section class="ch-panel" id="chPanel" aria-live="polite"><p class="small muted">Finding you…</p></section>`;
  document.body.appendChild(el);
  document.body.classList.add('chase-open');
  const map = L.map(el.querySelector('#chMap'), { zoomControl: false, attributionControl: false }).setView([-37.8, 145], 7);
  L.control.attribution({ prefix: false, position: 'topright' }).addTo(map);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 12, className: 'v8-tiles', attribution: '&copy; OpenStreetMap &copy; RainViewer' }).addTo(map);
  st = { el, map, L, steer, layers: [], radar: null, you: null, plan: [], pick: null, scan: null, warn: [], timer: null, watch: null, wake: null, lastPanel: 0 };
  el.querySelector('#chClose').onclick = closeChase;
  el.querySelector('#chRefresh').onclick = () => refresh(true);
  el.querySelector('#chMe').onclick = () => st?.here && map.setView([st.here.lat, st.here.lon], Math.max(map.getZoom(), 8));
  document.addEventListener('visibilitychange', onVisible);
  keepAwake();
  // where you are: GPS if it's allowed (asked here, since you opened chase mode), else home
  let here = await whereAmI(false);
  if (!here) here = await getPosition().then(p => ({ ...p, mine: true })).catch(() => null);
  if (!here) { here = await whereAmI(true); if (here) toast('Using home. Allow location for chase mode to follow you.'); }
  if (!st) return;
  if (!here) { st.el.querySelector('#chPanel').innerHTML = '<p>Set your home under You, or allow location, to use chase mode.</p>'; return; }
  st.here = here;
  map.setView([here.lat, here.lon], 8);
  if (here.mine && navigator.geolocation) {
    st.watch = navigator.geolocation.watchPosition(p => {
      if (!st) return;
      st.here = { lat: p.coords.latitude, lon: p.coords.longitude, mine: true };
      st.you?.setLatLng([st.here.lat, st.here.lon]);
      if (st.scan && Date.now() - st.lastPanel > 20000) { retrack(st.scan, st.here); panel(); }
    }, () => {}, { enableHighAccuracy: true, maximumAge: 30000 });
  }
  await refresh(true);
  st && (st.timer = setInterval(() => refresh(false), REFRESH));
}
function onVisible() { if (st && document.visibilityState === 'visible') { keepAwake(); if (!st.scan || Date.now() - st.scan.at > 3 * 60e3) refresh(false); } }
async function keepAwake() { try { if (st && navigator.wakeLock && !st.wake) { st.wake = await navigator.wakeLock.request('screen'); st.wake.addEventListener?.('release', () => { if (st) st.wake = null; }); } } catch { /* not allowed: fine */ } }
export function closeChase() {
  if (!st) return;
  clearInterval(st.timer);
  if (st.watch != null) navigator.geolocation.clearWatch(st.watch);
  try { st.wake?.release(); } catch {}
  try { st.map.remove(); } catch {}
  st.el.remove();
  document.body.classList.remove('chase-open');
  document.removeEventListener('visibilitychange', onVisible);
  st = null;
}

async function refresh(fit) {
  if (!st?.here) return;
  const s = st;
  s.el.querySelector('#chStatus').textContent = 'Reading the radar…';
  s.el.querySelector('#chRefresh').disabled = true;
  fetchWarnings().then(w => { if (st === s) { s.warn = w; panel(); } }).catch(() => {});
  try {
    const scan = await scanRadar(s.here, steerFrom(s.steer, s.here));
    if (st !== s) return;
    s.scan = scan;
    const { L, map } = s;
    s.radar?.remove();
    s.radar = L.tileLayer(scan.last.url, { opacity: 0.8, maxNativeZoom: 7, maxZoom: 12, zIndex: 5 }).addTo(map);
    s.layers.forEach(l => l.remove());
    s.layers = drawCells(L, map, scan.list, c => { s.pick = c; panel(); planOnMap(); });
    if (!s.you) s.you = L.circleMarker([s.here.lat, s.here.lon], { radius: 7, color: '#0B1014', weight: 2, fillColor: s.here.mine ? '#4FD1A5' : '#FFFFFF', fillOpacity: 1 }).addTo(map).bindTooltip(s.here.mine ? 'You' : 'Home');
    if (s.pick) s.pick = scan.list.find(c => haversineKm(c, s.pick) < 25) || null;
    if (fit && scan.list.length) map.fitBounds(L.latLngBounds([[s.here.lat, s.here.lon], ...scan.list.slice(0, 3).map(c => [c.lat, c.lon])]).pad(0.25), { maxZoom: 9, paddingBottomRight: [0, 200] });
    planOnMap();
    panel();
  } catch {
    if (st === s) { s.el.querySelector('#chStatus').textContent = "Couldn't read the radar. Trying again soon."; }
  } finally { if (st === s) s.el.querySelector('#chRefresh').disabled = false; }
}

function planOnMap() {
  const s = st;
  if (!s) return;
  s.plan.forEach(l => l.remove()); s.plan = [];
  if (!s.pick || !s.scan) return;
  const p = intercept(s.here, s.pick);
  if (!p.V) return;
  const { L, map } = s;
  s.plan.push(L.polyline([[s.here.lat, s.here.lon], [p.V.lat, p.V.lon]], { color: '#4FD1A5', weight: 2, dashArray: '6 6', interactive: false }).addTo(map));
  s.plan.push(L.circleMarker([p.V.lat, p.V.lon], { radius: 8, color: '#0B1014', weight: 2, fillColor: '#4FD1A5', fillOpacity: 1 }).addTo(map).bindTooltip('Stand here'));
}

function safety(list) {
  const near = list.find(c => c.km <= 12), coming = list.find(c => c.closeKm != null && c.closeKm < 12 && c.closeH * 60 <= 30);
  const c = near || coming;
  if (c) {
    const when = !near && c.closeH != null ? `, here in about ${Math.max(5, Math.round(c.closeH * 12) * 5)} min` : '';
    return `<div class="ch-danger" role="alert"><b>Lightning risk</b><span>A heavy cell is ${Math.round(c.km)} km ${c.km < 8 ? 'away' : `to the ${dirWord(c.from)}`}${when}. Lightning can strike 10 km or more from a storm. Shelter in a hard-topped car, and wait 30 minutes after the last thunder.</span></div>`;
  }
  const watch = list.find(c => c.km <= 25);
  return watch ? `<div class="ch-watch"><b>Keep an eye on it</b><span>A heavy cell is ${Math.round(watch.km)} km to the ${dirWord(watch.from)}.</span></div>` : '';
}

function panel() {
  const s = st;
  if (!s?.scan) return;
  s.lastPanel = Date.now();
  const { scan } = s, o = off();
  const age = Math.max(0, Math.round((Date.now() / 1000 - scan.last.time) / 60));
  s.el.querySelector('#chStatus').textContent = `${scan.list.length ? `${scan.list.length} heavy cell${scan.list.length > 1 ? 's' : ''}` : 'No heavy cells'} · radar ${age} min old`;
  const lines = liveLight(scan);
  const cellsHtml = scan.list.slice(0, 6).map((c, i) => { const l = cellLine(c, o); return `<button class="ch-cell ${l.hot ? 'hot' : ''} ${s.pick === c ? 'on' : ''}" data-cell="${i}"><b>${esc(l.head)}</b><span>${esc(l.body)}</span></button>`; }).join('');
  let plan = '';
  if (s.pick) {
    const p = intercept(s.here, s.pick);
    plan = p.still ? `<div class="ch-plan"><b>This cell is barely moving</b><p>Find an open view of it from 20 to 30 km away, with the sun behind you if you can. Stay out of the heavy rain and hail.</p></div>`
      : p.none ? `<div class="ch-plan"><b>Can't get ahead of this one</b><p>By road you can't get in front of it in the next 3 hours. Try a cell nearer its path, or watch it from where you are.</p></div>`
      : `<div class="ch-plan"><b>${p.coming ? "It's heading your way" : 'Get ahead of it'}</b>
          <p>${p.stay ? `You're already in a good spot. Find an open view and be set up by ${fmtTime(roundT(p.ready), o)}.` : `Head to <span id="chPlace">a spot ${p.km} km ${dirWord(bearing(s.here, p.V))}</span> (${p.km} km, about ${p.drive} min). ${p.leaveNow ? 'Leave now' : `Leave by ${fmtTime(roundT(p.leave), o)}`} to be set up by ${fmtTime(roundT(p.ready), o)}.`} The cell should then be about ${p.dist} km to the ${dirWord(p.facing)}, coming towards you. Shoot facing ${dirWord(p.facing)}.</p>
          ${p.light ? `<p>${esc(p.light)}</p>` : ''}
          <p class="small muted">Move on before it reaches you, about ${fmtTime(roundT(p.cellArrive + (AHEAD_KM / Math.max(8, s.pick.speed)) * 3600), o)}. Never drive into the heavy rain or hail core, or through floodwater. Drive times are straight-line estimates.</p>
          <a class="btn primary" href="${mapsLink(p.V)}" target="_blank" rel="noopener">Directions</a></div>`;
    if (p.V) placeName(p.V.lat, p.V.lon).then(n => { const x = s.el.querySelector('#chPlace'); if (n && x && st === s) x.textContent = `near ${n}`; }).catch(() => {});
  }
  s.el.querySelector('#chPanel').innerHTML = `
    ${warningsHtml(s.warn)}
    ${safety(scan.list)}
    ${lines.map(l => `<div class="ch-light ${l.k}">${esc(l.t)}</div>`).join('')}
    ${plan}
    ${scan.list.length ? `<h3 class="ch-h">Heavy cells${s.pick ? '' : ' <small>Tap one to plan an intercept</small>'}</h3><div class="ch-cells">${cellsHtml}</div>` : `<p class="small muted">No heavy cells within 250 km${s.here.mine ? ' of you' : ' of home'}. Radar checks again every 5 minutes.</p>`}
    <p class="small muted ch-foot">${s.here.mine ? 'Following your location.' : 'From home. Allow location to follow you.'} Radar from RainViewer refreshes every 5 minutes. It shows rain, not lightning.</p>`;
  s.el.querySelectorAll('[data-cell]').forEach(b => b.onclick = () => { const c = scan.list[+b.dataset.cell]; s.pick = s.pick === c ? null : c; panel(); planOnMap(); if (s.pick) s.map.panTo([c.lat, c.lon]); });
}
