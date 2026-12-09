// Tidelight v8: realistic skies drawn from rendered cloud, hill and earth artwork.
// drawSideView: the side view of the light path (earth curve, you on your hill, lit cloud).
const BASE = (typeof window !== 'undefined' && window.TL_ART) || './img/v8/';
const SHEETS = {
  low: { w: 360, h: 200, n: 6 }, mid: { w: 420, h: 130, n: 6 }, high: { w: 560, h: 110, n: 6 },
};
const art = {};
let loading;
export function loadSkyArt() {
  if (loading) return loading;
  const load = (k, f) => new Promise(res => { const i = new Image(); i.onload = () => { art[k] = i; res(); }; i.onerror = () => res(); i.src = BASE + f; });
  loading = Promise.all([
    load('low', 'cloud-low.webp?v=1'), load('mid', 'cloud-mid.webp?v=1'), load('high', 'cloud-high.webp?v=1'),
    load('earthDusk', 'earth-dusk.jpg?v=1'), load('person', 'photographer.webp?v=1'),
  ]);
  return loading;
}

// A tiny repeatable random, so clouds stay put as you scrub the time.
const rnd = (a, b = 0, c = 0) => { const s = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453; return s - Math.floor(s); };
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
const css = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

// Tinted copies of a cloud sheet, cached by colour.
const tintCache = new Map();
function tinted(kind, col) {
  const img = art[kind]; if (!img) return null;
  const q = col.map(v => Math.round(v / 12) * 12);
  const key = kind + q.join(',');
  let c = tintCache.get(key);
  if (c) return c;
  c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
  const x = c.getContext('2d');
  x.drawImage(img, 0, 0);
  x.globalCompositeOperation = 'multiply'; x.fillStyle = css(q); x.fillRect(0, 0, c.width, c.height);
  x.globalCompositeOperation = 'destination-in'; x.drawImage(img, 0, 0);
  if (tintCache.size > 120) tintCache.clear();
  tintCache.set(key, c);
  return c;
}
export function puff(ctx, kind, i, col, x, y, w, alpha = 1, flip = false) {
  const s = SHEETS[kind], t = tinted(kind, col); if (!t) return;
  const h = w * s.h / s.w;
  ctx.save(); ctx.globalAlpha = alpha;
  if (flip) { ctx.translate(x, 0); ctx.scale(-1, 1); x = 0; }
  ctx.drawImage(t, (i % s.n) * s.w, 0, s.w, s.h, x - w / 2, y - h / 2, w, h);
  const warm = (col[0] - col[2]) / 255;                 // sunlit cloud glows a little
  if (warm > 0.25) { ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = alpha * Math.min(0.45, warm * 0.6); ctx.drawImage(t, (i % s.n) * s.w, 0, s.w, s.h, x - w / 2, y - h / 2, w, h); }
  ctx.restore();
}

// The colour sunlight gives a cloud when the sun is at alt degrees for that cloud.
const DAY = [246, 246, 250], GOLD = [255, 178, 92], ROSE = [246, 112, 104], DUSK = [72, 66, 96], SHADE = [92, 100, 126];
export function lightColour(altDeg, lit = 1) {
  const warm = altDeg > 8 ? DAY : altDeg > 2 ? mix(GOLD, DAY, (altDeg - 2) / 6) : altDeg > -1.5 ? mix(ROSE, GOLD, (altDeg + 1.5) / 3.5) : ROSE;
  return mix(altDeg < -6 ? DUSK : SHADE, warm, clamp(lit));
}

function skyGradient(ctx, W, H, horizon, alt) {
  const g = ctx.createLinearGradient(0, 0, 0, horizon);
  const night = clamp((-alt - 4) / 8), day = clamp((alt - 4) / 10);
  const top = mix(mix([16, 22, 44], [44, 92, 160], day), [6, 9, 18], night);
  const mid = mix(mix([70, 60, 96], [110, 156, 210], day), [12, 18, 34], night);
  const low = mix(mix([248, 150, 86], [196, 214, 232], day), [26, 36, 64], night);
  const st = [[0, top], [0.35, mix(top, mid, 0.55)], [0.58, mid], [0.74, mix(mid, low, 0.35)], [0.87, mix(mid, low, 0.72)], [1, low]];
  for (const [p, c] of st) g.addColorStop(p, css(c));
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, horizon + 2);
  ctx.fillStyle = css(low); ctx.fillRect(0, horizon, W, H - horizon);
  return { night, day };
}
function sunGlow(ctx, x, y, W, strength) {
  if (strength <= 0) return;
  const g = ctx.createRadialGradient(x, y, 1, x, y, W * 0.7);
  g.addColorStop(0, `rgba(255,224,170,${0.95 * strength})`);
  g.addColorStop(0.08, `rgba(255,186,110,${0.6 * strength})`);
  g.addColorStop(0.35, `rgba(240,120,80,${0.22 * strength})`);
  g.addColorStop(1, 'rgba(240,120,80,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, ctx.canvas.height);
}
function sunDisc(ctx, x, y, r) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r * 3);
  g.addColorStop(0, 'rgba(255,252,240,1)'); g.addColorStop(0.3, 'rgba(255,236,200,1)'); g.addColorStop(0.36, 'rgba(255,200,130,.55)'); g.addColorStop(1, 'rgba(255,170,90,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r * 3, 0, Math.PI * 2); ctx.fill();
}
function stars(ctx, W, H, a) {
  if (a <= 0) return;
  ctx.save(); ctx.fillStyle = '#fff';
  for (let i = 0; i < 140; i++) { ctx.globalAlpha = a * (0.25 + 0.75 * rnd(i, 3)); const r = rnd(i, 9) > 0.93 ? 1.2 : 0.6; ctx.fillRect(rnd(i, 1) * W, rnd(i, 2) * H, r, r); }
  ctx.restore();
}
function setup(canvas) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const W = canvas.clientWidth || 340, H = canvas.clientHeight || 220;
  canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
  const ctx = canvas.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, W, H };
}

// Side view. m as for lightscene.js: { alt (radians at you), toward:[{low,mid,high}], away:[...], over, target, stopKm, labels }
const R = 6371;
const LAYERS = { low: { lo: 0.3, hi: 3, mid: 1.6 }, mid: { lo: 3, hi: 8, mid: 5.2 }, high: { lo: 8, hi: 12, mid: 9.8 } };
const LOSS = { low: 0.45, mid: 0.45, high: 0.18 };
const LEFT_KM = 330, RIGHT_KM = 230, STEP = 25;
export function drawSideView(canvas, m) {
  const { ctx, W, H } = setup(canvas);
  const sx = W / (LEFT_KM + RIGHT_KM), cx = LEFT_KM * sx, base = H * 0.72, sy = (base - 22) / 13.2;
  const X = x => cx - x * sx;
  let groundY = x => base + (x * x) / (2 * R) * sy;
  const Y = (x, h) => groundY(x) - h * sy;
  const tanA = Math.tan(m.alt), altDeg = m.alt * 180 / Math.PI;
  const coverAt = (x, k) => {
    const list = x > STEP / 2 ? m.toward : x < -STEP / 2 ? m.away : null;
    if (!list) return m.over?.[k] ?? 0;
    const s = list[Math.min(list.length - 1, Math.max(0, Math.round(Math.abs(x) / STEP) - 1))];
    return s?.[k] ?? 0;
  };
  const litAt = (x, h) => {
    const a = Math.tan(m.alt + x / R); let T = 1;
    for (let d = STEP; d <= 650; d += STEP) {
      const hd = h + d * a + (d * d) / (2 * R);
      if (hd <= 0) return 0;
      if (hd > 12) break;
      const k = hd < LAYERS.low.hi ? 'low' : hd < LAYERS.mid.hi ? 'mid' : 'high';
      T *= 1 - coverAt(x + d, k) * LOSS[k];
      if (T < 0.05) return 0;
    }
    return T;
  };

  // Sky and sun: a photograph of the earth's edge at dusk when we have it, its highest point under you.
  const photo = art.earthDusk;
  let earthPhoto = null, limbAt = null;
  if (photo) {
    const E = photo, PX = 740 / 1400 * E.width, PY = 290 / 466 * E.height, K = 1.42e-4 * 1400 / E.width;
    const s = Math.max(W * 1.15 / E.width, (H - base + 4) / (E.height - PY));
    const ex = cx - PX * s, ey = base - PY * s;
    earthPhoto = () => ctx.drawImage(E, ex, ey, E.width * s, E.height * s);
    limbAt = px => base + (K / s) * (px - cx) * (px - cx);
    groundY = x => limbAt(X(x));
    ctx.fillStyle = '#070B16'; ctx.fillRect(0, 0, W, H);
    earthPhoto();
    const fade = ctx.createLinearGradient(0, ey, 0, ey + PY * s * 0.5);
    fade.addColorStop(0, '#070B16'); fade.addColorStop(1, 'rgba(7,11,22,0)');
    ctx.fillStyle = fade; ctx.fillRect(0, ey - 1, W, PY * s * 0.5 + 1);
    if (altDeg > 2) { ctx.fillStyle = `rgba(150,170,200,${Math.min(0.25, (altDeg - 2) / 20)})`; ctx.fillRect(0, 0, W, base); }
  }
  const { night } = photo ? { night: Math.max(0, Math.min(1, (-altDeg - 4) / 8)) } : skyGradient(ctx, W, H, base, altDeg);
  if (!photo) stars(ctx, W, base * 0.8, night);
  const theta = Math.atan2(sy * tanA, sx);
  const sunX = 18; let sunY = base - (cx - sunX) * Math.tan(theta);
  const limbY = Y((cx - sunX) / sx, 0); sunY = Math.max(16, sunY);
  const hidden = sunY > limbY;
  if (!photo) sunGlow(ctx, sunX, hidden ? limbY - 3 : sunY, W * 1.1, clamp(1 - Math.abs(altDeg - 0.5) / 10) * (1 - night * 0.8));

  // Height guides.
  ctx.save(); ctx.setLineDash([2, 5]); ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(236,232,225,.14)';
  for (const h of [3, 8, 12]) { ctx.beginPath(); for (let px = 0; px <= W; px += 6) { const y = Y((cx - px) / sx, h); px ? ctx.lineTo(px, y) : ctx.moveTo(px, y); } ctx.stroke(); }
  ctx.restore();

  // Clouds from the forecast, each coloured by the sunlight reaching it.
  const pts = [];
  m.toward.forEach((s, i) => pts.push({ x: (i + 1) * STEP, s }));
  m.away.forEach((s, i) => pts.push({ x: -(i + 1) * STEP, s }));
  pts.push({ x: 0, s: m.over || {} });
  for (const k of ['high', 'mid', 'low']) {
    const L = LAYERS[k];
    for (const { x, s } of pts) {
      const c = s?.[k];
      if (!c || c < 0.06 || x > LEFT_KM + STEP || x < -RIGHT_KM - STEP) continue;
      const lit = litAt(x, L.mid), altC = altDeg + (x / R) * 180 / Math.PI;
      const col = lightColour(altC, lit);
      const n = k === 'high' ? 1 + Math.round(c * 3) : 1 + Math.round(c * 4);
      // a soft wash of the layer's colour joins the puffs into a deck
      const hx = X(x), hy = Y(x, L.mid), hr = STEP * sx * 1.3;
      const wash = ctx.createRadialGradient(hx, hy, 1, hx, hy, hr);
      wash.addColorStop(0, css(col, c * (k === 'high' ? 0.22 : 0.3))); wash.addColorStop(1, css(col, 0));
      ctx.save(); ctx.translate(hx, hy); ctx.scale(1, (L.hi - L.lo) * sy / (hr * 2.2)); ctx.translate(-hx, -hy);
      ctx.fillStyle = wash; ctx.beginPath(); ctx.arc(hx, hy, hr, 0, Math.PI * 2); ctx.fill(); ctx.restore();
      for (let i = 0; i < n; i++) {
        const dx = (rnd(x, i, k.length) - 0.5) * STEP * 1.3;
        const h = L.lo + (L.hi - L.lo) * (0.3 + 0.4 * rnd(i, x, 3));
        const w = (k === 'high' ? 92 : k === 'mid' ? 66 : 50) * (0.7 + 0.6 * rnd(x, i, 5)) * (W / 360);
        puff(ctx, k, Math.floor(rnd(i, x, 13) * 6), col, X(x + dx), Y(x + dx, h), w, clamp((0.3 + c * 0.7) * (0.6 + 0.4 * lit)), rnd(x, i) > 0.5);
      }
    }
  }
  if (!hidden && !photo) {
    sunDisc(ctx, sunX, sunY, 9);
    const st = ctx.createLinearGradient(sunX - W * 0.3, 0, sunX + W * 0.5, 0);
    st.addColorStop(0, 'rgba(255,220,170,0)'); st.addColorStop(0.38, 'rgba(255,226,180,.55)'); st.addColorStop(1, 'rgba(255,220,170,0)');
    ctx.fillStyle = st; ctx.fillRect(sunX - W * 0.3, sunY - 1, W * 0.8, 2);
  }

  if (photo) {
    // the earth again, over any cloud that would sit behind its edge
    ctx.save(); ctx.beginPath(); ctx.moveTo(0, H);
    for (let px = 0; px <= W; px += 4) ctx.lineTo(px, limbAt(px) + 3);
    ctx.lineTo(W, H); ctx.closePath(); ctx.clip(); earthPhoto(); ctx.restore();
    if (altDeg < 0) { ctx.fillStyle = `rgba(6,9,18,${Math.min(0.7, -altDeg / 9)})`; ctx.fillRect(0, 0, W, H); }
  }
  // The sunlight's path to the cloud above you.
  const endX = m.stopKm != null ? m.stopKm : LEFT_KM;
  const ray = x => Y(x, m.target + x * tanA + (x * x) / (2 * R));
  const P0 = { x: X(0), y: ray(0) };
  let path;                                   // points from the cloud above you towards the sun
  if (photo) {
    // with the photograph, aim at its sun on the left edge of the earth, bowing up like the light does
    const sunP = { x: W * 0.05, y: limbAt(W * 0.05) - 4 }, ctl = { x: (P0.x + sunP.x) / 2, y: Math.min(P0.y, sunP.y) - H * 0.06 };
    const tEnd = m.stopKm != null ? Math.min(1, m.stopKm / LEFT_KM) : 1;
    path = []; for (let t = 0; t <= tEnd + 1e-6; t += 0.02) path.push({ x: (1 - t) * (1 - t) * P0.x + 2 * (1 - t) * t * ctl.x + t * t * sunP.x, y: (1 - t) * (1 - t) * P0.y + 2 * (1 - t) * t * ctl.y + t * t * sunP.y });
  } else {
    path = []; for (let x = 0; x <= endX; x += 5) path.push({ x: X(x), y: ray(x) });
  }
  const stroke = (w, col, dash, blur) => { ctx.save(); ctx.strokeStyle = col; ctx.lineWidth = w; if (dash) ctx.setLineDash(dash); if (blur) ctx.filter = `blur(${blur}px)`; ctx.beginPath(); path.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)); ctx.stroke(); ctx.restore(); };
  stroke(6, 'rgba(255,196,120,.35)', null, 3);
  stroke(2.2, '#FFD39A', [7, 6]);
  const last = path[path.length - 1];
  if (m.stopKm != null) { ctx.fillStyle = '#E07A6E'; ctx.beginPath(); ctx.arc(last.x, last.y, 4.5, 0, Math.PI * 2); ctx.fill(); }
  ctx.fillStyle = '#FFF2DC'; ctx.shadowColor = 'rgba(255,200,120,.9)'; ctx.shadowBlur = 8;
  ctx.beginPath(); ctx.arc(P0.x, P0.y, 3.6, 0, Math.PI * 2); ctx.fill(); ctx.shadowBlur = 0;
  const mid = path[Math.floor(path.length * 0.45)];
  m.rayLabel = { x: mid.x, y: mid.y };

  // You, on your hill.
  const gx = X(0), gy = Y(0, 0);
  if (art.person) {
    // the photographer cut-out: boots at 78% of its height, the figure at 55% across
    const P = art.person, ph = H * 0.42, pw = ph * P.width / P.height, feet = H + 4 - ph * 0.22;
    ctx.save(); ctx.filter = 'brightness(0.82) contrast(1.05)';
    ctx.drawImage(P, gx - pw * 0.6, feet - ph * 0.78, pw, ph);
    ctx.restore();
    m.feet = feet;
  }
  m.you = { x: gx, y: (m.feet || gy) + 14 };
  m.sunAt = { x: sunX, y: hidden ? null : sunY };
  m.layerY = { high: Y(-RIGHT_KM + 40, 10), mid: Y(-RIGHT_KM + 40, 5.5), low: Y(-RIGHT_KM + 40, 1.6) };
}

