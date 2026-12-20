// Tidelight 8.22: storms on the radar right now. Reads the latest RainViewer radar around you and the
// frame from about half an hour before, finds the heavy cells (the warm colours: about 40 dBZ and up,
// where thunderstorm cores sit), matches each to where it was, and works out which way it's heading,
// how fast, and whether it will pass near you. Radar shows rain, not lightning, so a heavy core is the
// best sign of a storm that radar can give.
import { fetchRadarFrames } from './api.js?v=8.25';
import { esc, fmtTime, getPosition, haversineKm } from './util.js?v=8.25';
import { S } from './core.js?v=8.25';
import { compass16, COMPASS_NAME } from './seas.js?v=8.25';

const Z = 7, T = 256, N = 3, BLK = 4;            // zoom 7 (the free tiles' limit), 3x3 tiles, 4-pixel blocks
export const D2R = Math.PI / 180;
const worldPx = (lat, lon) => {
  const n = T * 2 ** Z, s = Math.sin(lat * D2R);
  return [(lon + 180) / 360 * n, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n];
};
const lonLat = (x, y) => {
  const n = T * 2 ** Z;
  return [Math.atan(Math.sinh(Math.PI * (1 - 2 * y / n))) / D2R, x / n * 360 - 180];
};
export const bearing = (a, b) => {
  const p1 = a.lat * D2R, p2 = b.lat * D2R, dl = (b.lon - a.lon) * D2R;
  return (Math.atan2(Math.sin(dl) * Math.cos(p2), Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl)) / D2R + 360) % 360;
};
export const dirWord = deg => COMPASS_NAME[compass16(deg)] || '';
// 0 none, 1 light, 2 moderate, 3 heavy (yellow), 4 very heavy (orange), 5 intense (red, pink or white)
function level(r, g, b, a) {
  if (a < 60) return 0;
  if (r > 225 && g > 225 && b > 225) return 5;
  if (r > 190 && b > 150 && g < 150) return 5;
  if (r > 190 && g < 90) return 5;
  if (r > 190 && g < 170) return 4;
  if (r > 190 && g >= 170) return 3;
  return r + g + b > 420 ? 1 : 2;
}
const loadImg = url => new Promise((res, rej) => {
  const im = new Image(); im.crossOrigin = 'anonymous';
  const timer = setTimeout(() => rej(new Error('timeout')), 15000);
  im.onload = () => { clearTimeout(timer); res(im); }; im.onerror = () => { clearTimeout(timer); rej(new Error('tile')); };
  im.src = url;
});

// One radar frame around a point: a grid of 4-pixel blocks, each holding its strongest level.
async function readFrame(frame, here) {
  const [wx, wy] = worldPx(here.lat, here.lon);
  const tx0 = Math.floor(wx / T) - 1, ty0 = Math.floor(wy / T) - 1;
  const c = document.createElement('canvas'); c.width = c.height = T * N;
  const g = c.getContext('2d', { willReadFrequently: true });
  let got = 0;
  await Promise.all([...Array(N * N)].map(async (_, k) => {
    const tx = tx0 + (k % N), ty = ty0 + Math.floor(k / N);
    try { g.drawImage(await loadImg(frame.url.replace('{z}', Z).replace('{x}', tx).replace('{y}', ty)), (k % N) * T, Math.floor(k / N) * T); got++; } catch { /* a missing tile is just no rain there */ }
  }));
  if (!got) throw new Error('No radar tiles');
  const px = g.getImageData(0, 0, T * N, T * N).data, W = T * N / BLK;
  const grid = new Uint8Array(W * W);
  for (let by = 0; by < W; by++) for (let bx = 0; bx < W; bx++) {
    let m = 0;
    for (let y = 0; y < BLK; y++) for (let x = 0; x < BLK; x++) {
      const i = ((by * BLK + y) * T * N + bx * BLK + x) * 4;
      const l = level(px[i], px[i + 1], px[i + 2], px[i + 3]);
      if (l > m) m = l;
    }
    grid[by * W + bx] = m;
  }
  return { grid, W, ox: tx0 * T, oy: ty0 * T, time: frame.time };
}

// Heavy cells: joined blocks of level 3 and up. Each gets its middle (weighted by strength), size and peak.
function cells(f) {
  const { grid, W } = f, seen = new Uint8Array(W * W), out = [];
  for (let s = 0; s < W * W; s++) {
    if (seen[s] || grid[s] < 3) continue;
    const stack = [s]; seen[s] = 1;
    let n = 0, sx = 0, sy = 0, sw = 0, peak = 0;
    while (stack.length) {
      const k = stack.pop(), x = k % W, y = (k - x) / W, w = grid[k] - 2;
      n++; sx += x * w; sy += y * w; sw += w; peak = Math.max(peak, grid[k]);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
        const nx = x + dx, ny = y + dy, nk = ny * W + nx;
        if (nx < 0 || ny < 0 || nx >= W || ny >= W || seen[nk] || grid[nk] < 3) continue;
        seen[nk] = 1; stack.push(nk);
      }
    }
    if (n < 2) continue;   // a speck, not a storm
    const [lat, lon] = lonLat(f.ox + (sx / sw + 0.5) * BLK, f.oy + (sy / sw + 0.5) * BLK);
    out.push({ lat, lon, n, peak });
  }
  return out;
}

const toXY = (here, p) => [haversineKm(here, { lat: here.lat, lon: p.lon }) * Math.sign(p.lon - here.lon), haversineKm(here, { lat: p.lat, lon: here.lon }) * Math.sign(p.lat - here.lat)];

// Match each cell to where it was, then work out how it moves and whether it comes near.
export function trackCells(now, before, dtH, here, steer = null) {
  const moves = [];
  for (const c of now) {
    let best = null, bd = Infinity;
    for (const p of before) { const d = haversineKm(c, p); if (d < bd) { bd = d; best = p; } }
    if (best && bd <= Math.max(15, 90 * dtH) && bd > 0.5) {
      const [x1, y1] = toXY(here, best), [x2, y2] = toXY(here, c);
      c.v = [(x2 - x1) / dtH, (y2 - y1) / dtH];
      if (Math.hypot(...c.v) <= 110) moves.push(c.v); else delete c.v;
    }
  }
  // cells without a match drift with the others (or with the models' steering wind)
  const med = k => { const a = moves.map(v => v[k]).sort((x, y) => x - y); return a[Math.floor(a.length / 2)]; };
  const fallback = moves.length >= 2 ? [med(0), med(1)] : steer;
  for (const c of now) {
    if (!c.v && fallback) { c.v = fallback; c.guess = true; }
    const [x, y] = toXY(here, c);
    c.km = Math.hypot(x, y); c.from = bearing(here, c);
    if (c.v) {
      const sp = Math.hypot(...c.v);
      c.speed = sp; c.heading = (Math.atan2(c.v[0], c.v[1]) / D2R + 360) % 360;
      const tStar = sp > 3 ? -(x * c.v[0] + y * c.v[1]) / (sp * sp) : -1;   // hours until it's closest
      if (tStar > 0 && tStar < 3) { c.closeH = tStar; c.closeKm = Math.hypot(x + c.v[0] * tStar, y + c.v[1] * tStar); }
    }
  }
  return now.sort((a, b) => a.km - b.km);
}

const STRENGTH = { 3: 'Heavy', 4: 'Very heavy', 5: 'Intense' };
export function cellLine(c, off) {
  const where = c.km < 8 ? 'Over you' : `${Math.round(c.km)} km ${dirWord(c.from)}`;
  const move = c.speed != null ? (c.speed < 8 ? 'nearly still' : `moving ${dirWord(c.heading)} at ${Math.round(c.speed / 5) * 5} km/h${c.guess ? ' (estimated)' : ''}`) : 'movement not known yet';
  let near = '';
  if (c.closeH != null && c.km >= 8) {
    const hhmm = fmtTime(Math.round((Date.now() / 1000 + c.closeH * 3600) / 300) * 300, off);
    near = c.closeKm < 10 ? ` Heading your way: about ${hhmm}.` : c.closeKm < 30 ? ` Passes about ${Math.round(c.closeKm)} km from you around ${hhmm}.` : '';
  }
  return { head: `${STRENGTH[c.peak] || 'Heavy'} cell, ${where}`, body: `${move[0].toUpperCase()}${move.slice(1)}.${near}`, hot: c.closeH != null && c.closeKm < 10 && c.km >= 8 };
}

// The radar level (0 to 5) at a place, from a frame read by readFrame. -1 outside the frame.
export function rainAt(f, lat, lon) {
  const [x, y] = worldPx(lat, lon), bx = Math.floor((x - f.ox) / BLK), by = Math.floor((y - f.oy) / BLK);
  return bx < 0 || by < 0 || bx >= f.W || by >= f.W ? -1 : f.grid[by * f.W + bx];
}
export function steerFrom(areas, here) {
  const a = [...(areas || [])].filter(x => x.ing?.moveTo != null && x.ing?.moveKmh != null).sort((x, y) => haversineKm(here, x) - haversineKm(here, y))[0];
  return a ? [a.ing.moveKmh * Math.sin(a.ing.moveTo * D2R), a.ing.moveKmh * Math.cos(a.ing.moveTo * D2R)] : null;
}
// Read the latest radar around a place and track its heavy cells. Throws when the radar can't be read.
export async function scanRadar(here, steerV = null) {
  const frames = await fetchRadarFrames();
  const last = frames[frames.length - 1], prev = frames[Math.max(0, frames.length - 4)];
  const [now, before] = await Promise.all([readFrame(last, here), prev !== last ? readFrame(prev, here).catch(() => null) : null]);
  const dtH = before ? Math.max(0.1, (now.time - before.time) / 3600) : 0.5;
  const list = trackCells(cells(now), before ? cells(before) : [], dtH, here, steerV).filter(c => c.km <= 250);
  return { here, frame: now, last, dtH, list, at: Date.now() };
}
// Distances and timings again from a new position, without reading the radar again.
export function retrack(scan, here) {
  for (const c of scan.list) {
    const [x, y] = toXY(here, c);
    c.km = Math.hypot(x, y); c.from = bearing(here, c);
    delete c.closeH; delete c.closeKm;
    if (c.v) {
      const sp = Math.hypot(...c.v), tStar = sp > 3 ? -(x * c.v[0] + y * c.v[1]) / (sp * sp) : -1;
      if (tStar > 0 && tStar < 3) { c.closeH = tStar; c.closeKm = Math.hypot(x + c.v[0] * tStar, y + c.v[1] * tStar); }
    }
  }
  scan.list.sort((a, b) => a.km - b.km);
  scan.here = here;
  return scan;
}
export async function whereAmI(fallback = true) {
  try {
    const perm = await navigator.permissions?.query({ name: 'geolocation' }).catch(() => null);
    if (perm?.state === 'granted') return { ...(await Promise.race([getPosition(), new Promise((_, r) => setTimeout(() => r(new Error('slow')), 8000))])), mine: true };
  } catch { /* fall back to home */ }
  if (!fallback) return null;
  const st = S(), h = st.settings.home || st.spots[0];
  return h ? { lat: h.lat, lon: h.lon, mine: false } : null;
}

let map = null;
export async function liveStorms(el, { steer = null } = {}) {
  if (!el) return;
  const here = await whereAmI();
  if (!here) { el.hidden = true; return; }
  let scan;
  try { scan = await scanRadar(here, steerFrom(steer, here)); }
  catch { el.innerHTML = '<p class="small muted">Live radar isn\'t available right now. Try again in a few minutes.</p>'; return; }
  const { list, last, dtH } = scan, mine = here.mine;
  const off = -new Date().getTimezoneOffset() * 60;
  const age = Math.max(0, Math.round((Date.now() / 1000 - last.time) / 60));
  const fromWord = mine ? 'you' : 'home';
  const lines = list.slice(0, 4).map(c => cellLine(c, off));
  const lead = !list.length ? `No heavy cells within 250 km of ${fromWord} right now.`
    : lines.some(l => l.hot) ? 'A heavy cell is heading your way.'
    : `${list.length === 1 ? 'One heavy cell' : `${list.length} heavy cells`} within 250 km of ${fromWord}.`;
  el.innerHTML = `
    <div class="sl-head"><span class="live-dot" aria-hidden="true"></span><b>Storms on the radar now</b><span class="small muted">${age} min ago</span></div>
    <p class="sl-lead">${esc(lead)}</p>
    ${lines.length ? `<ul class="sl-list">${lines.map(l => `<li class="${l.hot ? 'hot' : ''}"><b>${esc(l.head)}</b><span>${esc(l.body)}</span></li>`).join('')}</ul>` : ''}
    <div class="sl-map" id="slMap" role="img" aria-label="Radar map with the heavy cells marked"></div>
    <button class="btn primary sl-chase" id="slChase">Chase mode</button>
    <p class="small muted">From ${mine ? 'where you are' : 'home'}. Radar from RainViewer, compared with the frame ${Math.round(dtH * 60)} minutes earlier to see which way cells move. Radar shows rain, not lightning, and cells can grow or die quickly.</p>`;
  el.querySelector('#slChase').onclick = () => import('./chase.js?v=8.25').then(m => m.openChase({ steer }));
  const L = window.L;
  if (!L) { el.querySelector('#slMap')?.remove(); return; }
  try { map?.remove(); } catch {}
  map = L.map(el.querySelector('#slMap'), { zoomControl: false, attributionControl: false, dragging: true, scrollWheelZoom: false }).setView([here.lat, here.lon], 7);
  L.control.attribution({ prefix: false }).addTo(map);
  if (list.length) map.fitBounds(L.latLngBounds([[here.lat, here.lon], ...list.slice(0, 3).map(c => [c.lat, c.lon])]).pad(0.3), { maxZoom: 8 });
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 10, className: 'v8-tiles', attribution: '&copy; OpenStreetMap &copy; RainViewer' }).addTo(map);
  L.tileLayer(last.url, { opacity: 0.8, maxNativeZoom: 7, maxZoom: 10, zIndex: 5 }).addTo(map);
  L.circleMarker([here.lat, here.lon], { radius: 6, color: '#0B1014', weight: 2, fillColor: '#FFFFFF', fillOpacity: 1 }).addTo(map).bindTooltip(mine ? 'You' : 'Home');
  drawCells(L, map, list);
  setTimeout(() => map?.invalidateSize(), 60);
}
// Cells as rings, with a line to where each will be in 45 minutes.
export function drawCells(L, m, list, onPick = null) {
  const layers = [];
  for (const c of list.slice(0, 10)) {
    const ring = L.circleMarker([c.lat, c.lon], { radius: 7 + Math.min(8, c.n / 3), color: c.peak >= 5 ? '#FF5C8A' : '#FFB25C', weight: 2, fill: !!onPick, fillOpacity: 0.01 }).addTo(m);
    if (onPick) ring.on('click', () => onPick(c));
    layers.push(ring);
    if (c.v && c.speed >= 8) {
      const k = 0.75;
      const end = [c.lat + (c.v[1] * k) / 111, c.lon + (c.v[0] * k) / (111 * Math.cos(c.lat * D2R))];
      layers.push(L.polyline([[c.lat, c.lon], end], { color: '#F2EEE8', weight: 2, dashArray: c.guess ? '4 4' : null, interactive: false }).addTo(m));
      layers.push(L.circleMarker(end, { radius: 2.5, color: '#F2EEE8', fillColor: '#F2EEE8', fillOpacity: 1, weight: 1, interactive: false }).addTo(m));
    }
  }
  return layers;
}
