// Tidelight: storms (7.8). Where in Victoria to head for storm structure and lightning, up to 3 days out.
// Four weather models are read for 37 towns across the Bureau's forecast districts. Each hour gets a
// storm chance from the ingredients forecasters use: energy (CAPE), instability (lifted index), the lid
// (convective inhibition), moisture (dew point), whether the model actually builds storms (thunder or
// rain), and wind shear, which organises cells into long-lived structured storms. Hours are then weighted
// for the light: storms around sunset and lightning after dark rank above a midday downpour.
// Shared with the alerts function, so no screen code here.
import { fetchStormModel } from './api.js?v=8.25';
import { clamp, haversineKm } from './util.js?v=8.25';

export const STORM_AREAS = [
  { id: 'mallee', name: 'Mallee', pts: [['Mildura', -34.19, 142.16], ['Ouyen', -35.07, 142.32], ['Swan Hill', -35.34, 143.55], ['Hopetoun', -35.73, 142.37]] },
  { id: 'wimmera', name: 'Wimmera', pts: [['Horsham', -36.72, 142.2], ['Nhill', -36.33, 141.65], ['Stawell', -37.06, 142.78], ['Warracknabeal', -36.25, 142.39]] },
  { id: 'northern', name: 'Northern Country', pts: [['Echuca', -36.13, 144.75], ['Kerang', -35.73, 143.92], ['Shepparton', -36.38, 145.4], ['Cobram', -35.92, 145.65]] },
  { id: 'northcentral', name: 'North Central', pts: [['Bendigo', -36.76, 144.28], ['Maryborough', -37.05, 143.74], ['Kyneton', -37.25, 144.45], ['Seymour', -37.03, 145.14]] },
  { id: 'northeast', name: 'North East', pts: [['Wangaratta', -36.36, 146.31], ['Benalla', -36.55, 145.98], ['Wodonga', -36.12, 146.89], ['Mount Beauty', -36.74, 147.17], ['Corryong', -36.2, 147.9]] },
  { id: 'southwest', name: 'South West', pts: [['Hamilton', -37.74, 142.02], ['Casterton', -37.58, 141.4], ['Warrnambool', -38.38, 142.48], ['Colac', -38.34, 143.58]] },
  { id: 'central', name: 'Central', pts: [['Ballarat', -37.56, 143.85], ['Melbourne', -37.81, 144.96], ['Geelong', -38.15, 144.36], ['Healesville', -37.65, 145.52]] },
  { id: 'westgipps', name: 'West and South Gippsland', pts: [['Warragul', -38.16, 145.93], ['Traralgon', -38.2, 146.54], ['Leongatha', -38.48, 145.95], ['Wonthaggi', -38.6, 145.59]] },
  { id: 'eastgipps', name: 'East Gippsland', pts: [['Sale', -38.1, 147.07], ['Bairnsdale', -37.83, 147.61], ['Omeo', -37.1, 147.6], ['Orbost', -37.7, 148.46]] },
];
export const STORM_POINTS = STORM_AREAS.flatMap(a => a.pts.map(([name, lat, lon]) => ({ area: a.id, name, lat, lon })));
export const STORM_MODELS = [
  { id: 'gfs_seamless', name: 'GFS', from: 'US' },
  { id: 'ecmwf_ifs025', name: 'ECMWF', from: 'Europe' },
  { id: 'icon_seamless', name: 'ICON', from: 'Germany' },
  { id: 'bom_access_global', name: 'ACCESS', from: 'Bureau of Meteorology' },
];
export const STORM_DEFAULT_MIN = 70;
// Victoria and a margin around it: who sees the Storms button.
export const nearVictoria = p => !!p && p.lat > -40 && p.lat < -33 && p.lon > 140 && p.lon < 150.5;

const THUNDER = c => c === 95 || c === 96 || c === 99;
const KT = 1 / 1.852;
const uv = (spd, dir) => { const r = dir * Math.PI / 180; return [-spd * Math.sin(r), -spd * Math.cos(r)]; };   // wind blowing FROM dir
const at = (arr, i) => (arr && arr[i] != null ? arr[i] : null);

// One hour at one place in one model: its ingredients and storm chance (0–1).
export function stormHour(m, i) {
  const h = {
    t: m.time[i], cape: at(m.cape, i), li: at(m.lifted_index, i), cin: at(m.convective_inhibition, i),
    rain: at(m.precipitation, i), code: at(m.weather_code, i), dew: at(m.dew_point_2m, i), cloud: at(m.cloud_cover, i),
    temp: at(m.temperature_2m, i), fzl: at(m.freezing_level_height, i), gust: at(m.wind_gusts_10m, i),
  };
  // 8.22: the cloud base, from how far the air is from saturation (about 125 m per degree). Low bases
  // give the dramatic shelf clouds and lowered structure; high bases mean dry, gusty storms.
  if (h.temp != null && h.dew != null) h.base = Math.max(0, 125 * (h.temp - h.dew));
  const w10 = at(m.wind_speed_10m, i), d10 = at(m.wind_direction_10m, i);
  const w85 = at(m.wind_speed_850hPa, i), d85 = at(m.wind_direction_850hPa, i);
  const w50 = at(m.wind_speed_500hPa, i), d50 = at(m.wind_direction_500hPa, i);
  if (w10 != null && w50 != null && d10 != null && d50 != null) {
    const [a, b] = uv(w10, d10), [c, d] = uv(w50, d50);
    h.shear = Math.hypot(c - a, d - b) * KT;   // surface to ~5.5 km, in knots
  }
  if (w85 != null && w50 != null && d85 != null && d50 != null) {
    const [a, b] = uv(w85, d85), [c, d] = uv(w50, d50);
    const mx = (a + c) / 2, my = (b + d) / 2;
    h.moveKmh = Math.hypot(mx, my);
    h.moveTo = (Math.atan2(mx, my) * 180 / Math.PI + 360) % 360;   // the way cells travel
  }
  if (h.cape == null) { h.chance = null; return h; }
  // Tuned in 7.9.5 against Tyson's past storm nights: Victorian storms run on far less energy than
  // the tropics, so 500 J/kg with shear is already a real storm day.
  const energy = clamp((h.cape - 50) / 850);
  const inst = h.li == null ? energy : 0.65 * energy + 0.35 * clamp(-h.li / 4);
  // Evening inhibition grows as the ground cools, but storms already going ride above it.
  const lid = h.cin == null ? 1 : 1 - 0.6 * clamp((Math.abs(h.cin) - 50) / 250);
  const moist = h.dew == null ? 1 : clamp((h.dew - 3) / 9, 0.2, 1);
  // 8.14: does the model build anything within 3 hours? Energy on a hot clear day with nothing building
  // used to score around 40. Now it needs showers or thunder nearby to score well.
  let th = false, near = 0;
  for (let j = Math.max(0, i - 3); j <= Math.min(m.time.length - 1, i + 3); j++) {
    if (THUNDER(at(m.weather_code, j))) th = true;
    near = Math.max(near, at(m.precipitation, j) ?? 0);
  }
  const builds = th ? 1 : near >= 0.4 ? 0.85 : near >= 0.2 ? 0.6 : near > 0.05 ? 0.4 : 0.05;
  h.builds = builds;
  h.org = h.shear == null ? 0.3 : clamp((h.shear - 15) / 30);
  h.thunder = THUNDER(h.code);
  h.chance = clamp(inst * lid * moist * (0.2 + 0.8 * builds) * (0.85 + 0.3 * h.org));
  // 8.22: hail needs strong updrafts (energy), organisation (shear) and a freezing level low enough
  // for stones to reach the ground before they melt.
  h.hail = h.cape != null && h.cape >= 700 && (h.shear ?? 0) >= 25 && h.fzl != null && h.fzl <= 3800 && builds >= 0.6;
  return h;
}

// Storms outlive the energy that built them: they keep going and drift for a few hours after the
// afternoon peak, which is often when the lightning is best. On Tyson's storm nights the lightning came
// 1 to 3 hours after the forecast energy peaked, so each hour keeps 80% of the hour before's chance.
// h.src points at the hour that built it, so the ingredients shown are the ones that did.
export function carryOn(hs) {
  let prev = null;
  for (let i = 0; i < hs.length; i++) {
    const h = hs[i];
    h.src = i;
    if (h.chance == null) { prev = null; continue; }
    if (prev && prev.chance * 0.8 > h.chance) { h.built = h.chance; h.chance = prev.chance * 0.8; h.src = prev.src; }
    prev = h;
  }
  return hs;
}

// Light: storms near sunset and lightning after dark score highest; the middle of the day lowest.
function lightWeight(t, sun) {
  if (!sun) return 0.8;
  const { sunset, dusk } = sun;
  if (t < sunset - 6 * 3600) return 0.45;
  if (t < sunset - 1.5 * 3600) return 0.6 + 0.3 * (t - (sunset - 6 * 3600)) / (4.5 * 3600);
  if (t <= dusk + 1800) return 1;
  if (t <= dusk + 5 * 3600) return 0.95;
  return 0.7;
}
function sunOf(lat, lon, noon) {
  const S = globalThis.window?.SunCalc || globalThis.SunCalc;
  if (!S) return null;
  const T = S.getTimes(new Date(noon * 1000), lat, lon);
  const sunset = T.sunset?.getTime() / 1000, dusk = T.dusk?.getTime() / 1000;
  if (isNaN(sunset) || isNaN(dusk)) return null;
  const az = (S.getPosition(T.sunset, lat, lon).azimuth * 180 / Math.PI + 180 + 360) % 360;   // where the sun sets
  return { sunset, dusk, az };
}

const mean = a => { const v = a.filter(x => x != null); return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null; };
const ymdOf = (t, off) => new Date((t + off) * 1000).toISOString().slice(0, 10);

export function stormLabel(score, org) {
  if (score < 25) return 'No storms expected';
  if (score < 45) return 'A chance of storms';
  if (score >= 60 && org >= 0.5) return 'Organised cells likely';
  if (score < 65) return 'Scattered storms';
  return 'Storms likely';
}

// Read every model and work out each area's storms, day by day. Returns
// { at, offset, models: [{ id, name, from, ok, error }], days: [{ ymd, t, areas: [...] best first }] }.
export async function stormOutlook({ now = Date.now() / 1000, home = null, fetcher = fetchStormModel } = {}) {
  const runs = await Promise.all(STORM_MODELS.map(md => fetcher(STORM_POINTS, md.id).then(data => ({ ...md, ok: true, data }), e => ({ ...md, ok: false, error: e?.message || 'No answer' }))));
  const live = runs.filter(r => r.ok);
  if (!live.length) throw new Error(runs[0]?.error || "Couldn't reach the weather models");
  const offset = live[0].data[0].offset;
  // Hourly ingredients: point → model → hours.
  const hours = STORM_POINTS.map((p, pi) => live.map(r => {
    const m = r.data[pi];
    return carryOn((m?.time || []).map((_, i) => stormHour(m, i)));
  }));
  const times = live[0].data[0].time;
  const today = ymdOf(now, offset);
  const dayStarts = [...new Set(times.map(t => ymdOf(t, offset)))].filter(d => d >= today).slice(0, 4);
  const days = dayStarts.map(ymd => {
    const mid = Date.parse(`${ymd}T00:00:00Z`) / 1000 - offset;
    const from = Math.max(mid + 10 * 3600, now - 1800), to = mid + 27 * 3600;   // 10am to 3am the next morning
    const idx = times.map((t, i) => (t >= from && t <= to ? i : -1)).filter(i => i >= 0);
    const areas = STORM_AREAS.map(a => areaDay(a, idx, { mid, offset, hours, live, times, home }));
    return { ymd, t: mid + 12 * 3600, areas: areas.sort((x, y) => y.score - x.score) };
  }).filter(d => d.areas.some(a => a.series.length));
  return { at: Date.now(), offset, models: runs.map(({ data, ...r }) => r), days };
}

function areaDay(a, idx, { mid, offset, hours, live, times, home }) {
  const pis = STORM_POINTS.map((p, i) => (p.area === a.id ? i : -1)).filter(i => i >= 0);
  const c = STORM_POINTS[pis[0]];
  const sun = sunOf(c.lat, c.lon, mid + 12 * 3600);
  // Per hour: each place's chance (mean of the models), then the area = mean of its two stormiest places.
  const series = idx.map(i => {
    const perPt = pis.map(pi => ({ pi, ch: mean(hours[pi].map(mh => mh[i]?.chance)) })).filter(x => x.ch != null).sort((x, y) => y.ch - x.ch);
    const top = perPt.slice(0, 2);
    return { t: times[i], i, chance: top.length ? mean(top.map(x => x.ch)) : 0, pi: perPt[0]?.pi ?? pis[0], w: lightWeight(times[i], sun) };
  });
  const best = series.reduce((b, s) => (s.chance * s.w > (b ? b.chance * b.w : -1) ? s : b), null);
  const score = best ? Math.round(100 * best.chance * best.w) : 0;
  const raw = series.length ? Math.max(...series.map(s => s.chance)) : 0;
  // Ingredients at the peak, at the stormiest town, averaged over the models that have them.
  const ing = best ? (() => {
    // The ingredients from the hour that built the storms (which may be a few hours earlier).
    const per = hours[best.pi].map(mh => { const h = mh[best.i]; if (!h) return null; const src = mh[h.src]; return src && src !== h ? { ...src, moveTo: h.moveTo ?? src.moveTo, moveKmh: h.moveKmh ?? src.moveKmh } : h; }).filter(Boolean);
    const g = k => mean(per.map(h => h[k]));
    const mv = per.filter(h => h.moveTo != null);
    let moveTo = null;
    if (mv.length) { const x = mean(mv.map(h => Math.sin(h.moveTo * Math.PI / 180))), y = mean(mv.map(h => Math.cos(h.moveTo * Math.PI / 180))); moveTo = (Math.atan2(x, y) * 180 / Math.PI + 360) % 360; }
    return { cape: g('cape'), li: g('li'), cin: g('cin'), dew: g('dew'), shear: g('shear'), org: g('org') ?? 0.3, moveKmh: g('moveKmh'), moveTo, rain: g('rain'), cloud: g('cloud'), thunderModels: per.filter(h => h.thunder).length,
      base: g('base'), fzl: g('fzl'), gust: g('gust'), hailModels: per.filter(h => h.hail).length, of: per.length };
  })() : null;
  // Each model on its own: its best light-weighted chance for the area that day.
  const models = live.map((r, mi) => {
    let sc = 0, peak = null, h = null;
    for (const s of series) for (const pi of pis) {
      const x = hours[pi][mi][s.i];
      if (x?.chance != null && x.chance * s.w > sc) { sc = x.chance * s.w; peak = s.t; h = x; }
    }
    return { id: r.id, name: r.name, from: r.from, score: Math.round(100 * sc), peak, cape: h?.cape ?? null, thunder: !!h?.thunder, rain: h?.rain ?? null, shear: h?.shear ?? null };
  });
  const showing = models.filter(m => m.score >= Math.max(30, 0.6 * score)).length;
  const conf = score < 25 ? null : { showing, of: models.length, level: showing >= Math.max(2, models.length - 1) ? 'high' : showing >= 2 ? 'medium' : 'low' };
  // When: the hours within reach of the peak, and what kind of storm day it is.
  const strong = series.filter(s => s.chance >= Math.max(0.3, 0.6 * raw));
  const win = strong.length ? { from: strong[0].t, to: strong[strong.length - 1].t + 3600 } : null;
  const sunsetStorms = !!sun && series.some(s => s.t >= sun.sunset - 1.5 * 3600 && s.t <= sun.dusk && s.chance >= 0.35);
  const nightHours = sun ? series.filter(s => s.t > sun.dusk && s.chance >= 0.35).length : 0;
  const tags = [];
  if (sunsetStorms) tags.push('sunset');
  if (nightHours >= 2) tags.push('night');
  if (!tags.length && raw >= 0.35) tags.push('day');
  // 8.24: storm light. Showers with breaks before sunset make rainbows opposite the sun; storms around
  // sunset give towers lit by the last light and, as an anvil passes, a chance of mammatus.
  const light = sun ? (() => {
    let showers = 0, gaps = 0;
    for (const s of series.filter(x => x.t >= sun.sunset - 3 * 3600 && x.t <= sun.sunset)) {
      const per = hours[s.pi].map(mh => mh[s.i]).filter(Boolean);
      const rain = mean(per.map(h => h.rain)), cl = mean(per.map(h => h.cloud));
      if (rain != null && rain >= 0.2) showers++;
      if (cl != null && cl < 85) gaps++;
    }
    const towers = series.some(x => x.t >= sun.sunset - 2 * 3600 && x.t <= sun.sunset + 1800 && x.chance >= 0.3);
    return { rainbow: showers >= 1 && gaps >= 2, towers, antisolar: (sun.az + 180) % 360 };
  })() : null;
  if (light?.rainbow && raw >= 0.15) tags.push('rainbow');
  const town = STORM_POINTS[best?.pi ?? pis[0]];
  const driveMin = home ? Math.round(haversineKm(home, town) * 1.25 / 95 * 60) : null;
  return {
    id: a.id, name: a.name, near: a.pts.map(p => p[0]).slice(0, 3), town: town.name, lat: town.lat, lon: town.lon,
    score, raw: Math.round(raw * 100), peak: best?.t ?? null, label: stormLabel(score, ing?.org ?? 0), tags, win, sun, conf, ing, models, driveMin, light,
    evening: tags.includes('sunset') || tags.includes('night'),
    series: series.map(s => ({ t: s.t, c: Math.round(s.chance * 100) })),
    offset,
  };
}

// The day's best area for alerts and banners, honouring "evening and night storms only".
export function bestArea(day, { eveningOnly = false } = {}) {
  return (day?.areas || []).find(a => !eveningOnly || a.evening) || null;
}
