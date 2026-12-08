// Tidelight: the light scene (7.10). A side view drawn to scale (heights stretched about 17 times):
// the curve of the earth, you on your hill, the low, mid and high cloud forecast along the line
// towards the sun and away from it, and the sunlight. Sunlight travels in straight lines, so in this
// view the ray to the cloud above you is a straight line that either clears the earth's curve and the
// cloud in between, or doesn't. Each cloud is coloured by whether the sun can reach it at that minute.
const R = 6371;
const LAYERS = { low: { lo: 0.3, hi: 3, mid: 1.6 }, mid: { lo: 3, hi: 8, mid: 5.2 }, high: { lo: 8, hi: 12, mid: 9.5 } };
const LOSS = { low: 0.45, mid: 0.45, high: 0.18 };
const LEFT_KM = 330, RIGHT_KM = 230, STEP = 25;
const deg = r => r * 180 / Math.PI;

// A tiny repeatable random, so the clouds don't jump about as you scrub the time.
const rnd = (a, b, c) => { const s = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453; return s - Math.floor(s); };

function mix(a, b, t) { return a.map((v, i) => Math.round(v + (b[i] - v) * t)); }
const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

// m: { alt (radians, at you), toward: [{km, low, mid, high}], away: [...], over: {low, mid, high},
//      target (km), stopKm (or null), litFrom, labelYou }
export function drawLightScene(canvas, m) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const W = canvas.clientWidth || 340, H = canvas.clientHeight || 250;
  canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const sx = W / (LEFT_KM + RIGHT_KM), cx = LEFT_KM * sx, base = H * 0.74, sy = (base - 24) / 13.5;
  const X = x => cx - x * sx;                                  // x: km towards the sun (positive = left)
  const Y = (x, h) => base - (h - (x * x) / (2 * R)) * sy;      // h: km above the ground at x
  const tanA = Math.tan(m.alt), altDeg = deg(m.alt);

  // Cloud cover (0–1) for a layer at a signed distance: from the samples towards or away from the sun.
  const coverAt = (x, k) => {
    const list = x > STEP / 2 ? m.toward : x < -STEP / 2 ? m.away : null;
    if (!list) return m.over?.[k] ?? 0;
    const s = list[Math.min(list.length - 1, Math.max(0, Math.round(Math.abs(x) / STEP) - 1))];
    return s?.[k] ?? 0;
  };
  // How much sunlight reaches a cloud at (x, h): follow its own ray towards the sun.
  const litAt = (x, h) => {
    const a = Math.tan(m.alt + x / R);
    let T = 1;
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

  // Sky, with a warm glow towards the sun when it's near the horizon.
  const sky = ctx.createLinearGradient(0, 0, 0, base);
  sky.addColorStop(0, '#0A0F1C'); sky.addColorStop(0.7, '#1E2A40'); sky.addColorStop(1, '#33415A');
  ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
  const glow = Math.max(0, 1 - Math.abs(altDeg - 0.5) / 9);
  const theta = Math.atan2(sy * tanA, sx);                       // the sun's direction on screen
  let sunX = 16, sunY = base - (cx - sunX) * Math.tan(theta);
  const limbY = Y((cx - sunX) / sx, 0);
  sunY = Math.max(14, sunY);
  const hidden = sunY > limbY;
  const gy = hidden ? limbY - 4 : sunY;
  if (glow > 0) {
    const g = ctx.createRadialGradient(sunX, gy, 2, sunX, gy, W * 0.75);
    g.addColorStop(0, `rgba(255,176,96,${0.75 * glow})`); g.addColorStop(0.35, `rgba(240,120,70,${0.32 * glow})`); g.addColorStop(1, 'rgba(240,120,70,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  }

  // Height guides at the layer edges, following the curve.
  ctx.save();
  ctx.setLineDash([3, 5]); ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(236,232,225,.16)';
  ctx.fillStyle = 'rgba(236,232,225,.55)'; ctx.font = '500 9.5px "DM Mono", monospace'; ctx.textAlign = 'right';
  for (const h of [3, 8, 12]) {
    ctx.beginPath();
    for (let px = 0; px <= W; px += 6) { const x = (cx - px) / sx; px ? ctx.lineTo(px, Y(x, h)) : ctx.moveTo(px, Y(x, h)); }
    ctx.stroke();
    ctx.fillText(`${h} km`, W - 4, Y(-(W - cx) / sx, h) - 3);
  }
  ctx.restore();

  // Clouds, layer by layer, coloured by the light reaching them.
  const DARK = [70, 82, 96], DAY = [232, 236, 242], GOLD = [255, 196, 122], ROSE = [255, 140, 110];
  const clouds = [];
  const each = (list, sign) => list.forEach((s, i) => clouds.push({ x: sign * (i + 1) * STEP, s }));
  each(m.toward, 1); each(m.away, -1); clouds.push({ x: 0, s: m.over || {} });
  for (const k of ['low', 'mid', 'high']) {
    const L = LAYERS[k];
    for (const { x, s } of clouds) {
      const c = s?.[k];
      if (!c || c < 0.08 || x > LEFT_KM + STEP || x < -RIGHT_KM - STEP) continue;
      const lit = litAt(x, L.mid);
      const altC = deg(m.alt + x / R);
      const warm = altC > 7 ? DAY : altC > 2 ? mix(GOLD, DAY, (altC - 2) / 5) : altC > -1 ? GOLD : ROSE;
      const col = mix(DARK, warm, lit);
      const n = Math.round(c * (k === 'high' ? 4 : 6)) + 1;
      for (let i = 0; i < n; i++) {
        const dx = (rnd(x, i, k.length) - 0.5) * STEP * 1.2, h = L.lo + (L.hi - L.lo) * (0.25 + 0.5 * rnd(i, x, 3));
        const px = X(x + dx), py = Y(x + dx, h);
        const a = 0.25 + 0.55 * c;
        if (k === 'high') {
          ctx.fillStyle = rgba(col, a * 0.8);
          ctx.beginPath(); ctx.ellipse(px, py, 11 + 6 * rnd(i, x, 9), 2.2, -0.08, 0, Math.PI * 2); ctx.fill();
        } else {
          const r = (k === 'low' ? 6 : 5) + 4 * rnd(x, i, 5);
          const g = ctx.createRadialGradient(px - r * 0.3, py - r * 0.4, r * 0.2, px, py, r);
          g.addColorStop(0, rgba(mix(col, [255, 255, 255], 0.25), a)); g.addColorStop(1, rgba(col, a * 0.35));
          ctx.fillStyle = g; ctx.beginPath(); ctx.arc(px, py, r, 0, Math.PI * 2); ctx.fill();
        }
      }
    }
  }

  // The sun, if it's above the earth's edge here.
  if (!hidden) {
    const g = ctx.createRadialGradient(sunX, sunY, 1, sunX, sunY, 22);
    g.addColorStop(0, 'rgba(255,248,230,1)'); g.addColorStop(0.3, 'rgba(255,210,140,.9)'); g.addColorStop(1, 'rgba(255,160,80,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(sunX, sunY, 22, 0, Math.PI * 2); ctx.fill();
  }

  // The earth, with a thin glow along its edge.
  ctx.beginPath();
  for (let px = 0; px <= W; px += 4) { const y = Y((cx - px) / sx, 0); px ? ctx.lineTo(px, y) : ctx.moveTo(px, y); }
  ctx.lineTo(W, H); ctx.lineTo(0, H); ctx.closePath();
  const land = ctx.createLinearGradient(0, base - 20, 0, H);
  land.addColorStop(0, '#1C2226'); land.addColorStop(1, '#0B0E10');
  ctx.fillStyle = land; ctx.fill();
  ctx.save();
  ctx.beginPath();
  for (let px = 0; px <= W; px += 4) { const y = Y((cx - px) / sx, 0); px ? ctx.lineTo(px, y) : ctx.moveTo(px, y); }
  ctx.strokeStyle = 'rgba(120,170,255,.45)'; ctx.lineWidth = 2; ctx.shadowColor = 'rgba(120,170,255,.8)'; ctx.shadowBlur = 8; ctx.stroke();
  ctx.restore();

  // The sunlight's path to the cloud above you: a straight line, until the earth or cloud stops it.
  const endX = m.stopKm != null ? m.stopKm : LEFT_KM;
  const ray = x => Y(x, m.target + x * tanA + (x * x) / (2 * R));
  ctx.save();
  ctx.strokeStyle = '#F3C38E'; ctx.lineWidth = 2.4; ctx.setLineDash([6, 5]); ctx.shadowColor = 'rgba(255,180,90,.8)'; ctx.shadowBlur = 6;
  ctx.beginPath(); ctx.moveTo(X(0), ray(0));
  for (let x = 5; x <= endX; x += 5) ctx.lineTo(X(x), ray(x));
  ctx.stroke();
  ctx.restore();
  if (m.stopKm != null) { ctx.fillStyle = '#E07A6E'; ctx.beginPath(); ctx.arc(X(m.stopKm), ray(m.stopKm), 5, 0, Math.PI * 2); ctx.fill(); }
  ctx.fillStyle = '#EDE3FF'; ctx.beginPath(); ctx.arc(X(0), ray(0), 3.5, 0, Math.PI * 2); ctx.fill();

  // You, on your hill.
  const gx = X(0), gyy = Y(0, 0);
  ctx.fillStyle = '#0B0D0E';
  ctx.beginPath(); ctx.moveTo(gx - 46, gyy + 2); ctx.quadraticCurveTo(gx - 14, gyy - 16, gx, gyy - 15); ctx.quadraticCurveTo(gx + 16, gyy - 16, gx + 50, gyy + 2); ctx.closePath(); ctx.fill();
  const fy = gyy - 15;
  ctx.fillRect(gx - 3, fy - 15, 6, 11);                                   // body
  ctx.beginPath(); ctx.arc(gx, fy - 19, 3.2, 0, Math.PI * 2); ctx.fill();   // head
  ctx.fillRect(gx - 3, fy - 5, 2.2, 5); ctx.fillRect(gx + 0.8, fy - 5, 2.2, 5); // legs
  ctx.strokeStyle = '#0B0D0E'; ctx.lineWidth = 1.4;
  ctx.beginPath(); ctx.moveTo(gx - 9, fy - 11); ctx.lineTo(gx - 13, fy); ctx.moveTo(gx - 9, fy - 11); ctx.lineTo(gx - 6, fy); ctx.stroke(); // tripod
  ctx.fillRect(gx - 12, fy - 14, 6, 4);                                   // camera

  // Labels.
  const pill = (text, x, y, warm) => {
    ctx.font = '600 11px Manrope, sans-serif';
    const w = ctx.measureText(text).width + 16;
    ctx.fillStyle = warm ? 'rgba(40,26,12,.85)' : 'rgba(15,17,17,.8)';
    ctx.strokeStyle = warm ? 'rgba(243,195,142,.9)' : 'rgba(236,232,225,.35)'; ctx.lineWidth = 1;
    ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(x - w / 2, y - 10, w, 20, 10); else ctx.rect(x - w / 2, y - 10, w, 20); ctx.fill(); ctx.stroke();
    ctx.fillStyle = warm ? '#F3C38E' : '#ECE8E1'; ctx.textAlign = 'center'; ctx.fillText(text, x, y + 4);
  };
  pill('You', gx, gyy + 16, false);
  const midX = Math.min(endX, 160) * 0.55;
  pill('Sunlight path', X(midX), Math.max(16, ray(midX) - 16), true);
}
