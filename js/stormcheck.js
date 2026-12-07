// Tidelight: storm check (7.9.4, hidden research tool, opened with #stormcheck). Scores Tyson's past
// lightning nights, plus ordinary summer evenings for contrast, using the weather archive: the forecasts
// as issued at the time (Open-Meteo historical forecasts), or the ERA5 reanalysis for older dates.
// Results are saved to the storm_check table for tuning the storm score. Testers never see it.
import { esc } from './util.js?v=7.9.6';
import { openSheet } from './core.js?v=7.9.6';
import { stormOutlook, stormHour, carryOn, STORM_POINTS, STORM_MODELS } from './storms.js?v=7.9.6';
import { STORM_FIELDS } from './api.js?v=7.9.6';
import { saveStormCheck, myStormChecks } from './sync.js?v=7.9.6';
import { APP_VERSION } from './version.js?v=7.9.6';

const HIST = 'https://historical-forecast-api.open-meteo.com/v1/forecast';
const ERA = 'https://archive-api.open-meteo.com/v1/archive';

// Storm nights (date, place, local hours shooting) and ordinary evenings with no particular storm.
const CASES = [
  { k: 'storm', label: 'Portsea surf beach', date: '2026-01-09', lat: -38.336, lon: 144.703, from: 18, to: 22 },
  { k: 'storm', label: 'Dandenong', date: '2026-01-09', lat: -37.987, lon: 145.215, from: 23, to: 24 },
  { k: 'storm', label: 'Tooradin', date: '2022-03-13', lat: -38.214, lon: 145.383, from: 20.5, to: 22 },
  { k: 'storm', label: 'Cape Woolamai', date: '2021-05-02', lat: -38.559, lon: 145.343, from: 19.5, to: 21 },
  { k: 'storm', label: 'Castlemaine', date: '2024-08-25', lat: -37.064, lon: 144.217, from: 17.5, to: 18 },
  { k: 'storm', label: 'Dandenong and Devon Meadows', date: '2025-02-02', lat: -38.07, lon: 145.26, from: 21, to: 23 },
  { k: 'storm', label: 'You Yangs', date: '2022-01-26', lat: -37.94, lon: 144.43, from: 20, to: 21.5 },
  ...['2022-12-10', '2023-01-18', '2023-02-07', '2023-03-02', '2023-11-22', '2023-12-14', '2024-01-05', '2024-02-20', '2024-11-30', '2024-12-19', '2025-01-23', '2025-03-08']
    .map(date => ({ k: 'ordinary', label: 'Ordinary evening, Melbourne', date, lat: -37.81, lon: 144.96, from: 18, to: 23 })),
];

const wait = ms => new Promise(r => setTimeout(r, ms));
const nextDay = d => new Date(Date.parse(`${d}T00:00:00Z`) + 86400e3).toISOString().slice(0, 10);
const unsuffix = (h, model) => Object.fromEntries(Object.entries(h || {}).map(([k, v]) => [k.endsWith(`_${model}`) ? k.slice(0, -model.length - 1) : k, v]));

async function getJSON(url) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 30000);
    try {
      const r = await fetch(url, { signal: ctl.signal });
      if (r.status === 429) { await wait(30000); continue; }
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw Object.assign(new Error(j.reason || `HTTP ${r.status}`), { status: r.status });
      return j;
    } catch (e) {
      if (e.status === 400) throw e;
      if (attempt === 3) throw e;
      await wait(4000);
    } finally { clearTimeout(timer); }
  }
  throw new Error('No answer');
}

// One model (or ERA5) for the 37 storm towns plus the case's own place, for the day and the night after.
async function fetchModel(base, model, pts, c) {
  let last = null;
  for (const hourly of STORM_FIELDS) {
    const q = new URLSearchParams({ latitude: pts.map(p => p.lat).join(','), longitude: pts.map(p => p.lon).join(','), hourly, timezone: 'auto', timeformat: 'unixtime', start_date: c.date, end_date: nextDay(c.date) });
    if (model) q.set('models', model);
    try {
      const j = await getJSON(`${base}?${q}`);
      const list = Array.isArray(j) ? j : [j];
      const data = list.map(x => ({ offset: x.utc_offset_seconds || 0, ...unsuffix(x.hourly, model) }));
      if (!data.some(d => (d.cape || []).some(v => v != null))) return { ok: false, error: 'no storm energy for this date', fields: hourly };
      return { ok: true, data, fields: hourly };
    } catch (e) { last = e; if (e.status !== 400) break; }
  }
  return { ok: false, error: last?.message || 'no answer' };
}

function nearestArea(lat, lon) {
  let best = null, bd = Infinity;
  for (const p of STORM_POINTS) { const d = (p.lat - lat) ** 2 + ((p.lon - lon) * Math.cos(lat * Math.PI / 180)) ** 2; if (d < bd) { bd = d; best = p; } }
  return best.area;
}
const r1 = v => (v == null ? null : Math.round(v * 10) / 10);

async function checkCase(c, say) {
  const pts = [...STORM_POINTS, { name: c.label, lat: c.lat, lon: c.lon }];
  const runs = {}, sources = [];
  for (const md of STORM_MODELS) {
    say(`${md.name}…`);
    const r = await fetchModel(HIST, md.id, pts, c);
    sources.push({ id: md.id, ok: r.ok, error: r.error || null });
    if (r.ok) runs[md.id] = r.data;
    await wait(2500);
  }
  if (!Object.keys(runs).length) {
    say('ERA5 archive…');
    const r = await fetchModel(ERA, null, pts, c);
    sources.push({ id: 'era5', ok: r.ok, error: r.error || null });
    if (r.ok) runs.gfs_seamless = r.data;   // stands in for the models, flagged in sources
  }
  if (!Object.keys(runs).length) return { c, error: sources.map(s => `${s.id}: ${s.error}`).join('; ') };
  const any = Object.values(runs)[0];
  const offset = any[0].offset;
  const mid = Date.parse(`${c.date}T00:00:00Z`) / 1000 - offset;
  const o = await stormOutlook({ now: mid + 12 * 3600, fetcher: (p, id) => (runs[id] ? Promise.resolve(runs[id].slice(0, STORM_POINTS.length)) : Promise.reject(new Error('none'))) });
  const day = o.days.find(d => d.ymd === c.date) || o.days[0];
  const areaId = nearestArea(c.lat, c.lon);
  const area = day?.areas.find(a => a.id === areaId);
  // The case's own place, hour by hour through the shoot (±2 hours), per model.
  const t0 = mid + (c.from - 2) * 3600, t1 = mid + (c.to + 2) * 3600;
  const point = Object.fromEntries(Object.entries(runs).map(([id, data]) => {
    const m = data[STORM_POINTS.length];
    return [id, (m.time || []).map((t, i) => (t >= t0 && t <= t1 ? stormHour(m, i) : null)).filter(Boolean)
      .map(h => ({ t: h.t, cape: h.cape, li: r1(h.li), cin: r1(h.cin), rain: r1(h.rain), code: h.code, dew: r1(h.dew), shear: r1(h.shear), chance: r1(h.chance * 100) }))];
  }));
  // Raw hours 10am to 3am for every town, so the scoring can be re-tuned offline.
  const r0 = mid + 10 * 3600, r9 = mid + 27 * 3600;
  const raw = Object.fromEntries(Object.entries(runs).map(([id, data]) => [id, data.map(m => {
    const idx = (m.time || []).map((t, i) => (t >= r0 && t <= r9 ? i : -1)).filter(i => i >= 0);
    return Object.fromEntries(Object.entries(m).map(([k, v]) => [k, Array.isArray(v) ? idx.map(i => v[i]) : v]));
  })]));
  const best = Math.max(0, ...point[Object.keys(point)[0]].filter(h => h.t >= mid + c.from * 3600 && h.t <= mid + c.to * 3600).map(h => h.chance));
  return {
    c, sources, offset, areaId,
    area: area && { score: area.score, raw: area.raw, label: area.label, tags: area.tags, conf: area.conf, ing: area.ing, models: area.models, win: area.win },
    rank: day ? day.areas.findIndex(a => a.id === areaId) + 1 : null,
    top: day?.areas.slice(0, 3).map(a => ({ id: a.id, score: a.score })),
    pointBest: best, point, raw,
  };
}

export function openStormCheck() {
  openSheet(`<h2>Storm check</h2>
    <p class="muted">Scores ${CASES.filter(c => c.k === 'storm').length} past storm nights and ${CASES.filter(c => c.k === 'ordinary').length} ordinary evenings against archived weather, and saves the results to your account for tuning. It takes about ten minutes. Keep the app open.</p>
    <div class="row"><button class="btn primary" id="scRun">Run the check</button><button class="btn" id="scRescore">Rescore saved nights</button></div>
    <div id="scRescoreOut"></div>
    <ol class="sc-list" id="scList">${CASES.map((c, i) => `<li data-i="${i}"><b>${esc(c.date)}</b> ${esc(c.label)} <span class="muted" data-st>Waiting</span></li>`).join('')}</ol>`);
  document.getElementById('scRescore').onclick = rescore;
  document.getElementById('scRun').onclick = async ev => {
    ev.target.disabled = true; ev.target.textContent = 'Running…';
    let saved = 0;
    for (let i = 0; i < CASES.length; i++) {
      const st = document.querySelector(`#scList [data-i="${i}"] [data-st]`);
      const say = s => { if (st) st.textContent = s; };
      try {
        const res = await checkCase(CASES[i], say);
        if (res.error) { say(`No data: ${res.error}`); continue; }
        const line = `Area ${res.area?.score ?? '–'} (ranked ${res.rank ?? '–'} of 9), at the spot ${Math.round(res.pointBest)}. Models: ${res.sources.filter(x => x.ok).map(x => x.id.split('_')[0]).join(', ') || 'none'}.`;
        try { await saveStormCheck(`${CASES[i].k} ${CASES[i].date} ${CASES[i].label}`, res, APP_VERSION); saved++; say(`${line} Saved.`); }
        catch (e) { say(`${line} Not saved: ${e.message}`); }
      } catch (e) { say(`Failed: ${e.message}`); console.error(e.stack); }
    }
    ev.target.textContent = `Done. ${saved} saved.`;
  };
}

// Re-run today's storm score over the nights already saved (no new downloads), and save a summary.
async function rescore(ev) {
  const btn = ev.target, out = document.getElementById('scRescoreOut');
  btn.disabled = true; btn.textContent = 'Rescoring…';
  try {
    const rows = (await myStormChecks()).filter(r => /^(storm|ordinary) /.test(r.label) && r.data?.raw);
    const res = [];
    for (const r of rows) {
      const d = r.data, c = d.c, runs = d.raw, mid = Date.parse(`${c.date}T00:00:00Z`) / 1000 - d.offset;
      const o = await stormOutlook({ now: mid + 12 * 3600, fetcher: (p, id) => (runs[id] ? Promise.resolve(runs[id].slice(0, STORM_POINTS.length)) : Promise.reject(new Error('none'))) });
      const day = o.days.find(x => x.ymd === c.date) || o.days[0];
      const a = day?.areas.find(x => x.id === d.areaId);
      let spot = 0;
      for (const data of Object.values(runs)) {
        const m = data[STORM_POINTS.length];
        const hs = carryOn((m.time || []).map((_, i) => stormHour(m, i)));
        for (const h of hs) if (h.t >= mid + Math.floor(c.from) * 3600 && h.t <= mid + c.to * 3600 && h.chance != null) spot = Math.max(spot, h.chance * 100);
      }
      res.push({ label: r.label, before: d.area?.score ?? null, now: a?.score ?? null, rank: day ? day.areas.findIndex(x => x.id === d.areaId) + 1 : null, spotBefore: Math.round(d.pointBest || 0), spotNow: Math.round(spot), top: day?.areas[0] ? `${day.areas[0].id} ${day.areas[0].score}` : '' });
    }
    out.innerHTML = `<table class="storm-models"><thead><tr><th>Night</th><th>Area before</th><th>Area now</th><th>Spot now</th></tr></thead><tbody>${res.map(x => `<tr><th>${esc(x.label.replace(/^(storm|ordinary) /, ''))}</th><td class="num">${x.before ?? '–'}</td><td class="num">${x.now ?? '–'}</td><td class="num">${x.spotNow}</td></tr>`).join('')}</tbody></table>`;
    await saveStormCheck(`rescore ${APP_VERSION}`, { rows: res }, APP_VERSION);
    btn.textContent = 'Rescored and saved';
  } catch (e) { btn.textContent = `Failed: ${e.message}`; }
}
