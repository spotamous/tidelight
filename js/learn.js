// Tidelight 8.22: learning from your own shoots, and how the forecast has moved.
// 1. Every logged shoot keeps the last forecast before it and the weather that actually happened. Over
//    many shoots that shows the forecast's habits at your spots (too much low cloud, too little high
//    cloud) and, from 8.22 on, which weather model has been closest. The briefing shows the score with
//    those habits corrected, next to the normal one, so you can see if it earns its keep.
// 2. Open-Meteo keeps earlier model runs. Scoring the same hour from the runs 1, 2 and 3 days ago shows
//    whether the forecast is warming to a session or backing off, and whether it keeps changing its mind.
import { colourCore, spotFloor } from './scoring.js?v=8.24';
import { S } from './core.js?v=8.24';
import { esc } from './util.js?v=8.24';

const LAYERS = ['low', 'mid', 'high'];
const MIN_SHOTS = 8;        // shoots needed before the habits are shown
const SHRINK = 10;          // pull small samples towards "no habit"
const MIN_PER_MODEL = 5;
export const MODEL_NAME = { ecmwf_ifs025: 'ECMWF', gfs_seamless: 'GFS', bom_access_global: 'ACCESS', icon_seamless: 'ICON' };
const clamp = (x, a = 0, b = 100) => Math.max(a, Math.min(b, x));

// Shoots with a forecast and the recorded weather: [{ fc, act, coastal }]
export function pairs(plans = S().plans) {
  const spots = new Map(S().spots.map(s => [s.id, s]));
  return plans.filter(p => p.actual && !p.actual.error && p.actual.fc && p.rating !== 'skipped').map(p => {
    const fc = p.last?.fc || p.fc;
    if (!fc || LAYERS.some(k => fc[k] == null || p.actual.fc[k] == null)) return null;
    return { fc, act: p.actual.fc, coastal: !!spots.get(p.spotId)?.coastal, type: p.type };
  }).filter(Boolean);
}

// The forecast's habits: how far off each cloud layer has been on average (recorded minus forecast),
// pulled towards zero while there are only a few shoots. Plus each model's average miss, once stored.
export function forecastHabits(plans) {
  const P = pairs(plans), n = P.length;
  const bias = {}, raw = {};
  for (const k of LAYERS) {
    const d = P.map(x => x.act[k] - x.fc[k]);
    raw[k] = n ? d.reduce((s, v) => s + v, 0) / n : 0;
    bias[k] = raw[k] * n / (n + SHRINK);
  }
  const models = {};
  for (const x of P) {
    for (const [m, c] of Object.entries(x.fc.models || {})) {
      const miss = LAYERS.reduce((s, k, i) => s + Math.abs(x.act[k] - c[i]), 0) / 3;
      const o = models[m] || (models[m] = { n: 0, miss: 0 });
      o.n++; o.miss += miss;
    }
  }
  for (const o of Object.values(models)) o.miss /= o.n;
  const ranked = Object.entries(models).filter(([, o]) => o.n >= MIN_PER_MODEL).sort((a, b) => a[1].miss - b[1].miss);
  return { n, ready: n >= MIN_SHOTS, bias, raw, models, ranked };
}

const words = { low: 'low cloud', mid: 'mid cloud', high: 'high cloud' };
// "Low cloud has come in 12% lower than forecast". Only habits of 5 points or more.
export function habitLines(hb) {
  return LAYERS.filter(k => Math.abs(hb.bias[k]) >= 5).map(k => `${words[k][0].toUpperCase()}${words[k].slice(1)} has come in about ${Math.round(Math.abs(hb.raw[k]))}% ${hb.raw[k] < 0 ? 'lower' : 'higher'} than forecast.`);
}

function coreFor(e, cloud) {
  const st = S(), tune = spotFloor(e.spot, st.keepers, st.settings), h = e.hour, sky = e.sky || {};
  const o = { floor: tune.floor, lowK: tune.lowK, windK: tune.windK, near: sky.near ?? null, far: sky.far ?? null, clearing: sky.clearing };
  return colourCore({ wind: h.wind, vis: h.vis, rh: h.rh, aod: sky.aod ?? null, deep: sky.deep ?? null, low: cloud.low, mid: cloud.mid, high: cloud.high, precip: cloud.precip ?? h.precip, pp: h.pp }, o).score;
}

// The session's colour score with your spots' habits taken out, and the models weighted by how
// close each has been. null when there isn't enough to go on.
export function tunedScore(e, hb = forecastHabits()) {
  if (!hb.ready || !e?.hour || e.hour.low == null) return null;
  const h = e.hour;
  let cloud = { low: h.low, mid: h.mid, high: h.high };
  let weighted = null;
  const ms = (e.confidence?.scores || []).filter(x => x.cloud && hb.models[x.model]?.n >= MIN_PER_MODEL);
  if (ms.length >= 2) {
    const w = ms.map(x => 1 / Math.max(5, hb.models[x.model].miss) ** 2), W = w.reduce((s, v) => s + v, 0);
    cloud = Object.fromEntries(LAYERS.map((k, i) => [k, ms.reduce((s, x, j) => s + w[j] * x.cloud[i], 0) / W]));
    weighted = ms.map((x, j) => ({ model: x.model, share: w[j] / W })).sort((a, b) => b.share - a.share);
  }
  const fixed = Object.fromEntries(LAYERS.map(k => [k, clamp(cloud[k] + hb.bias[k])]));
  const base = coreFor(e, h), tuned = coreFor(e, fixed);
  const now = e.colour ?? e.score;
  return { now, score: Math.round(clamp(now + tuned - base)), cloud: fixed, weighted, lines: habitLines(hb), n: hb.n };
}

/* ---------- 2. how the forecast has moved ---------- */
const PREV = 'https://previous-runs-api.open-meteo.com/v1/forecast';
const VARS = ['cloud_cover_low', 'cloud_cover_mid', 'cloud_cover_high', 'precipitation'];
const trendCache = new Map();
export async function fetchRuns(lat, lon) {
  const key = `${lat.toFixed(2)},${lon.toFixed(2)}`, hit = trendCache.get(key);
  if (hit && Date.now() - hit.at < 3 * 3600e3) return hit.data;
  const hourly = VARS.flatMap(v => [v, `${v}_previous_day1`, `${v}_previous_day2`, `${v}_previous_day3`]).join(',');
  const q = new URLSearchParams({ latitude: lat.toFixed(3), longitude: lon.toFixed(3), hourly, forecast_days: '7', past_days: '1', timeformat: 'unixtime', timezone: 'GMT' });
  const ac = new AbortController(), timer = setTimeout(() => ac.abort(), 15000);
  try {
    const r = await fetch(`${PREV}?${q}`, { signal: ac.signal });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const data = (await r.json()).hourly;
    if (!data?.time?.length) throw new Error('No runs');
    trendCache.set(key, { at: Date.now(), data });
    return data;
  } finally { clearTimeout(timer); }
}
// Scores for the session from the runs 3, 2 and 1 days ago and now, lined up with the app's own score.
export function trendOf(e, H) {
  if (!H || !e?.hour) return null;
  let i = -1, bd = Infinity;
  H.time.forEach((t, k) => { const d = Math.abs(t - e.t); if (d < bd) { bd = d; i = k; } });
  if (i < 0 || bd > 5400) return null;
  const get = sfx => {
    const v = k => H[`cloud_cover_${k}${sfx}`]?.[i];
    if (LAYERS.some(k => v(k) == null)) return null;
    return { low: v('low'), mid: v('mid'), high: v('high'), precip: H[`precipitation${sfx}`]?.[i] ?? 0 };
  };
  const nowC = get('');
  if (!nowC) return null;
  const now = e.colour ?? e.score, base = coreFor(e, nowC);
  const runs = [['3 days ago', '_previous_day3'], ['2 days ago', '_previous_day2'], ['Yesterday', '_previous_day1']]
    .map(([label, sfx]) => { const c = get(sfx); return c ? { label, score: Math.round(clamp(now + coreFor(e, c) - base)) } : null; })
    .filter(Boolean);
  if (!runs.length) return null;
  runs.push({ label: 'Now', score: now });
  const vals = runs.map(r => r.score), first = vals[0], d = now - first;
  const swing = Math.max(...vals) - Math.min(...vals);
  const lastStep = vals.length > 1 ? now - vals[vals.length - 2] : 0;
  const word = swing <= 10 ? 'steady' : Math.abs(d) >= 10 && Math.sign(lastStep) !== -Math.sign(d) ? (d > 0 ? 'better' : 'worse') : 'unsettled';
  return { runs, word, d, swing };
}
const TREND_TEXT = {
  steady: 'The forecast has held steady. That makes it more believable.',
  better: 'The forecast has been getting better.',
  worse: 'The forecast has been getting worse.',
  unsettled: 'The forecast keeps changing its mind. Check again closer to the time.',
};
export function trendHtml(tr) {
  const max = 100, W = 100 / tr.runs.length;
  return `<div class="tr-head"><b>How the forecast has moved</b><span class="tr-word ${tr.word}">${{ steady: 'Steady', better: 'Getting better', worse: 'Getting worse', unsettled: 'Unsettled' }[tr.word]}</span></div>
    <div class="tr-bars" role="img" aria-label="${esc(tr.runs.map(r => `${r.label} ${r.score}`).join(', '))}">
      ${tr.runs.map(r => `<div class="tr-col" style="width:${W}%"><span class="tr-bar ${r.label === 'Now' ? 'now' : ''}" style="height:${Math.max(4, r.score / max * 100)}%"><i class="num">${r.score}</i></span><small>${esc(r.label)}</small></div>`).join('')}
    </div>
    <p class="small muted">${TREND_TEXT[tr.word]} Each bar is this session scored with that day's forecast.</p>`;
}
export function tunedHtml(t) {
  const diff = t.score - t.now;
  const lead = Math.abs(diff) < 4 ? `Tuned to your spots, it still scores about ${t.score}.` : `Tuned to your spots, it scores ${t.score} (${diff > 0 ? 'up' : 'down'} ${Math.abs(diff)}).`;
  const who = t.weighted ? ` It leans on ${MODEL_NAME[t.weighted[0].model] || t.weighted[0].model}, which has been closest at your spots.` : '';
  return `<div class="tr-head"><b>Learned from your shoots</b><span class="tr-word">${t.n} shoots</span></div>
    <p class="tu-lead">${esc(lead)}</p>
    <p class="small muted">${esc([...t.lines, ].join(' ') || 'The forecast has had no strong habits at your spots so far.')}${esc(who)} The main score doesn't use this yet. Compare the two after a few shoots.</p>`;
}
