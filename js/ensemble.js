// Tidelight 8.21: chances, not just one number. A weather model run many times with small changes (an
// "ensemble") shows how sure the forecast is. Each run's cloud is scored with the same colour rules, giving
// a chance of good colour and a likely range, instead of one score that hides the doubt.
// Open-Meteo's ensemble API: ECMWF's 51 runs first; ICON's 40 or GFS's 31 if ECMWF has no layered cloud.
import { colourCore, spotFloor } from './scoring.js?v=8.24';
import { S } from './core.js?v=8.24';

const URL_ = 'https://ensemble-api.open-meteo.com/v1/ensemble';
const MODELS = [['ecmwf_ifs025', 'ECMWF'], ['icon_seamless', 'ICON'], ['gfs025', 'GFS']];
const VARS = ['cloud_cover', 'cloud_cover_low', 'cloud_cover_mid', 'cloud_cover_high', 'precipitation'];
const KEEP_MS = 3 * 3600e3;
const cache = new Map();   // "lat,lon" -> { at, data } or { at, pending }
export const GOOD = 60;    // a score of 60 or more counts as "good colour"

async function getJSON(url, ms = 15000) {
  const ac = new AbortController(), timer = setTimeout(() => ac.abort(), ms);
  try { const r = await fetch(url, { signal: ac.signal }); if (!r.ok) throw new Error(`HTTP ${r.status}`); return await r.json(); }
  finally { clearTimeout(timer); }
}
// Every run of one variable: the control (no suffix) and member01..memberNN.
function runsOf(H, v) {
  const keys = Object.keys(H).filter(k => k === v || new RegExp(`^${v}_member\\d+$`).test(k));
  return keys.map(k => H[k]).filter(a => Array.isArray(a) && a.some(x => x != null));
}
export function parseEnsemble(j) {
  const H = j?.hourly; if (!H?.time) return null;
  const total = runsOf(H, 'cloud_cover'), low = runsOf(H, 'cloud_cover_low'), mid = runsOf(H, 'cloud_cover_mid'), high = runsOf(H, 'cloud_cover_high'), rain = runsOf(H, 'precipitation');
  const layered = low.length >= 5 && low.length === mid.length && mid.length === high.length;
  if (!layered && total.length < 5) return null;
  const n = layered ? low.length : total.length;
  const members = Array.from({ length: n }, (_, i) => ({ low: layered ? low[i] : null, mid: layered ? mid[i] : null, high: layered ? high[i] : null, total: total[i] || null, rain: rain[i] || rain[0] || null }));
  return { time: H.time.map(t => (typeof t === 'number' ? t : Date.parse(`${t}Z`) / 1000)), members, layered };
}
export async function fetchEnsemble(lat, lon) {
  const k = `${lat.toFixed(2)},${lon.toFixed(2)}`, c = cache.get(k);
  if (c && Date.now() - c.at < KEEP_MS) return c.pending || c.data;
  const pending = (async () => {
    for (const [model, label] of MODELS) {
      try {
        const q = new URLSearchParams({ latitude: lat.toFixed(3), longitude: lon.toFixed(3), hourly: VARS.join(','), models: model, forecast_days: '8', timeformat: 'unixtime' });
        const d = parseEnsemble(await getJSON(`${URL_}?${q}`));
        if (d && (d.layered || model === MODELS[MODELS.length - 1][0])) return { ...d, model, label };
        if (d && !d.layered) { cache.set(`${k}|total`, { at: Date.now(), data: { ...d, model, label } }); continue; }   // keep looking for one with layers
      } catch { /* try the next model */ }
    }
    return cache.get(`${k}|total`)?.data || null;
  })();
  cache.set(k, { at: Date.now(), pending });
  const data = await pending.catch(() => null);
  cache.set(k, { at: Date.now(), data });
  return data;
}

// The chance of good colour for one sunrise or sunset, and the likely range (the middle 80% of runs).
export function colourChance(e, ens) {
  if (!ens || !e?.hour) return null;
  let i = -1, best = Infinity;
  ens.time.forEach((t, k) => { const d = Math.abs(t - e.t); if (d < best) { best = d; i = k; } });
  if (i < 0 || best > 5400) return null;
  const st = S(), tune = spotFloor(e.spot, st.keepers, st.settings), h = e.hour, sky = e.sky || {};
  const o = { floor: tune.floor, lowK: tune.lowK, windK: tune.windK, near: sky.near ?? null, far: sky.far ?? null, clearing: sky.clearing };
  const air = { wind: h.wind, vis: h.vis, rh: h.rh, aod: sky.aod ?? null, deep: sky.deep ?? null };
  const det = colourCore({ ...air, low: h.low, mid: h.mid, high: h.high, precip: h.precip, pp: h.pp }, o).score;
  // runs scored with the same rules, then lined up with the app's own score (which adds tuning and the
  // model blend), so the two always agree on the middle
  const shift = (e.colour ?? det) - det;
  const scores = ens.members.map(m => {
    let low = m.low?.[i], mid = m.mid?.[i], high = m.high?.[i];
    if (low == null || mid == null || high == null) {   // total cloud only: share it out like the main forecast
      const tot = m.total?.[i]; if (tot == null) return null;
      const dTot = Math.max(1, 100 - (1 - (h.low ?? 0) / 100) * (1 - (h.mid ?? 0) / 100) * (1 - (h.high ?? 0) / 100) * 100), k = Math.min(2.5, tot / dTot);
      low = Math.min(100, (h.low ?? 0) * k); mid = Math.min(100, (h.mid ?? 0) * k); high = Math.min(100, (h.high ?? 0) * k);
    }
    const s = colourCore({ ...air, low, mid, high, precip: m.rain?.[i] ?? 0, pp: null }, o).score + shift;
    return Math.max(0, Math.min(100, s));
  }).filter(s => s != null).sort((a, b) => a - b);
  if (scores.length < 5) return null;
  const q = p => scores[Math.min(scores.length - 1, Math.max(0, Math.round(p * (scores.length - 1))))];
  return { chance: Math.round(100 * scores.filter(s => s >= GOOD).length / scores.length), lo: Math.round(q(0.1)), hi: Math.round(q(0.9)), mid: Math.round(q(0.5)), n: scores.length, label: ens.label, layered: ens.layered };
}
export const chanceWords = c => c.chance >= 70 ? 'Good colour is likely' : c.chance >= 45 ? 'A fair chance of good colour' : c.chance >= 20 ? 'An outside chance of good colour' : 'Good colour is unlikely';

// The chance shown in the briefing: a bar from 0 to 100 with the likely range shaded and today's score marked.
export function chanceHtml(c, e) {
  const pct = v => `${Math.max(0, Math.min(100, v))}%`;
  return `<div class="ch-head"><b>${chanceWords(c)}</b><span class="ch-pct num">${c.chance}%</span></div>
    <div class="ch-bar" role="img" aria-label="Likely score between ${c.lo} and ${c.hi}, Tidelight's score ${e.colour ?? e.score}">
      <span class="ch-good" style="left:${pct(GOOD)}"></span><span class="ch-range" style="left:${pct(c.lo)};width:${pct(Math.max(2, c.hi - c.lo))}"></span><span class="ch-mark" style="left:${pct(e.colour ?? e.score)}"></span>
    </div>
    <p class="small muted">${c.chance}% of ${c.n} runs of the ${c.label} model score ${GOOD} or more. Most land between ${c.lo} and ${c.hi}.${c.layered ? '' : ' (This model only gives total cloud, so the layers are estimated.)'}</p>`;
}
