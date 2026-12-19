// Tidelight 8.23: dream conditions. A dream is your own recipe for a special shot at one spot: one or more
// parts (sunrise, daytime, sunset, after dark) in order, each with conditions marked must or nice. Every
// forecast day is checked: when all the musts line up it's a dream match; when one must misses, a near miss.
// A match more than four days out, or one the weather models disagree on, shows as possible until it firms.
// Shared with the alerts function, so no screen code here.
import { clamp, angleDiff } from './util.js?v=8.23';
import { fogScore, stormAt, buildsNear, coreAltAz, kpAt, kpNeeded, kpLoaded } from './hunts.js?v=8.23';
import { baseScore, tideInfo, aodAt, nearestIndex } from './scoring.js?v=8.23';

const RAD = Math.PI / 180;
const SC = () => globalThis.window?.SunCalc || globalThis.SunCalc;
export const DIRS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
export const DIR_NAME = { N: 'north', NNE: 'north-north-east', NE: 'north-east', ENE: 'east-north-east', E: 'east', ESE: 'east-south-east', SE: 'south-east', SSE: 'south-south-east', S: 'south', SSW: 'south-south-west', SW: 'south-west', WSW: 'west-south-west', W: 'west', WNW: 'west-north-west', NW: 'north-west', NNW: 'north-north-west' };
export const dirOf = deg => DIRS[Math.round((((deg % 360) + 360) % 360) / 22.5) % 16];
export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const WHEN = { sunrise: 'Sunrise', day: 'Daytime', sunset: 'Sunset', night: 'After dark' };

const r0 = v => Math.round(v), r1 = v => Math.round(v * 10) / 10;
const sum = (hours, a, b, k) => { let s = 0; for (let j = Math.max(0, a); j <= Math.min(hours.length - 1, b); j++) s += hours[j]?.[k] ?? 0; return s; };
const sunAlt = (t, sp) => SC().getPosition(new Date(t * 1000), sp.lat, sp.lon).altitude / RAD;
const moonAt = (t, sp) => { const d = new Date(t * 1000), p = SC().getMoonPosition(d, sp.lat, sp.lon); return { alt: p.altitude / RAD, az: (p.azimuth / RAD + 180 + 360) % 360, frac: SC().getMoonIllumination(d).fraction }; };
const totalOf = h => h.total ?? (h.low == null ? null : 100 - (1 - h.low / 100) * (1 - (h.mid ?? 0) / 100) * (1 - (h.high ?? 0) / 100) * 100);
const cmp = (v, op, x) => (v == null ? null : op === 'min' ? v >= x : v <= x);
// How close a miss is, for near misses: inside the margin counts as "just missed".
const within = (v, op, x, m) => v != null && (op === 'min' ? v >= x - m : v <= x + m);
const pctM = f => c => Math.max(Math.abs(c.v) * f, 0.5);
const opWord = (op, unit) => (op === 'min' ? `${unit === '%' ? '' : ''}or more` : 'or less');
const inDirs = (deg, list) => deg != null && (list || []).includes(dirOf(deg));
const dirsText = list => (list?.length ? (list.length <= 3 ? list.map(d => DIR_NAME[d]).join(', ') : `${DIR_NAME[list[0]]} to ${DIR_NAME[list[list.length - 1]]}`) : 'any direction');

// Every condition: how it's set (for the editor), how it reads, and how it's checked at one forecast hour.
// x = { spot, data, hours, i, h, t, when }. check returns { ok: true|false|null (no data), v: what it is }.
export const CONDS = {
  low: { m: () => 10, g: 'Cloud', label: 'Low cloud', kind: 'num', unit: '%', ops: ['max', 'min'], def: { op: 'max', v: 20 }, min: 0, max: 100, step: 5, check: x => ({ n: x.h.low, ok: cmp(x.h.low, x.c.op, x.c.v), v: x.h.low == null ? '–' : `${r0(x.h.low)}%` }) },
  mid: { m: () => 10, g: 'Cloud', label: 'Mid cloud', kind: 'num', unit: '%', ops: ['max', 'min'], def: { op: 'min', v: 20 }, min: 0, max: 100, step: 5, check: x => ({ n: x.h.mid, ok: cmp(x.h.mid, x.c.op, x.c.v), v: x.h.mid == null ? '–' : `${r0(x.h.mid)}%` }) },
  high: { m: () => 10, g: 'Cloud', label: 'High cloud', kind: 'num', unit: '%', ops: ['min', 'max'], def: { op: 'min', v: 40 }, min: 0, max: 100, step: 5, check: x => ({ n: x.h.high, ok: cmp(x.h.high, x.c.op, x.c.v), v: x.h.high == null ? '–' : `${r0(x.h.high)}%` }) },
  total: { m: () => 10, g: 'Cloud', label: 'Total cloud', kind: 'num', unit: '%', ops: ['max', 'min'], def: { op: 'max', v: 20 }, min: 0, max: 100, step: 5, check: x => { const v = totalOf(x.h); return { n: v, ok: cmp(v, x.c.op, x.c.v), v: v == null ? '–' : `${r0(v)}%` }; } },
  colour: { m: () => 8, g: 'Cloud', label: 'Colour score', kind: 'num', unit: '', ops: ['min'], def: { op: 'min', v: 60 }, min: 20, max: 95, step: 5, only: ['sunrise', 'sunset'], check: x => { const tide = x.spot.coastal ? tideInfo(x.hours, x.i) : null; const s = baseScore(x.h, tide, x.spot, {}).score; return { n: s, ok: s >= x.c.v, v: `${s}` }; } },
  fog: { m: () => 8, g: 'Fog and mist', label: 'Fog score', kind: 'num', unit: '', ops: ['min'], def: { op: 'min', v: 60 }, min: 30, max: 95, step: 5, check: x => { const f = fogScore(x.hours, x.i, x.spot, x.data.elevation); return f ? { n: f.score, ok: f.score >= x.c.v, v: `${f.score}` } : { ok: null, v: '–' }; } },
  rh: { m: () => 5, g: 'Fog and mist', label: 'Humidity', kind: 'num', unit: '%', ops: ['min', 'max'], def: { op: 'min', v: 80 }, min: 30, max: 100, step: 5, check: x => ({ n: x.h.rh, ok: cmp(x.h.rh, x.c.op, x.c.v), v: x.h.rh == null ? '–' : `${r0(x.h.rh)}%` }) },
  vis: { m: pctM(0.3), g: 'Fog and mist', label: 'Visibility', kind: 'num', unit: 'km', ops: ['max', 'min'], def: { op: 'max', v: 5 }, min: 0.5, max: 40, step: 0.5, check: x => { const v = x.h.vis == null ? null : x.h.vis / 1000; return { n: v, ok: cmp(v, x.c.op, x.c.v), v: v == null ? '–' : `${v < 5 ? r1(v) : r0(v)} km` }; } },
  haze: { g: 'Fog and mist', label: 'Haze or smoke', kind: 'pick', options: { clean: 'Clean air', hazy: 'Hazy', smoky: 'Smoky' }, def: { v: 'hazy' }, check: x => { const a = aodAt(x.data, x.t); if (a == null) return { ok: null, v: '–' }; const v = a >= 0.6 ? 'smoky' : a >= 0.3 ? 'hazy' : a <= 0.12 ? 'clean' : 'light'; return { ok: x.c.v === 'clean' ? v === 'clean' : x.c.v === 'hazy' ? a >= 0.3 : a >= 0.6, v: { smoky: 'Smoky', hazy: 'Hazy', clean: 'Clean air', light: 'Light haze' }[v] }; } },
  rain: { g: 'Rain and storms', label: 'Rain', kind: 'pick', options: { dry: 'Dry', showers: 'Showers around', raining: 'Raining' }, def: { v: 'dry' }, check: x => {
    const near = Math.max(...[-2, -1, 0, 1, 2].map(k => x.hours[x.i + k]?.precip ?? 0)), now = x.h.precip ?? 0;
    const v = now >= 0.5 ? 'raining' : near >= 0.3 ? 'showers' : now < 0.1 && (x.h.pp ?? 0) < 35 ? 'dry' : 'damp';
    return { ok: x.c.v === 'showers' ? near >= 0.3 && now < 2 : v === x.c.v, v: { raining: 'Raining', showers: 'Showers around', dry: 'Dry', damp: 'Chance of rain' }[v] };
  } },
  rainBefore: { m: pctM(0.3), g: 'Rain and storms', label: 'Rain in the 24 hours before', kind: 'num', unit: 'mm', ops: ['min'], def: { op: 'min', v: 10 }, min: 1, max: 100, step: 1, check: x => { const v = sum(x.hours, x.i - 24, x.i - 1, 'precip'); return { n: v, ok: v >= x.c.v, v: `${r0(v)} mm` }; } },
  storm: { m: () => 8, g: 'Rain and storms', label: 'Storm score', kind: 'num', unit: '', ops: ['min'], def: { op: 'min', v: 50 }, min: 20, max: 95, step: 5, check: x => { if (x.h.cape == null) return { ok: null, v: '–' }; const s = r0(100 * stormAt(x.h, buildsNear(x.hours, x.i))); return { n: s, ok: s >= x.c.v, v: `${s}` }; } },
  wind: { m: c => Math.max(4, c.v * 0.3), g: 'Wind', label: 'Wind speed', kind: 'num', unit: 'km/h', ops: ['max', 'min'], def: { op: 'max', v: 10 }, min: 0, max: 80, step: 5, check: x => ({ n: x.h.wind, ok: cmp(x.h.wind, x.c.op, x.c.v), v: x.h.wind == null ? '–' : `${r0(x.h.wind)} km/h` }) },
  windDir: { g: 'Wind', label: 'Wind from', kind: 'dirs', def: { v: ['N', 'NNE', 'NE'] }, check: x => ({ n: x.h.wdir, ok: x.h.wdir == null ? null : inDirs(x.h.wdir, x.c.v), v: x.h.wdir == null ? '–' : `From the ${DIR_NAME[dirOf(x.h.wdir)]}` }) },
  gust: { m: pctM(0.15), g: 'Wind', label: 'Gusts', kind: 'num', unit: 'km/h', ops: ['min', 'max'], def: { op: 'min', v: 50 }, min: 10, max: 120, step: 5, check: x => ({ n: x.h.gust, ok: cmp(x.h.gust, x.c.op, x.c.v), v: x.h.gust == null ? '–' : `${r0(x.h.gust)} km/h` }) },
  temp: { m: () => 2, g: 'Snow and cold', label: 'Temperature', kind: 'num', unit: '°C', ops: ['max', 'min'], def: { op: 'max', v: 2 }, min: -15, max: 45, step: 1, check: x => ({ n: x.h.temp, ok: cmp(x.h.temp, x.c.op, x.c.v), v: x.h.temp == null ? '–' : `${r0(x.h.temp)}°C` }) },
  snowNew: { m: pctM(0.3), g: 'Snow and cold', label: 'Fresh snow in the 24 hours before', kind: 'num', unit: 'cm', ops: ['min'], def: { op: 'min', v: 5 }, min: 1, max: 60, step: 1, check: x => { if (x.h.snow === undefined || x.hours.every(h => h.snow == null)) return { ok: null, v: '–' }; const v = sum(x.hours, x.i - 24, x.i, 'snow'); return { n: v, ok: v >= x.c.v, v: `${r0(v)} cm` }; } },
  snowDepth: { m: pctM(0.3), g: 'Snow and cold', label: 'Snow on the ground', kind: 'num', unit: 'cm', ops: ['min'], def: { op: 'min', v: 10 }, min: 1, max: 200, step: 5, check: x => { if (x.h.snowDepth == null) return { ok: null, v: '–' }; const v = x.h.snowDepth * 100; return { n: v, ok: v >= x.c.v, v: `${r0(v)} cm` }; } },
  snowing: { g: 'Snow and cold', label: 'Snow falling', kind: 'flag', def: {}, check: x => { const v = Math.max(...[-1, 0, 1].map(k => x.hours[x.i + k]?.snow ?? 0)); return x.hours.every(h => h.snow == null) ? { ok: null, v: '–' } : { ok: v >= 0.1, v: v >= 0.1 ? 'Snowing' : 'Not snowing' }; } },
  waves: { m: pctM(0.15), g: 'Sea', label: 'Wave height', kind: 'num', unit: 'm', ops: ['min', 'max'], def: { op: 'min', v: 3 }, min: 0.5, max: 12, step: 0.5, coastal: true, check: x => ({ n: x.h.wave, ok: cmp(x.h.wave, x.c.op, x.c.v), v: x.h.wave == null ? '–' : `${r1(x.h.wave)} m` }) },
  waveDir: { g: 'Sea', label: 'Swell from', kind: 'dirs', def: { v: ['SW', 'SSW', 'S'] }, coastal: true, check: x => ({ n: x.h.waveDir, ok: x.h.waveDir == null ? null : inDirs(x.h.waveDir, x.c.v), v: x.h.waveDir == null ? '–' : `From the ${DIR_NAME[dirOf(x.h.waveDir)]}` }) },
  period: { m: () => 2, g: 'Sea', label: 'Swell period', kind: 'num', unit: 's', ops: ['min'], def: { op: 'min', v: 12 }, min: 5, max: 20, step: 1, coastal: true, check: x => ({ n: x.h.period, ok: cmp(x.h.period, 'min', x.c.v), v: x.h.period == null ? '–' : `${r0(x.h.period)} s` }) },
  tide: { g: 'Sea', label: 'Tide', kind: 'pick', options: { low: 'Low', mid: 'Mid', high: 'High', rising: 'Rising', falling: 'Falling' }, def: { v: 'low' }, coastal: true, check: x => {
    const td = tideInfo(x.hours, x.i);
    if (!td) return { ok: null, v: '–' };
    const lvl = td.pos <= 0.3 ? 'low' : td.pos >= 0.7 ? 'high' : 'mid';
    const ok = x.c.v === 'rising' ? td.rising === true : x.c.v === 'falling' ? td.rising === false : lvl === x.c.v;
    return { ok, v: `${{ low: 'Low', mid: 'Mid', high: 'High' }[lvl]}, ${td.rising ? 'rising' : 'falling'}` };
  } },
  moon: { g: 'Night sky', label: 'Moon', kind: 'pick', options: { dark: 'Dark (down or thin)', down: 'Down', up: 'Up', bright: 'Up and bright', full: 'Full moon up' }, def: { v: 'dark' }, check: x => {
    const m = moonAt(x.t, x.spot), up = m.alt > 0;
    const ok = { dark: !up || m.frac <= 0.2, down: !up, up, bright: up && m.frac >= 0.6, full: up && m.frac >= 0.95 }[x.c.v];
    return { ok, v: up ? `Up, ${r0(m.frac * 100)}% lit` : 'Down' };
  } },
  moonAlign: { g: 'Night sky', label: 'Moon rises or sets on a line', kind: 'bearing', def: { v: 90, tol: 5 }, check: x => alignCheck(x, 'moon') },
  sunAlign: { g: 'Night sky', label: 'Sun rises or sets on a line', kind: 'bearing', def: { v: 270, tol: 5 }, only: ['sunrise', 'sunset'], check: x => alignCheck(x, 'sun') },
  core: { m: () => 5, g: 'Night sky', label: 'Milky Way core height', kind: 'num', unit: '°', ops: ['min'], def: { op: 'min', v: 10 }, min: 0, max: 60, step: 5, check: x => { const c = coreAltAz(x.t, x.spot.lat, x.spot.lon), dark = sunAlt(x.t, x.spot) < -15; return { n: dark ? c.alt : null, ok: dark && c.alt >= x.c.v, v: dark ? `${r0(c.alt)}° up` : 'Not dark yet' }; } },
  aurora: { g: 'Night sky', label: 'Aurora (Kp high enough here)', kind: 'flag', def: {}, check: x => {
    if (!kpLoaded()) return { ok: null, v: 'No aurora forecast' };
    const kp = kpAt(x.t), need = kpNeeded(x.spot.lat, x.spot.lon);
    return kp == null ? { ok: null, v: 'Beyond the aurora forecast' } : { ok: kp >= need - 0.5 && sunAlt(x.t, x.spot) < -12, v: `Kp ${r1(kp)}, about ${r1(need)} needed` };
  } },
  months: { g: 'Time of year', label: 'Months', kind: 'months', def: { v: [5, 6, 7] }, check: x => { const m = new Date((x.t + (x.data.offset || 0)) * 1000).getUTCMonth(); return { ok: (x.c.v || []).includes(m), v: MONTHS[m] }; } },
};
export const COND_GROUPS = ['Cloud', 'Fog and mist', 'Rain and storms', 'Wind', 'Snow and cold', 'Sea', 'Night sky', 'Time of year'];

// The sun or moon rising or setting within tol° of a bearing, inside this part (± 90 min around the
// moment for sunrise and sunset, the whole window after dark or in the day).
function alignCheck(x, body) {
  const S = SC(), sp = x.spot, from = x.win[0] - (x.when === 'night' || x.when === 'day' ? 0 : 5400), to = x.win[1] + (x.when === 'night' || x.when === 'day' ? 0 : 5400);
  let best = null;
  for (const dd of [from - 86400, from, from + 86400]) {
    const T = body === 'sun' ? S.getTimes(new Date(dd * 1000), sp.lat, sp.lon) : S.getMoonTimes(new Date(dd * 1000), sp.lat, sp.lon);
    for (const k of body === 'sun' ? ['sunrise', 'sunset'] : ['rise', 'set']) {
      const d = T[k];
      if (!(d instanceof Date) || isNaN(d)) continue;
      const t = d.getTime() / 1000;
      if (t < from || t > to) continue;
      const p = body === 'sun' ? S.getPosition(d, sp.lat, sp.lon) : S.getMoonPosition(d, sp.lat, sp.lon);
      const az = (p.azimuth / RAD + 180 + 360) % 360, diff = angleDiff(az, x.c.v);
      if (!best || diff < best.diff) best = { diff, az, t };
    }
  }
  if (!best) return { ok: false, v: `No ${body}${body === 'sun' ? 'rise or sunset' : 'rise or moonset'} in this part` };
  const lit = body === 'moon' ? S.getMoonIllumination(new Date(best.t * 1000)).fraction : 1;
  return { n: best.diff, ok: best.diff <= (x.c.tol ?? 5) && (body === 'sun' || lit >= 0.5), v: `${r0(best.az)}°, ${r0(best.diff)}° off the line${body === 'moon' ? `, ${r0(lit * 100)}% lit` : ''}` };
}

export function condText(c) {
  const d = CONDS[c.k];
  if (!d) return '';
  if (d.kind === 'num') return `${d.label} ${c.v}${d.unit === '%' || d.unit === '°' || d.unit === '°C' ? d.unit : d.unit ? ` ${d.unit}` : ''} ${opWord(c.op)}`;
  if (d.kind === 'pick') return `${d.label}: ${d.options[c.v] || c.v}`;
  if (d.kind === 'dirs') return `${d.label} ${dirsText(c.v)}`;
  if (d.kind === 'months') return `${(c.v || []).map(m => MONTHS[m]).join(', ') || 'No months'}`;
  if (d.kind === 'bearing') return `${d.label} ${c.v}° (within ${c.tol ?? 5}°)`;
  return d.label;
}

/* ---------- checking a dream against the forecast ---------- */
const CLOUD = new Set(['low', 'mid', 'high', 'total']);
function partWindow(when, data, from) {
  const D = data.days;
  for (let k = 0; k < D.length; k++) {
    const d = D[k], n = D[k + 1];
    if (when === 'sunrise' && d.sunrise >= from) return [d.sunrise, d.sunrise];
    if (when === 'sunset' && d.sunset >= from) return [d.sunset, d.sunset];
    if (when === 'day' && d.sunset - 2 * 3600 >= from) return [Math.max(from, d.sunrise + 2 * 3600), d.sunset - 2 * 3600];
    if (when === 'night' && n && d.sunset + 3600 >= from) return [d.sunset + 3600, n.sunrise - 3600];
  }
  return null;
}
function isNear(c, n) {
  const d = CONDS[c.k];
  if (n == null) return false;
  if (d.kind === 'num' && d.m) return within(n, c.op || d.ops[0], c.v, d.m(c));
  if (d.kind === 'dirs') return (c.v || []).some(x => angleDiff(DIRS.indexOf(x) * 22.5, n) <= 45);
  if (d.kind === 'bearing') return n <= (c.tol ?? 5) + 5;
  return false;
}
function checkHour(spot, data, i, part, win) {
  const h = data.hours[i];
  return part.conds.filter(c => CONDS[c.k]).map(c => {
    let r;
    try { r = CONDS[c.k].check({ spot, data, hours: data.hours, i, h, t: h.t, when: part.when, c, win }); } catch { r = { ok: null, v: '–' }; }
    return { c, ok: r.ok, v: r.v, must: c.must !== false, near: r.ok === false && isNear(c, r.n) };
  });
}
// The best hour in a part: most musts met, then most extras, then earliest.
function checkPart(spot, data, part, win) {
  const hs = data.hours;
  let i0 = nearestIndex(hs, win[0]), i1 = win[1] === win[0] ? i0 : nearestIndex(hs, win[1]);
  if (i0 < 0 || i1 < 0) return null;
  let best = null;
  for (let i = i0; i <= i1; i++) {
    const res = checkHour(spot, data, i, part, win);
    const musts = res.filter(r => r.must), mOk = musts.filter(r => r.ok).length, nOk = res.filter(r => !r.must && r.ok).length;
    const sc = mOk * 100 + nOk;
    if (!best || sc > best.sc) best = { sc, i, t: win[0] === win[1] ? win[0] : hs[i].t, res, miss: musts.filter(r => !r.ok).length, close: musts.filter(r => r.near).length };
  }
  return best;
}
// How many weather models agree on a part's cloud musts (when the spot has them per model).
function modelAgree(spot, data, part, best) {
  const M = data.models, cl = part.conds.filter(c => CLOUD.has(c.k) && c.must !== false);
  if (!M?.models?.length || !cl.length) return null;
  const t = data.hours[best.i].t, j = M.times.findIndex(x => Math.abs(x - t) < 1800);
  if (j < 0) return null;
  let ok = 0, n = 0;
  for (const m of M.models) {
    if (m.low[j] == null) continue;
    n++;
    const h = { low: m.low[j], mid: m.mid[j], high: m.high[j] };
    if (cl.every(c => cmp(c.k === 'total' ? totalOf(h) : h[c.k], c.op, c.v))) ok++;
  }
  return n >= 2 ? { ok, n } : null;
}
const ymdOf = (t, off) => new Date((t + off) * 1000).toISOString().slice(0, 10);

// Each forecast day for one dream at one spot. Returns [{ key, dream, spot, ymd, t, parts, status, miss,
// agree, extras }] for matches, possible matches and near misses only, soonest first.
export function checkDream(spot, data, dream, { now = Date.now() / 1000 } = {}) {
  if (!data?.hours?.length || !dream?.parts?.length || !SC()) return [];
  const out = [], seen = new Set();
  for (const d of data.days) {
    let from = d.sunrise - 3 * 3600, parts = [], ok = true;
    for (const part of dream.parts) {
      const win = partWindow(part.when, data, from);
      if (!win) { ok = false; break; }
      const best = checkPart(spot, data, part, win);
      if (!best) { ok = false; break; }
      parts.push({ when: part.when, win, ...best, agree: modelAgree(spot, data, part, best) });
      from = best.t + 60;
    }
    if (!ok || !parts.length) continue;
    const t = parts[0].t;
    if (t < now - 600 || parts[parts.length - 1].t - t > 30 * 3600) continue;
    const ymd = ymdOf(t, data.offset || 0);
    if (seen.has(ymd)) continue;
    seen.add(ymd);
    const miss = parts.reduce((s, p) => s + p.miss, 0), close = parts.reduce((s, p) => s + p.close, 0);
    const extras = parts.flatMap(p => p.res.filter(r => !r.must)), extrasOk = extras.filter(r => r.ok).length;
    const ag = parts.map(p => p.agree).filter(Boolean);
    const agree = ag.length ? { ok: Math.min(...ag.map(a => a.ok)), n: Math.min(...ag.map(a => a.n)) } : null;
    // a near miss: one must short, and only just (inside its margin)
    let status = miss === 0 ? 'match' : miss === 1 && close === 1 ? 'near' : null;
    if (!status) continue;
    if (status === 'match' && (t > now + 4 * 86400 || (agree && agree.ok / agree.n < 0.6))) status = 'possible';
    out.push({ key: `${spot.id}:${dream.id}:${ymd}`, dream, spot, ymd, t, offset: data.offset || 0, parts, status, miss, agree, extras: { ok: extrasOk, n: extras.length } });
  }
  return out;
}
export const STATUS_RANK = { match: 3, possible: 2, near: 1 };
export function dreamsFor(spots, dataOf, opts) {
  const out = [];
  for (const sp of spots) for (const dr of sp.dreams || []) {
    if (dr.off) continue;
    try { out.push(...checkDream(sp, dataOf[sp.id], dr, opts)); } catch (e) { /* one bad dream shouldn't stop the rest */ }
  }
  return out.sort((a, b) => (STATUS_RANK[b.status] - STATUS_RANK[a.status]) || a.t - b.t);
}
export const wantsKp = spots => spots.some(sp => (sp.dreams || []).some(d => !d.off && d.parts?.some(p => p.conds?.some(c => c.k === 'aurora'))));

// One result in words: "wave height 4.1 m", "swell from the south-west".
export const resText = r => CONDS[r.c.k].kind === 'dirs' ? `${CONDS[r.c.k].label.toLowerCase().replace(/ from$/, '')} ${String(r.v).toLowerCase()}` : `${CONDS[r.c.k].label.toLowerCase().replace(/ \(.*\)$/, '')} ${String(r.v).toLowerCase()}`;
// A short line for a notification or card: what lined up.
export function dreamLine(m) {
  const musts = m.parts.flatMap(p => p.res.filter(r => r.must && r.ok));
  const seen = new Set();
  return musts.map(resText)
    .filter(x => !seen.has(x) && seen.add(x)).slice(0, 4).join(', ');
}
export function missLine(m) {
  const r = m.parts.flatMap(p => p.res.filter(x => x.must && !x.ok))[0];
  if (!r) return '';
  const d = CONDS[r.c.k], want = condText(r.c).replace(d.label, '').replace(/^[: ]+/, '');
  if (r.ok == null) return `${d.label}: not in the forecast`;
  return d.kind === 'dirs' ? `${d.label.replace(/ from$/, '')} ${String(r.v).toLowerCase()}, wanted ${want}` : `${d.label} ${String(r.v).toLowerCase()}, wanted ${want}`;
}
