// Tidelight v8: the light band. A day of sky from real sky pieces, blended at the day's own
// twilight, sunrise, sunset and blue hour times, with the forecast cloud hovering where it's due,
// rain falling in wet hours, the sun and moon in place, and stars at night.
const BASE = (typeof window !== 'undefined' && window.TL_ART) || './img/v8/';
const A = {};
let loading;
const SKY = ['night', 'predawn', 'sunrise', 'morning', 'midday', 'golden', 'sunset', 'bluehour'];
export function loadBandArt() {
  if (loading) return loading;
  const one = (k, f) => new Promise(r => { const i = new Image(); i.onload = () => { A[k] = i; r(); }; i.onerror = () => r(); i.src = BASE + f; });
  loading = Promise.all([...SKY.map(k => one(k, `sky-${k}.jpg?v=1`)), one('sun', 'band-sun.png?v=1'), one('moon', 'band-moon.png?v=1'),
    one('rain', 'band-rain.png?v=1'), one('low', 'cloud-low.webp?v=1'), one('mid', 'cloud-mid.webp?v=1'), one('high', 'cloud-high.webp?v=1')]);
  return loading;
}
const rnd = (a, b = 0, c = 0) => { const s = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453; return s - Math.floor(s); };
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const H = 3600e3, M = 60e3;

// day: { from (ms, band start), sunrise, sunset, hours: [{ t, low, mid, high, rain }] }, T: seconds (animation clock)
export function drawBand(canvas, day, T = 0) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const W = canvas.clientWidth, Hh = canvas.clientHeight;
  if (canvas.width !== Math.round(W * dpr)) { canvas.width = Math.round(W * dpr); canvas.height = Math.round(Hh * dpr); }
  const ctx = canvas.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const X = t => (t - day.from) / (24 * H) * W;
  const sr = day.sunrise, ss = day.sunset, noon = (sr + ss) / 2;
  // the sky through the day, keyed to this day's sun
  const keys = [
    [day.from, 'night'], [sr - 110 * M, 'night'], [sr - 50 * M, 'predawn'], [sr + 10 * M, 'sunrise'], [sr + 110 * M, 'morning'],
    [noon, 'midday'], [ss - 130 * M, 'morning'], [ss - 60 * M, 'golden'], [ss + 8 * M, 'sunset'], [ss + 45 * M, 'bluehour'],
    [ss + 110 * M, 'night'], [day.from + 24 * H, 'night'],
  ];
  const tmp = drawBand.tmp ||= document.createElement('canvas');
  if (tmp.width !== canvas.width || tmp.height !== canvas.height) { tmp.width = canvas.width; tmp.height = canvas.height; }
  const tx = tmp.getContext('2d'); tx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const paint = (c, k, x0, x1) => {
    const im = A[k]; if (!im) return;
    if (k === 'night') { const sw = Math.min(im.width, (x1 - x0) / W * im.width * 1.6 + 2), sx = (x0 / W * im.width * 0.6) % (im.width - sw); c.drawImage(im, sx, im.height * 0.2, sw, im.height * 0.75, x0, 0, x1 - x0, Hh); }
    else c.drawImage(im, 0, 0, im.width, im.height, x0, 0, x1 - x0, Hh);
  };
  for (let i = 0; i < keys.length - 1; i++) {
    const [ta, ka] = keys[i], [tb, kb] = keys[i + 1], x0 = Math.max(0, X(ta)), x1 = Math.min(W, X(tb));
    if (x1 <= x0) continue;
    paint(ctx, ka, x0 - 0.5, x1 + 0.5);
    if (ka !== kb) {
      tx.clearRect(0, 0, W, Hh); paint(tx, kb, x0 - 0.5, x1 + 0.5);
      tx.globalCompositeOperation = 'destination-in';
      const g = tx.createLinearGradient(x0, 0, x1, 0); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,1)');
      tx.fillStyle = g; tx.fillRect(x0 - 1, 0, x1 - x0 + 2, Hh); tx.globalCompositeOperation = 'source-over';
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(tmp, 0, 0); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
  }
  // twinkle: a few brighter stars in the dark hours
  const dark = t => (t < sr - 60 * M || t > ss + 70 * M) ? 1 : 0;
  for (let i = 0; i < 40; i++) {
    const x = rnd(i, 1) * W, t = day.from + x / W * 24 * H; if (!dark(t)) continue;
    const y = rnd(i, 2) * Hh * 0.7, tw = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(T * (1.2 + rnd(i, 3) * 2) + i));
    ctx.fillStyle = `rgba(255,255,255,${0.55 * tw})`; ctx.beginPath(); ctx.arc(x, y, 0.6 + rnd(i, 4) * 0.7, 0, Math.PI * 2); ctx.fill();
  }
  // sun at sunrise and sunset on the horizon, moon in the night
  const glow = (im, x, y, s, a = 1) => { if (!im) return; ctx.save(); ctx.globalAlpha = a; ctx.globalCompositeOperation = 'screen'; ctx.drawImage(im, x - s / 2, y - s / 2, s, s); ctx.restore(); };
  glow(A.sun, X(sr), Hh * 1.02, Hh * 0.5, 0.8); glow(A.sun, X(ss), Hh * 1.02, Hh * 0.5, 0.8);
  if (day.moon) glow(A.moon, X(day.moon), Hh * 0.3, Hh * 0.38, 0.95);
  // forecast cloud: drifting puffs, lit by the time of day
  const tint = t => {
    const d = Math.min(Math.abs(t - sr), Math.abs(t - ss)) / M;
    if (dark(t)) return [78, 86, 118];
    if (d < 40) return [255, 170, 120];
    if (d < 90) return [255, 214, 170];
    return [246, 246, 252];
  };
  const SH = { low: [360, 200], mid: [420, 130], high: [560, 110] };
  const slot = W / 24;
  for (const k of ['high', 'mid', 'low']) {
    const im = A[k]; if (!im) continue;
    const yb = k === 'high' ? 0.2 : k === 'mid' ? 0.42 : 0.66;
    day.hours.forEach((h, i) => {
      const c = h[k] || 0; if (c < 0.15) return;
      const n = 1 + Math.round(c * 2);
      for (let j = 0; j < n; j++) {
        // cloud hovers and swells where the forecast puts it; it never drifts, so it never suggests weather moving through the day
        const x = X(h.t) + slot * ((j + 0.5) / n) + Math.sin(T * 0.35 + i * 1.7 + j * 2.3) * slot * 0.12;
        const w = slot * (k === 'high' ? 3.4 : 2.8) * (0.8 + 0.4 * rnd(i, j, k.length)) * (1 + 0.04 * Math.sin(T * 0.5 + i + j)), hh = w * SH[k][1] / SH[k][0];
        const y = Hh * yb + (rnd(j, i, 7) - 0.5) * Hh * 0.12 + Math.sin(T * 0.6 + i + j) * 0.8;
        const col = tint(h.t);
        const key = k + col.join();
        let t2 = drawBand.cache?.[key];   // the cloud sheet tinted for this light, made once
        if (!t2) {
          const o = document.createElement('canvas');
          o.width = im.width; o.height = im.height; const x2 = o.getContext('2d');
          x2.drawImage(im, 0, 0); x2.globalCompositeOperation = 'multiply'; x2.fillStyle = `rgb(${col})`; x2.fillRect(0, 0, o.width, o.height);
          x2.globalCompositeOperation = 'destination-in'; x2.drawImage(im, 0, 0);
          (drawBand.cache ||= {})[key] = t2 = o;
        }
        const si = Math.floor(rnd(i, j, 3) * 6);
        ctx.globalAlpha = clamp(0.35 + c * 0.7) * (k === 'high' ? 0.8 : 1);
        ctx.drawImage(t2, si * SH[k][0], 0, SH[k][0], SH[k][1], x - w / 2, y - hh / 2, w, hh);
        ctx.globalAlpha = 1;
      }
    });
  }
  // rain: streaks falling through the wet hours
  if (A.rain) day.hours.forEach(h => {
    if (!(h.rain > 0.05)) return;
    const x0 = X(h.t), w = slot, s = Hh * 1.4, off = (T * 60) % s;
    ctx.save(); ctx.beginPath(); ctx.rect(x0, 0, w, Hh); ctx.clip(); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'screen';
    ctx.fillStyle = `rgba(40,70,120,${0.35 * h.rain})`; ctx.fillRect(x0, 0, w, Hh);
    for (let pass = 0; pass < 2; pass++) for (let y = -s + off; y < Hh; y += s) ctx.drawImage(A.rain, x0 - 4 - pass * 9, y + pass * s * 0.37, s * 0.6, s);
    ctx.restore();
  });
  // a soft vignette so the marks and labels read
  const v = ctx.createLinearGradient(0, 0, 0, Hh); v.addColorStop(0, 'rgba(8,12,22,.25)'); v.addColorStop(0.55, 'rgba(8,12,22,.08)'); v.addColorStop(1, 'rgba(8,12,22,.4)');
  ctx.fillStyle = v; ctx.fillRect(0, 0, W, Hh);
}
