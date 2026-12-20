// Tidelight 8.21: a live look before you go. In the last few hours before a sunrise or sunset, this fetches
// the latest Himawari satellite image (NASA GIBS, about 20–40 minutes old) around the spot and reads the
// cloud along the line towards the sun: near (60–120 km, can hide the sun) and far (200–350 km, can stop the
// light reaching the cloud overhead). It shows the picture with that line drawn on, so you can judge it too.
// By day it uses the visible image; at night the infrared one, which can't see low cloud or fog.
import { fmtTime } from './util.js?v=8.24';

const WMS = 'https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi';
const LAYER = { day: 'Himawari_AHI_Band3_Red_Visible_1km', night: 'Himawari_AHI_Band13_Clean_Infrared' };
const D2R = Math.PI / 180, SPAN = 3.6, PX = 480;   // degrees either side of the spot, image size
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));

export const liveWindow = (e, now = Date.now() / 1000) => e && ['sunrise', 'sunset'].includes(e.type) && e.t - now < 3 * 3600 && e.t - now > -1800;

function dest(lat, lon, az, km) {
  const d = km / 6371, b = az * D2R, p1 = lat * D2R, l1 = lon * D2R;
  const p2 = Math.asin(Math.sin(p1) * Math.cos(d) + Math.cos(p1) * Math.sin(d) * Math.cos(b));
  const l2 = l1 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(p1), Math.cos(d) - Math.sin(p1) * Math.sin(p2));
  return [p2 / D2R, l2 / D2R];
}
const iso = t => new Date(t * 1000).toISOString().replace(/\.\d+Z$/, 'Z');
function loadImg(url) {
  return new Promise((res, rej) => { const im = new Image(); im.crossOrigin = 'anonymous'; im.onload = () => res(im); im.onerror = () => rej(new Error('image')); im.src = url; setTimeout(() => rej(new Error('timeout')), 20000); });
}

// The newest image that's actually there: GIBS posts each 10-minute scan 20–40 minutes late.
async function latest(e, mode) {
  const box = { s: e.spot.lat - SPAN, n: e.spot.lat + SPAN, w: e.spot.lon - SPAN / Math.cos(e.spot.lat * D2R), e: e.spot.lon + SPAN / Math.cos(e.spot.lat * D2R) };
  const start = Math.floor((Date.now() / 1000 - 20 * 60) / 600) * 600;
  for (let k = 0; k < 7; k++) {
    const t = start - k * 600;
    const q = new URLSearchParams({ SERVICE: 'WMS', REQUEST: 'GetMap', VERSION: '1.3.0', LAYERS: LAYER[mode], STYLES: '', CRS: 'EPSG:4326',
      BBOX: `${box.s},${box.w},${box.n},${box.e}`, WIDTH: String(PX), HEIGHT: String(PX), FORMAT: 'image/png', TRANSPARENT: 'true', TIME: iso(t) });
    try {
      const im = await loadImg(`${WMS}?${q}`);
      const c = document.createElement('canvas'); c.width = PX; c.height = PX;
      const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0, PX, PX);
      const px = g.getImageData(0, 0, PX, PX).data;
      let filled = 0; for (let i = 3; i < px.length; i += 4 * 37) if (px[i] > 200) filled++;
      if (filled > (px.length / (4 * 37)) * 0.6) return { canvas: c, px, t, box, mode };
    } catch { /* not posted yet, or blocked: try ten minutes earlier */ }
  }
  return null;
}

// Cloud along the line towards the sun, 0 (clear) to 1 (thick).
function readLine(img, e) {
  const { px, box } = img, az = e.sunAz ?? (e.type === 'sunset' ? 270 : 90);
  const toPix = (la, lo) => [Math.round((lo - box.w) / (box.e - box.w) * (PX - 1)), Math.round((box.n - la) / (box.n - box.s) * (PX - 1))];
  const lum = (x, y) => {
    let s = 0, n = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= PX || yy >= PX) continue;
      const i = (yy * PX + xx) * 4, r = px[i], gg = px[i + 1], b = px[i + 2];
      const l = 0.3 * r + 0.59 * gg + 0.11 * b, sat = Math.max(r, gg, b) - Math.min(r, gg, b);
      s += img.mode === 'night' && sat > 60 ? 255 : l; n++;   // coloured pixels in the infrared are the coldest, tallest tops
    }
    return n ? s / n : 0;
  };
  // by day bright is cloud; at night (infrared) bright is cold, high cloud
  const [lo, hi] = img.mode === 'day' ? [95, 175] : [120, 200];
  const cloudAt = km => { const [la, lon] = dest(e.spot.lat, e.spot.lon, az, km); const [x, y] = toPix(la, lon); return clamp((lum(x, y) - lo) / (hi - lo)); };
  const avg = (a, b) => { let s = 0, n = 0; for (let km = a; km <= b; km += 5) { s += cloudAt(km); n++; } return s / n; };
  return { here: avg(0, 25), near: avg(60, 120), far: avg(200, 350), az, toPix };
}

const word = x => (x < 0.2 ? 'clear' : x < 0.45 ? 'patchy' : x < 0.7 ? 'fairly cloudy' : 'thick');
export async function liveCheck(e, el) {
  if (!el || !liveWindow(e) || !window.SunCalc) return;
  const now = Date.now() / 1000;
  const sunNow = window.SunCalc.getPosition(new Date(), e.spot.lat, e.spot.lon).altitude / D2R;
  const mode = sunNow > 8 ? 'day' : 'night';
  el.hidden = false;
  el.innerHTML = '<p class="small muted">Checking the latest satellite image…</p>';
  const img = await latest(e, mode);
  if (!img) { el.innerHTML = '<p class="small muted">The live satellite check isn\'t available right now.</p>'; return; }
  const r = readLine(img, e), fc = e.sky || {};
  const cmp = (live, fcst, what) => {
    if (fcst == null) return `${what} looks ${word(live)} now.`;
    const d = live - fcst;
    return Math.abs(d) < 0.2 ? `${what} looks ${word(live)}, about as forecast.` : d > 0 ? `${what} looks ${word(live)}, cloudier than forecast.` : `${what} looks ${word(live)}, clearer than forecast.`;
  };
  const toward = e.type === 'sunset' ? 'towards the sunset' : 'towards the sunrise';
  const good = r.near < 0.35 && (r.far < 0.5);
  const lead = r.near >= 0.6 ? `Thick cloud on the horizon ${toward} right now. It could hide the sun.`
    : good ? `The way ${toward} looks open right now.` : `Some cloud along the way ${toward}.`;
  const age = Math.round((now - img.t) / 60);
  // the picture, with the line to the sun and the near and far stretches marked
  const out = document.createElement('canvas'); out.width = PX; out.height = PX; out.className = 'live-img';
  const g = out.getContext('2d'); g.drawImage(img.canvas, 0, 0);
  g.fillStyle = 'rgba(8,12,20,.18)'; g.fillRect(0, 0, PX, PX);
  const [x0, y0] = r.toPix(e.spot.lat, e.spot.lon);
  const seg = (a, b, col, w) => { const [la1, lo1] = dest(e.spot.lat, e.spot.lon, r.az, a), [la2, lo2] = dest(e.spot.lat, e.spot.lon, r.az, b); const [x1, y1] = r.toPix(la1, lo1), [x2, y2] = r.toPix(la2, lo2); g.strokeStyle = col; g.lineWidth = w; g.lineCap = 'round'; g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); };
  seg(0, 380, 'rgba(255,216,102,.55)', 2); seg(60, 120, '#FFB25C', 6); seg(200, 350, '#FF7B54', 6);
  g.fillStyle = '#fff'; g.strokeStyle = '#0B1014'; g.lineWidth = 3; g.beginPath(); g.arc(x0, y0, 6, 0, Math.PI * 2); g.stroke(); g.fill();
  el.innerHTML = `
    <div class="live-head"><span class="live-dot" aria-hidden="true"></span><b>Live satellite check</b><span class="small muted">${fmtTime(img.t, e.offset)}, ${age} min ago</span></div>
    <p class="live-lead">${lead}</p>
    <ul class="live-list"><li><i style="--c:#FFB25C"></i>${cmp(r.near, fc.near, 'The near horizon (60–120 km)')}</li>
      <li><i style="--c:#FF7B54"></i>${cmp(r.far, fc.far, 'Further out (200–350 km)')}</li>
      <li><i style="--c:#F2EEE8"></i>Overhead looks ${word(r.here)}${img.mode === 'night' ? '. At night the satellite only sees high and mid cloud, not low cloud or fog.' : '.'}</li></ul>`;
  const wrap = document.createElement('div'); wrap.className = 'live-pic'; wrap.appendChild(out);
  const cap = document.createElement('p'); cap.className = 'small muted';
  cap.textContent = `Himawari ${img.mode === 'day' ? 'visible' : 'infrared'} image from NASA GIBS. The yellow line runs from the spot towards the sun. Orange marks the near and far stretches.`;
  el.append(wrap, cap);
}
