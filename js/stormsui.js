// Tidelight: storms on screen (7.8): the Storms view on the Forecast page, the banner that points to it,
// and an area's full breakdown. The maths is in storms.js.
import { esc, fmtTime, fmtDay } from './util.js?v=8.25';
import { S, openSheet, ui } from './core.js?v=8.25';
import { stormOutlook, bestArea, nearVictoria, STORM_DEFAULT_MIN, STORM_MODELS } from './storms.js?v=8.25';
import { compass16, COMPASS_NAME } from './seas.js?v=8.25';
import { openNow } from './field.js?v=8.25';

export const BOLT_MARK = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M13 2L5 14h6l-1 8 8-12h-6z"/></svg>';
const BOLT_ICON = BOLT_MARK.replace('width="14" height="14"', 'width="22" height="22"');

export const showStorms = () => { const st = S(); return nearVictoria(st.settings.home) || st.spots.some(nearVictoria); };
const prefs = () => ({ min: STORM_DEFAULT_MIN, eveningOnly: true, ...(() => { const a = S().settings.alerts || {}; return { min: a.stormMin ?? STORM_DEFAULT_MIN, eveningOnly: a.stormEvening ?? true }; })() });

/* ---------- the outlook: fetched when needed, kept for an hour ---------- */
const KEY = 'tidelight:storms';
let storms = (() => { try { const o = JSON.parse(localStorage.getItem(KEY) || 'null'); return o && Date.now() - o.at < 3600e3 ? o : null; } catch { return null; } })();
let loading = null, lastError = '';
export const stormsFresh = () => !!storms && Date.now() - storms.at < 3600e3;
export function ensureStorms(force = false) {
  if (!force && stormsFresh()) return Promise.resolve(storms);
  if (loading) return loading;
  loading = stormOutlook({ home: S().settings.home })
    .then(o => { storms = o; lastError = ''; noteHist(o); try { localStorage.setItem(KEY, JSON.stringify(o)); } catch {} return o; })
    .catch(e => { lastError = e?.message || "Couldn't reach the weather models"; throw e; })
    .finally(() => { loading = null; });
  return loading;
}

/* ---------- 8.22: how the outlook has moved since earlier reads ---------- */
const HIST = 'tidelight:stormHist';
const readHist = () => { try { return JSON.parse(localStorage.getItem(HIST) || '{}'); } catch { return {}; } };
function noteHist(o) {
  const h = readHist(), now = Date.now();
  for (const d of o.days) {
    const day = h[d.ymd] || (h[d.ymd] = {});
    for (const a of d.areas) {
      const list = day[a.id] || (day[a.id] = []);
      if (!list.length || now - list[list.length - 1][0] > 90 * 60e3) list.push([now, a.score]);
      else list[list.length - 1] = [list[list.length - 1][0], a.score];
      if (list.length > 40) list.splice(0, list.length - 40);
    }
  }
  const keep = new Set(o.days.map(d => d.ymd));
  for (const k of Object.keys(h)) if (!keep.has(k)) delete h[k];
  try { localStorage.setItem(HIST, JSON.stringify(h)); } catch {}
}
// The change since the oldest read at least 6 hours back (or since yesterday's), when it's worth saying.
export function stormTrend(ymd, id, score) {
  const list = readHist()[ymd]?.[id] || [], now = Date.now();
  const old = list.find(([t]) => now - t >= 6 * 3600e3);
  if (!old) return null;
  const d = score - old[1];
  const ago = now - old[0] >= 20 * 3600e3 ? 'yesterday' : 'earlier today';
  return Math.abs(d) < 8 ? { d, flat: true, from: old[1], ago, text: `Steady since ${ago}` } : { d, from: old[1], ago, text: `${d > 0 ? 'Up' : 'Down'} from ${old[1]} ${ago}` };
}
if (storms) noteHist(storms);

const dayName = (d, i) => (i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : fmtDay(d.t, storms.offset));
const shortDay = (d, i) => (i === 0 ? 'Today' : new Date((d.t + storms.offset) * 1000).toUTCString().slice(0, 3) + ' ' + new Date((d.t + storms.offset) * 1000).getUTCDate());
const hm = m => (m == null ? '' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} m`);
const tagText = { sunset: 'Sunset storms', night: 'Lightning after dark', day: 'Daytime only', rainbow: 'Rainbows before sunset' };
// 8.24: what the low sun could do with these storms
function lightText(a) {
  const L = a.light;
  if (!L || a.score < 15) return '';
  const away = COMPASS_NAME[compass16(L.antisolar)];
  const out = [];
  if (L.towers) out.push(`Storms around sunset. Towers to the ${away} catch the last light, so stand with the sun behind you. As a storm moves off, look under its anvil for mammatus.`);
  if (L.rainbow) out.push(`Showers with breaks in the hours before sunset. Rainbows form opposite the sun, to the ${away}, when you're in sun and the rain is beyond you.`);
  return out.join(' ');
}
const tone = s => (s >= 60 ? 'hot' : s >= 40 ? 'warm' : 'cool');
const timeShort = (t, o) => fmtTime(t, o).replace(':00', '');
const winText = (a) => (a.win ? `${timeShort(a.win.from, a.offset)} to ${timeShort(a.win.to, a.offset)}` : '');

/* ---------- the banner on the normal forecast ---------- */
export function stormsBanner() {
  if (!showStorms() || !storms) return '';
  const p = prefs();
  const hit = storms.days.slice(0, 3).map((d, i) => ({ d, i, a: bestArea(d, p) })).find(x => x.a && x.a.score >= p.min);
  if (!hit) return '';
  const { d, i, a } = hit;
  return `<button class="seas-banner storm-banner" data-weektype="storms">
    <span class="sb-icon">${BOLT_ICON}</span>
    <span class="sb-text"><b>Storms ${esc(i < 2 ? dayName(d, i).toLowerCase() : dayName(d, i))} in the ${esc(a.name)}</b><small>${esc(a.label)}, ${esc(winText(a))}. Score ${a.score}.</small></span>
    <span class="sb-go" aria-hidden="true">›</span>
  </button>`;
}

/* ---------- the map ---------- */
const VIC = 'M4.4 4.5 L24.1 11.2 L48.1 13.5 L64.8 38.3 L99.9 64.3 L123.9 83.3 L144.3 99.9 L168.4 92.3 L190.6 94.5 L223.9 98.1 L242.4 94.5 L260.9 103.5 L271.9 130.5 L337.8 162.0 L329.3 164.7 L297.9 175.5 L264.6 179.1 L234.9 198.0 L205.4 218.3 L203.5 234.9 L186.9 218.3 L168.4 209.2 L153.6 206.1 L140.6 198.0 L131.4 191.2 L112.9 211.5 L98.1 222.8 L75.9 211.5 L61.1 202.5 L27.8 200.3 L4.4 186.7 Z';
const px = (lat, lon) => [(lon - 140.85) * 37, (-lat - 33.9) * 45];
function map(day) {
  const areas = day.areas;
  const home = S().settings.home;
  // Storm cells: soft blue-white glows, brighter and bigger for stronger storms.
  const glows = [...areas].reverse().map(a => {
    if (a.score < 15) return '';
    const [x, y] = px(a.lat, a.lon), r = 12 + a.score * 0.3, o = 0.45 + 0.55 * Math.min(1, a.score / 70);
    return `<circle cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" r="${r.toFixed(0)}" fill="url(#sg-cell)" opacity="${o.toFixed(2)}"/>`;
  }).join('');
  const arrows = areas.filter(a => a.score >= 15 && a.ing?.moveTo != null).slice(0, 4).map(a => {
    const [x, y] = px(a.lat, a.lon), r = a.ing.moveTo * Math.PI / 180;
    const dx = Math.sin(r), dy = -Math.cos(r);
    return `<path d="M${(x + dx * 9).toFixed(1)} ${(y + dy * 9).toFixed(1)} Q${(x + dx * 22 - dy * 3).toFixed(1)} ${(y + dy * 22 + dx * 3).toFixed(1)} ${(x + dx * 34).toFixed(1)} ${(y + dy * 34).toFixed(1)}"/>`;
  }).join('');
  const hm = home && nearVictoria(home) ? (() => { const [x, y] = px(home.lat, home.lon); return `<circle cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" r="5.5" class="sm-home"/><text x="${(x + 11).toFixed(0)}" y="${(y + 4.5).toFixed(0)}" class="sm-home-t">Home</text>`; })() : '';
  const top = areas[0];
  const label = top && top.score >= 25 ? `Map of Victoria. Strongest storms in the ${top.name}, around ${top.town}.` : 'Map of Victoria. No strong storms forecast.';
  return `<figure class="storm-map">
    <svg viewBox="-6 -6 354 248" role="img" aria-label="${esc(label)}">
      <defs>
        <radialGradient id="sg-cell"><stop offset="0" stop-color="#F4F8FF" stop-opacity="0.95"/><stop offset="0.22" stop-color="#C9D8F2" stop-opacity="0.7"/><stop offset="0.55" stop-color="#7F98C8" stop-opacity="0.28"/><stop offset="1" stop-color="#5D76A8" stop-opacity="0"/></radialGradient>
        <linearGradient id="sm-fill" x1="0" y1="0" x2="0.4" y2="1"><stop offset="0" stop-color="#1A2436"/><stop offset="1" stop-color="#0E1522"/></linearGradient>
        <clipPath id="sm-clip"><path d="${VIC}"/></clipPath>
        <filter id="sm-tex" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.045 0.07" numOctaves="5" seed="11"/><feColorMatrix values="0 0 0 0 0.36  0 0 0 0 0.43  0 0 0 0 0.56  0.6 0.4 0.2 0 -0.66"/></filter>
        <filter id="sm-glow" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="3"/></filter>
        <marker id="sm-ar" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 1L9 5L0 9z" fill="#DCE6F7"/></marker>
      </defs>
      <path d="${VIC}" class="sm-land"/>
      <g clip-path="url(#sm-clip)"><rect x="0" y="0" width="342" height="240" filter="url(#sm-tex)" class="sm-tex"/></g>
      <path d="${VIC}" class="sm-rim-glow" filter="url(#sm-glow)"/>
      <path d="${VIC}" class="sm-rim"/>
      <g class="sm-cells">${glows}</g>
      <g class="sm-arrows" marker-end="url(#sm-ar)">${arrows}</g>
      ${hm}
    </svg>
    <figcaption><i class="sm-key" aria-hidden="true"></i>Brighter means stronger storms. Arrows show which way the cells drift.</figcaption>
  </figure>`;
}

function areaCard(a, i, ymd) {
  const tags = a.tags.map(t => `<span class="st-tag ${t === 'day' ? 'plain' : ''}">${tagText[t]}</span>`).join('');
  const drive = a.driveMin ? `<span class="st-tag dim">${hm(a.driveMin)}</span>` : '';
  const tr = ymd && a.score >= 20 ? stormTrend(ymd, a.id, a.score) : null;
  const trend = tr && !tr.flat ? `<span class="st-tag trend ${tr.d > 0 ? 'up' : 'down'}">${tr.d > 0 ? '▲' : '▼'} ${esc(tr.text)}</span>` : '';
  return `<button class="storm-card ${i === 0 && a.score >= 45 ? 'top' : ''}" data-stormarea="${esc(a.id)}">
    <span class="st-score num ${tone(a.score)}">${a.score}</span>
    <span class="st-body">
      <span class="st-name">${esc(a.name)} <small>· around ${esc(a.town)}</small></span>
      <span class="st-line">${esc(a.label)}${a.win && a.score >= 25 ? ` · ${esc(winText(a))}` : ''}</span>
      ${a.score >= 25 || trend ? `<span class="st-tags">${a.score >= 25 ? tags : ''}${trend}${a.score >= 25 ? drive : ''}</span>` : ''}
    </span>
    <svg class="st-go" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.5 6l6 6-6 6"/></svg>
  </button>`;
}

/* ---------- the Storms view ---------- */
export function stormsView() {
  if (!storms) {
    return lastError ? `<section class="call-empty"><p>Couldn't read the storm models.</p><p class="small muted">${esc(lastError)}</p><button class="btn primary" data-stormretry>Try again</button></section>`
      : `<section class="call-empty"><p class="loading">Reading four weather models for storms…</p></section>`;
  }
  const days = storms.days;
  if (ui.stormDay == null || ui.stormDay >= days.length) {
    const p = prefs();
    const firstGood = days.findIndex(d => (bestArea(d, p)?.score || 0) >= 45);
    ui.stormDay = firstGood >= 0 ? firstGood : Math.min(1, days.length - 1);
  }
  const d = days[ui.stormDay];
  const top = d.areas[0];
  const p = prefs();
  const lead = top.score >= 45 ? `Head for the ${top.name}.` : top.score >= 25 ? 'Only a chance.' : 'A quiet day.';
  const sub = top.score >= 25
    ? `${top.label} around ${top.town}, ${winText(top)}.${top.tags.includes('night') ? ' Lightning keeps going after dark.' : top.tags.includes('sunset') ? ' Peaking around sunset.' : ''}`
    : 'No area has much storm energy. Check the other days.';
  const ok = storms.models.filter(m => m.ok);
  const updated = Math.max(1, Math.round((Date.now() - storms.at) / 60000));
  return `<div class="storm-view">
    <header class="storm-head">
      <p class="eyebrow">Storms · Victoria</p>
      <h1>${esc(dayName(d, ui.stormDay))}'s storms <em>${esc(lead)}</em></h1>
      <p class="muted">${esc(sub)}</p>
      <button class="btn primary storm-chase" id="stormChase">Chase mode</button>
    </header>
    <div id="stormBom"></div>
    <div class="storm-days" role="group" aria-label="Day">
      ${days.map((x, i) => { const b = bestArea(x, p) || x.areas[0]; return `<button class="${i === ui.stormDay ? 'on' : ''}" aria-pressed="${i === ui.stormDay}" data-stormday="${i}">${esc(shortDay(x, i))}<span class="num ${tone(b?.score || 0)}">${b?.score ?? '–'}</span></button>`; }).join('')}
    </div>
    ${map(d)}
    ${ui.stormDay === 0 ? '<section class="storm-live" id="stormLive" aria-live="polite"><p class="small muted">Checking the radar for storms near you…</p></section>' : ''}
    <div class="storm-list-head"><h2>Where to head</h2><span class="small muted">Ranked for evening light</span></div>
    <div class="storm-list">${d.areas.map((a, i) => areaCard(a, i, d.ymd)).join('')}</div>
    <p class="small muted storm-foot">${ok.length} of ${storms.models.length} weather models read (${esc(ok.map(m => m.name).join(', '))}), updated ${updated} min ago. <button class="link-btn" data-stormrefresh>Refresh</button></p>
    <details class="storm-how">
      <summary>How storms are scored</summary>
      <p>Four weather models (GFS, ECMWF, ICON and the Bureau's ACCESS) are read for ${37} towns across Victoria's forecast districts. Each hour gets a storm chance from the ingredients forecasters use. That means energy for tall towers, instability, the lid that can stop storms forming, moisture, and whether the model actually builds storms. Wind shear helps cells organise into structured storms that last for hours.</p>
      <p>Then hours are weighted for the light. Storms around sunset and lightning after dark rank above a midday downpour. Forecasts are good for the area, not the exact town. On the day, use the radar to pick your cell.</p>
      <p>On the Today tab, Tidelight reads the latest radar around you. It finds the heavy cells, tracks how far they've moved over the last half hour, and says which way they're heading and whether one will pass near you.</p>
    </details>
    <div class="seas-safety" role="note"><b>Stay safe.</b> If you can hear thunder, you're close enough to be struck. Shoot from well back, stay near the car, and check the Bureau's warnings before you go.</div>
  </div>`;
}

/* ---------- one area in full ---------- */
function chart(a) {
  const s = a.series;
  if (!s.length) return '';
  const W = 330, H = 120, bw = W / s.length;
  const sun = a.sun;
  const xAt = t => ((t - s[0].t) / 3600) * bw;
  const bars = s.map((x, i) => {
    const h = Math.max(2, (x.c / 100) * (H - 18));
    const cls = x.c >= 45 ? 'hot' : x.c >= 25 ? 'warm' : 'cool';
    return `<rect x="${(i * bw + 1.5).toFixed(1)}" y="${(H - h).toFixed(1)}" width="${(bw - 3).toFixed(1)}" height="${h.toFixed(1)}" rx="2" class="${cls}"/>`;
  }).join('');
  const dark = sun ? `<rect x="${Math.max(0, xAt(sun.dusk)).toFixed(1)}" y="0" width="${Math.max(0, W - xAt(sun.dusk)).toFixed(1)}" height="${H}" class="sc-dark"/>` : '';
  const ss = sun && xAt(sun.sunset) > 0 && xAt(sun.sunset) < W ? `<line x1="${xAt(sun.sunset).toFixed(1)}" x2="${xAt(sun.sunset).toFixed(1)}" y1="0" y2="${H}" class="sc-sunset"/>` : '';
  const ticks = s.filter((x, i) => i % 3 === 0).map(x => `<span style="left:${(xAt(x.t) / W * 100).toFixed(1)}%">${esc(timeShort(x.t, a.offset))}</span>`).join('');
  const peak = s.reduce((b, x) => (x.c > b.c ? x : b), s[0]);
  return `<figure class="storm-chart">
    <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Storm chance by hour. Highest ${peak.c}% at ${esc(fmtTime(peak.t, a.offset))}.${sun ? ` Sunset ${esc(fmtTime(sun.sunset, a.offset))}.` : ''}">${dark}${ss}${bars}</svg>
    <div class="storm-ticks" aria-hidden="true">${ticks}</div>
    <figcaption class="small muted">Storm chance by hour. Shaded: dark.${sun ? ` Line: sunset ${esc(fmtTime(sun.sunset, a.offset))}.` : ''}</figcaption>
  </figure>`;
}
const word = (v, cuts, words) => { for (let i = 0; i < cuts.length; i++) if (v < cuts[i]) return words[i]; return words[words.length - 1]; };
function ingredients(a) {
  const g = a.ing;
  if (!g) return '';
  const rows = [
    ['Energy', g.cape == null ? '–' : word(g.cape, [300, 800, 1500], ['Low', 'Moderate', 'High', 'Very high']), g.cape == null ? 'Not forecast' : `CAPE ${Math.round(g.cape)} J/kg. Fuel for tall towers.`],
    ['Instability', g.li == null ? '–' : word(-g.li, [1, 3, 5], ['Weak', 'Moderate', 'Strong', 'Extreme']), g.li == null ? 'Lifted index not in these models' : `Lifted index ${g.li.toFixed(1)}. Below zero means air keeps rising.`],
    ['The lid', g.cin == null ? '–' : word(Math.abs(g.cin), [50, 150], ['Weak', 'Moderate', 'Strong']), g.cin == null ? 'Not in these models' : `Inhibition ${Math.round(Math.abs(g.cin))} J/kg. ${Math.abs(g.cin) < 50 ? 'Little holding storms back.' : 'Storms need a push to get going.'}`],
    ['Moisture', g.dew == null ? '–' : word(g.dew, [8, 12, 16], ['Dry', 'Fair', 'Good', 'Tropical']), g.dew == null ? 'Not forecast' : `Dew point ${Math.round(g.dew)}°C.`],
    ['Wind shear', g.shear == null ? '–' : word(g.shear, [20, 35, 50], ['Weak', 'Moderate', 'Strong', 'Very strong']), g.shear == null ? 'Not forecast' : `${Math.round(g.shear)} knots, ground to 5 km. ${g.shear >= 35 ? 'Cells can rotate and last hours.' : g.shear >= 20 ? 'Enough to organise cells.' : 'Storms pop up and rain out quickly.'}`],
    // 8.22
    ['Cloud base', g.base == null ? '–' : word(g.base, [800, 1500, 2500], ['Low', 'Fairly low', 'High', 'Very high']), g.base == null ? 'Not in these models' : `About ${(Math.round(g.base / 100) * 100).toLocaleString()} m. ${g.base < 1500 ? 'Low bases give shelf clouds and lowered structure.' : g.base < 2500 ? 'Towers with some structure underneath.' : 'Dry storms with gusty outflow. Bases sit high.'}`],
    ['Hail', g.fzl == null ? '–' : g.hailModels ? (g.hailModels >= 2 ? 'Likely' : 'Possible') : 'Unlikely', g.fzl == null ? 'Freezing level not in these models' : `Freezing level ${(Math.round(g.fzl / 100) * 100).toLocaleString()} m. ${g.hailModels ? `${g.hailModels} of ${g.of} models have the energy and shear for hail. Protect the car and gear.` : 'Not the mix for hail.'}`],
    ['Gusts', g.gust == null ? '–' : word(g.gust, [50, 70, 90], ['Light', 'Fresh', 'Strong', 'Damaging']), g.gust == null ? 'Not forecast' : `Up to ${Math.round(g.gust)} km/h near the ground.${g.gust >= 70 ? ' Weight the tripod.' : ''}`],
  ];
  return `<dl class="storm-ing">${rows.map(([k, v, n]) => `<div><dt>${k}</dt><dd class="v">${esc(v)}</dd><dd class="n">${esc(n)}</dd></div>`).join('')}</dl>`;
}
function modelsTable(a) {
  const missing = STORM_MODELS.filter(m => !a.models.some(x => x.id === m.id));
  return `<table class="storm-models">
    <thead><tr><th scope="col">Model</th><th scope="col">Score</th><th scope="col">Peak</th><th scope="col">Energy</th><th scope="col">Thunder</th></tr></thead>
    <tbody>${a.models.map(m => `<tr><th scope="row">${esc(m.name)}<small>${esc(m.from)}</small></th><td class="num">${m.score}</td><td>${m.peak && m.score >= 15 ? esc(timeShort(m.peak, a.offset)) : '–'}</td><td class="num">${m.cape != null ? Math.round(m.cape) : '–'}</td><td>${m.thunder ? 'Yes' : 'No'}</td></tr>`).join('')}
    ${missing.map(m => `<tr class="off"><th scope="row">${esc(m.name)}<small>${esc(m.from)}</small></th><td colspan="4">No answer this time</td></tr>`).join('')}</tbody>
  </table>`;
}
function confText(a) {
  if (!a.conf) return '';
  const { showing, of, level } = a.conf;
  const lead = showing === of ? `All ${of} models show storms here.` : showing <= 1 ? `Only ${a.models.filter(m => m.score >= Math.max(30, 0.6 * a.score)).map(m => m.name)[0] || 'one model'} shows strong storms.` : `${showing} of ${of} models show storms here.`;
  return `${lead} ${level === 'high' ? 'Confidence is good for the area.' : level === 'medium' ? 'Worth watching. Check again tomorrow morning.' : 'Treat it as a long shot until the others agree.'}`;
}
function standText(a) {
  const g = a.ing || {};
  const out = [];
  if (g.moveTo != null && g.moveKmh != null) out.push(`Cells drift ${COMPASS_NAME[compass16(g.moveTo)] || ''} at about ${Math.round(g.moveKmh / 5) * 5} km/h.`);
  if (a.tags.includes('sunset')) out.push('For towers lit by the low sun, keep the storms to your east with the sun behind you.');
  if (a.tags.includes('night')) out.push('For lightning after dark, shoot from well back and stay by the car.');
  return out.join(' ');
}
function leaveText(a) {
  if (!a.driveMin) return 'Set your home under You to see drive times.';
  const raw = a.tags.includes('sunset') && a.sun ? Math.max(a.win?.from || 0, a.sun.sunset - 1.5 * 3600) : a.win?.from;
  const target = raw ? Math.floor(raw / 1800) * 1800 : null;
  const leave = target ? Math.floor((target - (a.driveMin + 30) * 60) / 300) * 300 : null;
  return `About ${hm(a.driveMin)} from home to ${a.town}, by a rough road estimate.${leave && leave > Date.now() / 1000 ? ` Leave by ${fmtTime(leave, a.offset)} to be set up for ${timeShort(target, a.offset)}.` : ''}`;
}
export function openStormArea(id) {
  const d = storms?.days[ui.stormDay ?? 0];
  const a = d?.areas.find(x => x.id === id);
  if (!a) return;
  const best = a.win ? `Best window <b>${esc(winText(a))}</b>.` : '';
  openSheet(`
    <p class="eyebrow">${esc(dayName(d, ui.stormDay))}</p>
    <div class="storm-area-head">
      <div><h2 class="bf-name">${esc(a.name)}</h2><p class="bf-when">${esc(a.label)}. Around ${esc(a.near.join(', '))}.</p></div>
      <div class="sa-score"><b class="num ${tone(a.score)}">${a.score}</b><small>Storm score</small></div>
    </div>
    ${chart(a)}
    ${(() => { const tr = stormTrend(d.ymd, a.id, a.score); return tr ? `<p class="small muted st-trend">${esc(tr.text)}${tr.flat ? ` (${tr.from} then, ${a.score} now)` : ''}. ${tr.flat ? 'The models have held their line.' : tr.d > 0 ? 'The models are warming to it.' : 'The models are backing off.'}</p>` : ''; })()}
    <p>${best} ${a.tags.includes('night') ? 'The lightning keeps going after dark.' : a.tags.includes('sunset') ? 'Storms are going at sunset.' : a.score >= 25 ? 'Mostly a daytime storm day.' : ''}</p>
    <h3 class="sec">Where to stand</h3>
    <p>${esc(standText(a)) || 'No clear storm movement.'}</p>
    ${lightText(a) ? `<h3 class="sec">Storm light</h3><p>${esc(lightText(a))}</p>` : ''}
    <h3 class="sec">Why it scores ${a.score}</h3>
    ${ingredients(a)}
    <p class="small muted">At ${esc(a.town)}, ${a.peak ? esc(fmtTime(a.peak, a.offset)) : 'the peak'}, averaged across the models.</p>
    <h3 class="sec">Model by model</h3>
    <p>${esc(confText(a))}</p>
    ${modelsTable(a)}
    <h3 class="sec">Getting there</h3>
    <p>${esc(leaveText(a))}</p>
    <div class="row">
      <a class="btn primary" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&destination=${a.lat},${a.lon}">Directions to ${esc(a.town)}</a>
      <button class="btn" data-stormradar>Radar</button>
    </div>
    <div class="row"><a class="btn ghost" target="_blank" rel="noopener" href="https://www.bom.gov.au/vic/warnings/">Bureau warnings for Victoria</a></div>
    <p class="small muted">If you can hear thunder, you're close enough to be struck. Keep your distance from the storm core.</p>
  `);
  const r = document.querySelector('[data-stormradar]');
  if (r) r.onclick = () => openNow({ kind: 'search', name: a.town, lat: a.lat, lon: a.lon });
}

export function wireStormsView(v, { rerender }) {
  v.querySelectorAll('[data-stormday]').forEach(b => b.onclick = () => { ui.stormDay = +b.dataset.stormday; rerender(); });
  v.querySelectorAll('[data-stormarea]').forEach(b => b.onclick = () => openStormArea(b.dataset.stormarea));
  v.querySelectorAll('[data-stormrefresh],[data-stormretry]').forEach(b => b.onclick = () => { b.disabled = true; ensureStorms(true).catch(() => {}).finally(rerender); });
  // 8.24: chase mode, and BOM's thunderstorm warnings at the top
  const ch = v.querySelector('#stormChase');
  if (ch) ch.onclick = () => import('./chase.js?v=8.25').then(m => m.openChase({ steer: storms?.days[0]?.areas }));
  const bomBox = v.querySelector('#stormBom');
  if (bomBox) import('./chase.js?v=8.25').then(m => m.fetchWarnings().then(w => { if (bomBox.isConnected) bomBox.innerHTML = m.warningsHtml(w); })).catch(() => {});
  const live = v.querySelector('#stormLive');
  if (live) import('./stormradar.js?v=8.25').then(m => m.liveStorms(live, { steer: storms?.days[0]?.areas })).catch(() => { live.hidden = true; });
  if (!storms && !lastError) ensureStorms().catch(() => {}).finally(() => { if (ui.weekType === 'storms') rerender(); });
}
