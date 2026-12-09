// Tidelight: the light scene in the cloud map card (7.10, redrawn for 8.0). A side view to scale (heights
// stretched): the curve of the earth at dusk, you on your rock, the forecast cloud along the line towards
// the sun and away from it, each cloud lit by whether the sun can reach it at that minute, and the
// sunlight's path to the cloud above you. The drawing is in sky3d.js; this adds the labels.
import { loadSkyArt, drawSideView } from './sky3d.js?v=8.6.4';

let ready = false;
const pending = new Set();
function pill(ctx, text, x, y, opts = {}) {
  ctx.font = `600 ${opts.size || 11}px Manrope, sans-serif`;
  const w = ctx.measureText(text).width + (opts.dot ? 26 : 18), h = 21;
  const left = opts.align === 'right' ? x - w : x - w / 2;
  ctx.fillStyle = opts.warm ? 'rgba(40,26,12,.82)' : 'rgba(10,14,24,.72)';
  ctx.strokeStyle = opts.warm ? 'rgba(255,211,154,.9)' : 'rgba(255,255,255,.28)'; ctx.lineWidth = 1;
  ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(left, y - h / 2, w, h, h / 2); else ctx.rect(left, y - h / 2, w, h); ctx.fill(); ctx.stroke();
  if (opts.dot) { ctx.fillStyle = opts.dot; ctx.shadowColor = opts.dot; ctx.shadowBlur = 6; ctx.beginPath(); ctx.arc(left + 11, y, 3.5, 0, Math.PI * 2); ctx.fill(); ctx.shadowBlur = 0; }
  ctx.fillStyle = opts.warm ? '#FFD39A' : '#F2EEE8'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.fillText(text, left + (opts.dot ? 19 : 9), y + 0.5);
}
export function drawLightScene(canvas, m) {
  if (!ready) {
    pending.add(canvas);
    loadSkyArt().then(() => { ready = true; for (const c of pending) if (c.isConnected) drawLightScene(c, c._scene || m); pending.clear(); });
  }
  canvas._scene = m;
  drawSideView(canvas, m);
  const ctx = canvas.getContext('2d'), W = canvas.clientWidth;
  const ly = m.layerY || {};
  const tags = [['High · 8–12 km', '#60A5FA', ly.high], ['Mid · 3–8 km', '#A78BFA', ly.mid], ['Low · 0–3 km', '#4FD1A5', ly.low]];
  let prev = -99;
  for (const [t, c, y] of tags) { if (y == null) continue; const yy = Math.max(prev + 24, y - 14); pill(ctx, t, W - 8, yy, { dot: c, align: 'right', size: 10.5 }); prev = yy; }
  if (m.rayLabel) pill(ctx, 'Sunlight path', Math.max(52, m.rayLabel.x), Math.max(14, m.rayLabel.y - 18), { warm: true });
  if (m.you) pill(ctx, m.labelYou || 'You', m.you.x, Math.min(canvas.clientHeight - 12, m.you.y));
}
