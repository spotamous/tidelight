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
  loading = Promise.all([...SKY.map(k => one(k, `sky-${k}.jpg?v=1`)), one('sun', 'band-sun.webp?v=1'), one('moon', 'band-moon.webp?v=1'),
    one('low', 'cloud-low.webp?v=1'), one('mid', 'cloud-mid.webp?v=1'), one('high', 'cloud-high.webp?v=1')]);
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
  const slot = W / 24;
  // Everything that doesn't move is drawn once per day and screen size, then copied each frame (8.11):
  // the sky blend is most of the work, and only the clouds, stars and rain need redrawing.
  const wet = day.hours.map(h => (h.rain > 0.05 ? h.rain : 0));
  const sig = `${canvas.width}x${canvas.height}|${day.from}|${sr}|${ss}|${day.moon}|${wet.join(',')}|${SKY.filter(k => A[k]).length}${A.sun ? 's' : ''}`;
  if (canvas._bgSig !== sig) {
    const bg = canvas._bg ||= document.createElement('canvas');
    bg.width = canvas.width; bg.height = canvas.height;
    {
      const ctx = bg.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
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
        // sun at sunrise and sunset on the horizon, moon in the night
        const glow = (im, x, y, s, a = 1) => { if (!im) return; ctx.save(); ctx.globalAlpha = a; ctx.globalCompositeOperation = 'screen'; ctx.drawImage(im, x - s / 2, y - s / 2, s, s); ctx.restore(); };
        glow(A.sun, X(sr), Hh * 1.02, Hh * 0.5, 0.8); glow(A.sun, X(ss), Hh * 1.02, Hh * 0.5, 0.8);
        if (day.moon) glow(A.moon, X(day.moon), Hh * 0.3, Hh * 0.38, 0.95);
      // the grey of wet hours
      for (let i = 0; i < wet.length; i++) {
        if (!wet[i]) continue;
        let j = i; while (j + 1 < wet.length && wet[j + 1]) j++;
        const x0 = X(day.hours[i].t) - slot * 0.3, x1 = X(day.hours[j].t) + slot * 1.3, w = x1 - x0;
        const g = ctx.createLinearGradient(x0, 0, x1, 0);
        g.addColorStop(0, 'rgba(26,34,52,0)');
        for (let k = i; k <= j; k++) g.addColorStop(Math.min(0.999, Math.max(0.001, (X(day.hours[k].t) + slot * 0.5 - x0) / w)), `rgba(26,34,52,${0.55 * wet[k]})`);
        g.addColorStop(1, 'rgba(26,34,52,0)');
        ctx.fillStyle = g; ctx.fillRect(x0, 0, w, Hh);
        i = j;
      }
    }
    canvas._bgSig = sig;
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height); ctx.drawImage(canvas._bg, 0, 0); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  // twinkle: a few brighter stars in the dark hours
  const dark = t => (t < sr - 60 * M || t > ss + 70 * M) ? 1 : 0;
  for (let i = 0; i < 40; i++) {
    const x = rnd(i, 1) * W, t = day.from + x / W * 24 * H; if (!dark(t)) continue;
    const y = rnd(i, 2) * Hh * 0.7, tw = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(T * (1.2 + rnd(i, 3) * 2) + i));
    ctx.fillStyle = `rgba(255,255,255,${0.55 * tw})`; ctx.beginPath(); ctx.arc(x, y, 0.6 + rnd(i, 4) * 0.7, 0, Math.PI * 2); ctx.fill();
  }
  // forecast cloud: drifting puffs, lit by the time of day
  const tint = t => {
    const d = Math.min(Math.abs(t - sr), Math.abs(t - ss)) / M;
    if (dark(t)) return [78, 86, 118];
    if (d < 40) return [255, 170, 120];
    if (d < 90) return [255, 214, 170];
    return [246, 246, 252];
  };
  const SH = { low: [360, 200], mid: [420, 130], high: [560, 110] };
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
        const y = Hh * yb + (rnd(j, i, 7) - 0.5) * Hh * 0.12 + Math.sin(T * (0.42 + rnd(i, j, 9) * 0.25) + i * 1.3 + j * 2.1) * Hh * 0.035;   // a slow float up and down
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
  // rain: streaks falling through each run of wet hours (the grey is in the still layer)
  for (let i = 0; i < wet.length; i++) {
    if (!wet[i]) continue;
    let j = i; while (j + 1 < wet.length && wet[j + 1]) j++;
    const x0 = X(day.hours[i].t) - slot * 0.3, x1 = X(day.hours[j].t) + slot * 1.3, w = x1 - x0;
    ctx.save(); ctx.lineCap = 'round';
    const n = Math.round(w * 0.55);
    for (let d = 0; d < n; d++) {
      const x = x0 + rnd(d, i, 3) * w, k = Math.min(j, Math.max(i, i + Math.floor((x - x0 - slot * 0.3) / slot))), r = wet[k] || wet[i];
      if (rnd(d, i, 5) > 0.35 + 0.65 * r) continue;
      const speed = 70 + rnd(d, i, 7) * 50, len = 6 + rnd(d, i, 9) * 7, span = Hh + len + 10;
      const y = ((T * speed + rnd(d, i, 11) * span) % span) - len;
      const edge = Math.min(1, (x - x0) / (slot * 0.6), (x1 - x) / (slot * 0.6));
      ctx.strokeStyle = `rgba(205,222,255,${(0.25 + 0.45 * r) * Math.max(0, edge)})`;
      ctx.lineWidth = 0.8 + rnd(d, i, 13) * 0.6;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - len * 0.18, y + len); ctx.stroke();
    }
    ctx.restore();
    i = j;
  }
  // a soft vignette so the marks and labels read
  const v = ctx.createLinearGradient(0, 0, 0, Hh); v.addColorStop(0, 'rgba(8,12,22,.25)'); v.addColorStop(0.55, 'rgba(8,12,22,.08)'); v.addColorStop(1, 'rgba(8,12,22,.4)');
  ctx.fillStyle = v; ctx.fillRect(0, 0, W, Hh);
}
