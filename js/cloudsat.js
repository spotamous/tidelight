// Tidelight v8: the cloud map's cloud and rain. Cloud is drawn from real cloud artwork, seen from
// above, laid where the forecast puts it; rain shows as radar-style cells, blue to violet.
const BASE = (typeof window !== 'undefined' && window.TL_ART) || './img/v8/';
const TEX = {};
let loading;
export function loadCloudTex() {
  if (loading) return loading;
  const one = k => new Promise(res => {
    const im = new Image();
    im.onload = () => {
      const c = document.createElement('canvas'); c.width = im.width; c.height = im.height;
      const x = c.getContext('2d'); x.drawImage(im, 0, 0);
      const d = x.getImageData(0, 0, c.width, c.height).data, n = c.width, a = new Float32Array(n * n);
      for (let i = 0; i < n * n; i++) a[i] = d[i * 4] / 255;
      TEX[k] = { a, n }; res();
    };
    im.onerror = () => res();
    im.src = BASE + `tex-${k}.png?v=1`;
  });
  loading = one('low');
  return loading;
}

// Rain as the radar shows it: light rain cyan, heavy rain violet, with a soft glow.
export function paintRain(canvas, grid, o = {}) {
  const dpr = o.dpr || Math.min(2, window.devicePixelRatio || 1);
  const W = canvas.clientWidth, H = canvas.clientHeight, w = Math.round(W * dpr), h = Math.round(H * dpr);
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d'), img = ctx.createImageData(w, h), out = img.data;
  const { gw, gh } = grid, arr = grid.rain; if (!arr) return;
  const T = TEX.low, n = T ? T.n : 1;
  for (let py = 0; py < h; py++) for (let px = 0; px < w; px++) {
    const gx = Math.min(gw - 1.001, px / w * (gw - 1)), gy = Math.min(gh - 1.001, py / h * (gh - 1));
    const x0 = gx | 0, y0 = gy | 0, fx = gx - x0, fy = gy - y0, i = y0 * gw + x0;
    const r = (arr[i] * (1 - fx) + arr[i + 1] * fx) * (1 - fy) + (arr[i + gw] * (1 - fx) + arr[i + gw + 1] * fx) * fy;
    if (r < 0.03) continue;
    const t = T ? T.a[((py * 2.6 | 0) % n) * n + ((px * 2.6 | 0) % n)] : 0.5;
    const d = Math.max(0, Math.min(1, (t + r * 0.85 - 1.05) / 0.07));
    if (d <= 0) continue;
    const q = Math.min(1, Math.max(0, (r - 0.6) * 2.5 + (t - 0.6))), j = (py * w + px) * 4;
    const edge = 1 - d;                                     // cell edges glow lighter
    out[j] = 70 + 90 * q + 120 * edge * 0.5; out[j + 1] = 175 - 95 * q + 70 * edge * 0.5; out[j + 2] = 255; out[j + 3] = 190 * d;
  }
  ctx.putImageData(img, 0, 0);
  // a soft glow around the cells
  const copy = document.createElement('canvas'); copy.width = w; copy.height = h; copy.getContext('2d').drawImage(canvas, 0, 0);
  ctx.save(); ctx.globalCompositeOperation = 'destination-over'; ctx.filter = `blur(${6 * dpr}px)`; ctx.globalAlpha = 0.9; ctx.drawImage(copy, 0, 0); ctx.restore();
}

// Fog: cloud on the ground. A soft, pale veil that hugs the land, patchy at its edges, drawn over
// the cloud so a foggy valley reads differently from low cloud overhead.
// The fog artwork: a seamless top-down texture of mist (8.8). Its density decides where thin fog shows.
const FOG = {};
let fogLoading;
export function loadFogTex() {
  return (fogLoading ||= new Promise(res => {
    const im = new Image();
    im.onload = () => {
      const n = 384, c = document.createElement('canvas'); c.width = c.height = n;
      const g = c.getContext('2d'); g.drawImage(im, 0, 0, n, n);
      const d = g.getImageData(0, 0, n, n).data, a = new Float32Array(n * n), l = new Float32Array(n * n);
      for (let i = 0; i < n * n; i++) { a[i] = d[i * 4 + 3] / 255; l[i] = d[i * 4] / 255; }
      FOG.a = a; FOG.l = l; FOG.n = n; res();
    };
    im.onerror = () => res();
    im.src = new URL('img/v8/fog-tex.webp?v=2', document.baseURI).href;
  }));
}
export function paintFog(canvas, grid, o = {}) {
  const arr = grid.fog; if (!arr) return;
  const { gw, gh } = grid;
  let any = false; for (let i = 0; i < arr.length; i++) if (arr[i] > 0.05) { any = true; break; }
  if (!any) return;
  const W = canvas.width, H = canvas.height, sc = 1, w = Math.max(1, Math.round(W * sc)), h = Math.max(1, Math.round(H * sc));
  const tmp = document.createElement('canvas'); tmp.width = w; tmp.height = h;
  const tc = tmp.getContext('2d'), img = tc.createImageData(w, h), out = img.data;
  const T = FOG.a ? FOG : null, n = T ? T.n : 1, z = o.zoom || 1, ox = o.ox || 0, oy = o.oy || 0;
  for (let py = 0; py < h; py++) for (let px = 0; px < w; px++) {
    const gx = Math.min(gw - 1.001, px / w * (gw - 1)), gy = Math.min(gh - 1.001, py / h * (gh - 1));
    const x0 = gx | 0, y0 = gy | 0, fx = gx - x0, fy = gy - y0, i = y0 * gw + x0;
    const f = (arr[i] * (1 - fx) + arr[i + 1] * fx) * (1 - fy) + (arr[i + gw] * (1 - fx) + arr[i + gw + 1] * fx) * fy;
    if (f < 0.05) continue;
    // the mist stays fixed to the ground as you pan; thin fog keeps only its densest wisps, thick fog fills in
    const tx = ((((px / sc + ox) * 0.7 / z) | 0) % n + n) % n, ty = ((((py / sc + oy) * 0.7 / z) | 0) % n + n) % n, k = ty * n + tx;
    const t = T ? T.a[k] : 0.5, lum = T ? T.l[k] : 0.85;
    // see-through even when thick, so the land and towns still show faintly beneath
    const a = Math.max(0, Math.min(1, (t + f * 0.95 - 0.8) / 0.6)) * (0.5 + 0.38 * t);
    if (a <= 0.01) continue;
    const j = (py * w + px) * 4, v = 185 + 65 * lum;
    out[j] = v; out[j + 1] = v + 5; out[j + 2] = Math.min(255, v + 14); out[j + 3] = 255 * a;
  }
  tc.putImageData(img, 0, 0);
  const ctx = canvas.getContext('2d');
  ctx.save(); ctx.filter = 'blur(0.8px)'; ctx.drawImage(tmp, 0, 0, W, H); ctx.restore();
}

// Clouds made from real cloud artwork (top-down, lit lavender and white). For each height the
// artwork is laid across the whole map like a cloud stock, anchored to the map so it moves with it;
// the forecast cover then decides where it shows: thin cover keeps only the densest parts.
const ART = {};
let artLoading;
const LAYER_ART = { low: ['cu1', 'cu2'], mid: ['ac1', 'band1', 'band2'], high: ['ci1'] };
export function loadCloudArt() {
  if (artLoading) return artLoading;
  const one = k => new Promise(res => { const im = new Image(); im.onload = () => { ART[k] = im; res(); }; im.onerror = () => res(); im.src = BASE + `map-${k}.webp?v=1`; });
  artLoading = Promise.all(Object.values(LAYER_ART).flat().map(one));
  return artLoading;
}
const hash = (a, b, c = 0) => { const s = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453; return s - Math.floor(s); };
function stock(k, w, h, o) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d'), names = LAYER_ART[k].filter(n => ART[n]); if (!names.length) return null;
  const size = (k === 'high' ? 620 : k === 'mid' ? 520 : 420) * (o.zoom || 1) * (o.dpr || 1), step = size * 0.72;
  const ox = ((o.ox || 0) * (o.dpr || 1)) % step, oy = ((o.oy || 0) * (o.dpr || 1)) % step;
  const i0 = Math.floor(((o.ox || 0) * (o.dpr || 1)) / step), j0 = Math.floor(((o.oy || 0) * (o.dpr || 1)) / step);
  for (let j = -1; j * step < h + step; j++) for (let i = -1; i * step < w + step; i++) {
    const gi = i + i0, gj = j + j0, r = hash(gi, gj, k.length);
    const im = ART[names[Math.floor(r * names.length)]];
    x.save();
    x.translate(i * step - ox + (hash(gj, gi, 3) - 0.5) * step * 0.5, j * step - oy + (hash(gi, gj, 5) - 0.5) * step * 0.5);
    x.rotate(k === 'high' ? (hash(gi, gj, 9) - 0.5) * 0.5 : hash(gi, gj, 9) * Math.PI * 2);
    const s = size * (0.85 + 0.4 * hash(gi, gj, 11));
    x.globalAlpha = 0.9; x.drawImage(im, -s / 2, -s / 2, s, s);
    x.restore();
  }
  return x.getImageData(0, 0, w, h).data;
}
export function paintCloudsArt(canvas, grid, o = {}) {
  const dpr = o.dpr || Math.min(2, window.devicePixelRatio || 1);
  const W = canvas.clientWidth, H = canvas.clientHeight, w = Math.round(W * dpr), h = Math.round(H * dpr);
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d'), img = ctx.createImageData(w, h), out = img.data;
  const { gw, gh } = grid;
  const cover = (arr, px, py) => {
    const gx = Math.max(0, Math.min(gw - 1.001, px / w * (gw - 1))), gy = Math.max(0, Math.min(gh - 1.001, py / h * (gh - 1)));
    const x0 = gx | 0, y0 = gy | 0, fx = gx - x0, fy = gy - y0, i = y0 * gw + x0;
    return (arr[i] * (1 - fx) + arr[i + 1] * fx) * (1 - fy) + (arr[i + gw] * (1 - fx) + arr[i + gw + 1] * fx) * fy;
  };
  const S = {}; for (const k of ['low', 'mid', 'high']) S[k] = stock(k, w, h, { ...o, dpr });
  const shX = Math.round(8 * dpr), shY = Math.round(11 * dpr);
  const dens = (k, px, py) => {
    if (px < 0 || py < 0 || px >= w || py >= h || !S[k]) return [0, 0];
    const c = cover(grid[k], px, py); if (c < 0.03) return [0, 0];
    const j = (py * w + px) * 4, a = Math.min(1, S[k][j + 3] / 255 * (k === 'high' ? 2.2 : 1));
    // keep the thickest parts of the artwork where cover is thin, all of it where cover is full
    const t = (a - (1 - c * 0.85)) / 0.22, d = t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);
    return [d * Math.min(1, a * 1.4), j];
  };
  for (let py = 0; py < h; py++) for (let px = 0; px < w; px++) {
    let A = Math.max(dens('low', px - shX, py - shY)[0] * 0.32, dens('mid', px - shX * 1.5, py - shY * 1.5)[0] * 0.18), R = 6, G = 8, B = 22;
    for (const k of ['low', 'mid', 'high']) {
      const [d, j] = dens(k, px, py); if (!d) continue;
      const a = d * (k === 'high' ? 0.85 : 1), s = S[k];
      const na = a + A * (1 - a);
      R = (s[j] * a + R * A * (1 - a)) / na; G = (s[j + 1] * a + G * A * (1 - a)) / na; B = (s[j + 2] * a + B * A * (1 - a)) / na; A = na;
    }
    const i = (py * w + px) * 4; out[i] = R; out[i + 1] = G; out[i + 2] = B; out[i + 3] = A * 255;
  }
  ctx.putImageData(img, 0, 0);
}
