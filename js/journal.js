// Tidelight 8.17: past shoots. Look back at what the sky was doing on shoots you've been to, and put an
// upcoming session side by side with one of them before you decide to go.
import { cap, esc, fmtTime, compass } from './util.js?v=8.23';
import { $, $$, S, allEvents, closeSheet, ensureForecasts, eventIndex, openSheet } from './core.js?v=8.23';
import { forecastOf, isRated, ratedS10 } from './records.js?v=8.23';
import { RATING_TAGS } from './scoring.js?v=8.23';
import { TYPE_NAME, sceneOfEvent } from './forecast.js?v=8.23';
import { coverUrl } from './photos.js?v=8.23';

const DAY = 86400;
const when = p => new Date((p.t + (p.offset || 0)) * 1000).toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const shortWhen = p => new Date((p.t + (p.offset || 0)) * 1000).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const moonAt = t => { try { return Math.round(window.SunCalc.getMoonIllumination(new Date(t * 1000)).fraction * 100); } catch { return null; } };
const tagNames = p => (p.tags || []).map(t => Object.values(RATING_TAGS).flat().find(([k]) => k === t)?.[1]).filter(Boolean);

// What the sky was doing on a past shoot: the recorded weather if it's been fetched, otherwise the last forecast.
export function conditionsOf(p) {
  const a = p.actual && !p.actual.error ? p.actual : null;
  if (a?.fc) return { c: a.fc, src: 'recorded', score: a.score };
  const f = p.last?.fc || forecastOf(p);
  return f ? { c: f, src: 'forecast', score: p.last?.score ?? p.score } : null;
}
export function pastShoots() {
  const now = Date.now() / 1000;
  return S().plans.filter(p => p.t && p.t < now - 3600 && p.rating !== 'skipped' && !['seas', 'storms'].includes(p.type))
    .sort((a, b) => b.t - a.t);
}

/* ---------- how alike two skies are ---------- */
// Cloud by layer matters most, then rain, then wind. 100 means the same sky.
function likeness(a, b) {
  if (!a || !b) return null;
  const d = (k, scale, w) => (a[k] == null || b[k] == null ? null : w * Math.min(1, Math.abs(a[k] - b[k]) / scale));
  const W = { low: 3, mid: 2, high: 2, precip: 1.5, wind: 0.8, tidePos: 1.2 }, S_ = { low: 60, mid: 60, high: 60, precip: 2, wind: 30, tidePos: 60 };
  let got = 0, wsum = 0;
  for (const k in W) { const x = d(k, S_[k], W[k]); if (x != null) { got += x; wsum += W[k]; } }
  if (wsum < 5) return null;   // need at least the three cloud layers
  return Math.round(100 * (1 - got / wsum));
}
const sameKind = (a, b) => a === b || (['sunrise', 'sunset'].includes(a) && ['sunrise', 'sunset'].includes(b));
export function similarShoots(e, n = 3) {
  const now = conditionsNow(e);
  return pastShoots().filter(p => isRated(p) && sameKind(p.type, e.type)).map(p => {
    const k = conditionsOf(p); let sim = likeness(now, k?.c);
    if (sim == null) return null;
    if (p.spotId === e.spot.id) sim = Math.min(100, sim + 4);   // the same place counts for a little
    return { p, sim };
  }).filter(x => x && x.sim >= 55).sort((a, b) => b.sim - a.sim).slice(0, n);
}
function conditionsNow(e) {
  const h = e.hour || {};
  const t = e.tide;
  return { low: h.low, mid: h.mid, high: h.high, precip: h.precip ?? 0, wind: h.wind, wdir: h.wdir, vis: h.vis != null ? h.vis / 1000 : null, pp: h.pp, wave: h.wave ?? null,
    tidePos: t ? Math.round(t.pos * 100) : null, tideH: t?.height != null ? Math.round(t.height * 100) / 100 : null, tideUp: t?.rising ?? null };
}

/* ---------- the rows both screens use ---------- */
const ROWS = [
  ['score', 'Tidelight score', v => `${v}`],
  ['low', 'Low cloud', v => `${v}%`, 25], ['mid', 'Mid cloud', v => `${v}%`, 25], ['high', 'High cloud', v => `${v}%`, 25],
  ['precip', 'Rain', v => `${v} mm`, 0.5], ['wind', 'Wind', (v, c) => `${Math.round(v)} km/h${c.wdir != null ? ` ${compass(c.wdir)}` : ''}`, 12],
  ['tidePos', 'Tide', (v, c) => `${c.tideH != null ? `${c.tideH.toFixed(1)} m, ` : ''}${v < 20 ? 'low' : v > 80 ? 'high' : `${v}% of range`}${c.tideUp != null ? `, ${c.tideUp ? 'rising' : 'falling'}` : ''}`, 30],
  ['wave', 'Waves', v => `${v.toFixed(1)} m`, 0.8],
  ['vis', 'Visibility', v => `${Math.round(v)} km`, 10], ['rh', 'Humidity', v => `${Math.round(v)}%`, 20], ['moon', 'Moon', v => `${v}% lit`, 30],
];
const val = (c, k, fmt) => (c?.[k] == null ? '–' : fmt(Math.round(c[k] * 10) / 10, c));
function cloudBar(c) {
  return `<span class="jr-bars" aria-hidden="true">${['low', 'mid', 'high'].map(k => `<i class="${k}" style="--v:${Math.max(4, c?.[k] ?? 0)}%"></i>`).join('')}</span>`;
}

/* ---------- the list ---------- */
let filt = { spot: 'all', kind: 'all', best: false };
export function openJournal() {
  const all = pastShoots();
  const spots = [...new Map(all.map(p => [p.spotId || p.spotName, p.spotName])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const list = all.filter(p => (filt.spot === 'all' || (p.spotId || p.spotName) === filt.spot)
    && (filt.kind === 'all' || p.type === filt.kind)
    && (!filt.best || (isRated(p) && ratedS10(p) >= 7)));
  openSheet(`
    <h2 class="bf-name">Past shoots</h2>
    <p class="small muted">What the sky was doing on each shoot you've been to. Tap one for the full conditions, or to put it next to an upcoming session.</p>
    <div class="jr-filters">
      <label class="jr-spot"><span class="sr-only">Spot</span><select id="jrSpot"><option value="all">All spots</option>${spots.map(([id, name]) => `<option value="${esc(id)}"${filt.spot === id ? ' selected' : ''}>${esc(name)}</option>`).join('')}</select></label>
      <div class="chips" role="group" aria-label="Session">${[['all', 'All'], ['sunrise', 'Sunrise'], ['sunset', 'Sunset'], ['night', 'Night']].map(([k, t]) => `<button class="chip${filt.kind === k ? ' on' : ''}" data-jkind="${k}" aria-pressed="${filt.kind === k}">${t}</button>`).join('')}
        <button class="chip${filt.best ? ' on' : ''}" data-jbest aria-pressed="${filt.best}">Rated 7+</button></div>
    </div>
    ${list.length ? `<div class="jr-list">${list.slice(0, 80).map(p => {
      const k = conditionsOf(p), s10 = isRated(p) ? ratedS10(p) : null;
      return `<button class="jr-row" data-jopen="${p.id}">
        <span class="jr-name">${esc(p.spotName)}<small>${esc(TYPE_NAME[p.type] || cap(p.type))}, ${esc(when(p))}</small></span>
        ${cloudBar(k?.c)}
        <span class="jr-score num" title="Tidelight score">${k?.score ?? p.score ?? '–'}</span>
        <span class="jr-you num${s10 == null ? ' none' : ''}" title="Your rating">${s10 != null ? `${s10}/10` : 'Not rated'}</span>
      </button>`;
    }).join('')}</div>
    <p class="small muted">Bars are low, mid and high cloud at the time. The middle number is Tidelight's score, then your rating.</p>`
    : `<p class="muted">${all.length ? 'No shoots match these filters.' : 'No past shoots yet. Plan a session, or log one you shot, and it shows up here afterwards.'}</p>`}`);
  $('#jrSpot').onchange = ev => { filt.spot = ev.target.value; openJournal(); };
  $$('[data-jkind]').forEach(b => b.onclick = () => { filt.kind = b.dataset.jkind; openJournal(); });
  $('[data-jbest]').onclick = () => { filt.best = !filt.best; openJournal(); };
  $$('[data-jopen]').forEach(b => b.onclick = () => openShoot(b.dataset.jopen));
}

/* ---------- one shoot ---------- */
export function openShoot(id) {
  const p = S().plans.find(x => x.id === id);
  if (!p) return;
  const k = conditionsOf(p), c = { ...(k?.c || {}), score: k?.score ?? p.score, moon: moonAt(p.t) };
  const s10 = isRated(p) ? ratedS10(p) : null, tags = tagNames(p);
  const sp = S().spots.find(s => s.id === p.spotId);
  const img = (sp && coverUrl(sp)) || sceneOfEvent({ spot: sp || { name: p.spotName }, type: p.type, topHunt: p.hunt });
  openSheet(`
    ${img ? `<div class="jr-hero" style="background-image:url('${esc(img)}')"></div>` : ''}
    <p class="eyebrow">${esc(when(p))} · ${esc(TYPE_NAME[p.type] || cap(p.type))} ${fmtTime(p.t, p.offset)}</p>
    <h2 class="bf-name">${esc(p.spotName)}</h2>
    <div class="rec-scores" style="--n:2"><div><b class="num">${c.score ?? '–'}</b><span>Tidelight score</span></div><div class="you"><b class="num">${s10 ?? '–'}</b><span>${s10 != null ? 'Your rating /10' : 'Not rated yet'}</span></div></div>
    ${tags.length ? `<p class="jr-tags">${tags.map(t => `<span class="chip on">${esc(t)}</span>`).join('')}</p>` : ''}
    ${p.note ? `<p class="jr-note">${esc(p.note)}</p>` : ''}
    <h3 class="sec">The sky at ${fmtTime(p.t, p.offset)}</h3>
    <table class="rec-table jr-table">${ROWS.filter(([key]) => key !== 'score' && !(['tidePos', 'wave'].includes(key) && c[key] == null)).map(([key, label, fmt]) => `<tr><td>${label}</td><td>${esc(val(c, key, fmt))}</td></tr>`).join('')}</table>
    <p class="small muted">${k?.src === 'recorded' ? 'From the weather records for this spot, fetched after the shoot.' : 'From the last forecast before the shoot. The recorded weather is added a few hours afterwards, when you\'re online.'}</p>
    <div class="sheet-actions"><div class="row">
      <button class="btn primary" id="jrCompare">Compare with an upcoming session</button>
      <button class="btn" id="jrBack">All past shoots</button>
    </div></div>`);
  $('#jrBack').onclick = openJournal;
  $('#jrCompare').onclick = () => pickUpcoming(p);
}

/* ---------- choose what to compare with ---------- */
async function pickUpcoming(p) {
  openSheet(`<h2 class="bf-name">Compare with…</h2><p class="small muted">Loading the coming sessions…</p>`);
  await ensureForecasts();
  const now = Date.now() / 1000;
  const evs = allEvents().filter(e => e.t > now && e.t < now + 8 * DAY && sameKind(e.type, p.type));
  const then = conditionsOf(p)?.c;
  const ranked = evs.map(e => ({ e, sim: likeness(conditionsNow(e), then) ?? 0, same: e.spot.id === p.spotId }))
    .sort((a, b) => (b.same - a.same) || (a.e.t - b.e.t)).slice(0, 14);
  const body = $('#sheetBody'); if (!body) return;
  body.innerHTML = `<h2 class="bf-name">Compare with…</h2>
    <p class="small muted">Coming ${esc(p.type === 'sunrise' || p.type === 'sunset' ? 'sunrises and sunsets' : `${p.type} sessions`)}, ${esc(p.spotName)} first. The percentage is how alike the sky looks to this shoot.</p>
    ${ranked.length ? `<div class="jr-list">${ranked.map(({ e, sim }) => `<button class="jr-row" data-jcmp="${esc(e.key)}">
      <span class="jr-name">${esc(e.spot.name)}<small>${esc(TYPE_NAME[e.type] || cap(e.type))}, ${esc(new Date((e.t + e.offset) * 1000).toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }))}</small></span>
      ${cloudBar(conditionsNow(e))}<span class="jr-score num">${e.score}</span><span class="jr-sim num">${sim}% alike</span></button>`).join('')}</div>`
      : '<p class="muted">No matching sessions in the coming week.</p>'}
    <button class="btn" id="jrBack2">Back</button>`;
  $('#jrBack2').onclick = () => openShoot(p.id);
  $$('[data-jcmp]', body).forEach(b => b.onclick = () => openCompare(p.id, b.dataset.jcmp));
}

/* ---------- side by side ---------- */
export function openCompare(id, key, back = null) {
  const p = S().plans.find(x => x.id === id), e = eventIndex.get(key);
  if (!p || !e) return;
  const k = conditionsOf(p), a = { ...(k?.c || {}), score: k?.score ?? p.score, moon: moonAt(p.t) };
  const b = { ...conditionsNow(e), rh: e.hour?.rh, score: e.score, moon: moonAt(e.t) };
  const s10 = isRated(p) ? ratedS10(p) : null, sim = likeness(b, k?.c);
  const diffs = ROWS.filter(([key, , , big]) => big && a[key] != null && b[key] != null && key !== 'moon' && Math.abs(b[key] - a[key]) >= big)
    .map(([key, label]) => key === 'tidePos' ? (b[key] > a[key] ? 'a higher tide' : 'a lower tide') : key === 'wave' ? (b[key] > a[key] ? 'bigger waves' : 'smaller waves')
      : `${b[key] > a[key] ? 'more' : 'less'} ${label.toLowerCase()}`);
  const summary = sim == null ? '' : sim >= 80 ? `A very similar sky to this shoot${diffs.length ? `, with ${diffs.slice(0, 2).join(' and ')}` : ''}.`
    : sim >= 60 ? `Fairly similar to this shoot. The main differences are ${diffs.slice(0, 2).join(' and ') || 'small'}.`
    : `Quite a different sky from this shoot${diffs.length ? `: ${diffs.slice(0, 2).join(' and ')}` : ''}.`;
  openSheet(`
    <h2 class="bf-name">Side by side</h2>
    <p class="jr-lede">${esc(p.spotName)}, ${esc(shortWhen(p))}${s10 != null ? `, which you rated <b>${s10}/10</b>` : ''}. Next to ${esc(e.spot.name)}, ${esc(new Date((e.t + e.offset) * 1000).toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC' }))}.</p>
    ${summary ? `<div class="rec-verdict ${sim >= 70 ? 'ok' : ''}"><h4>${sim}% alike</h4><p>${esc(summary)}</p></div>` : ''}
    <table class="rec-table jr-cmp">
      <tr><th></th><th>Then<small>${esc(shortWhen(p))}</small></th><th>Coming<small>${esc(new Date((e.t + e.offset) * 1000).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', timeZone: 'UTC' }))}</small></th></tr>
      ${ROWS.filter(([key]) => !(['tidePos', 'wave'].includes(key) && a[key] == null && b[key] == null)).map(([key, label, fmt, big]) => {
        const off = big && a[key] != null && b[key] != null && Math.abs(b[key] - a[key]) >= big;
        return `<tr><td>${label}</td><td>${esc(val(a, key, fmt))}</td><td class="${off ? 'off' : ''}">${esc(val(b, key, fmt))}</td></tr>`;
      }).join('')}
    </table>
    <p class="small muted">"Then" is ${k?.src === 'recorded' ? 'the recorded weather' : 'the last forecast before the shoot'}. "Coming" is the forecast now, so it can still change. Highlighted rows differ a lot.</p>
    <div class="sheet-actions"><div class="row">
      <button class="btn primary" id="jrOpenEv">Open the briefing</button>
      <button class="btn" id="jrShoot">This past shoot</button>
    </div></div>`);
  $('#jrOpenEv').onclick = () => { closeSheet(); import('./event.js?v=8.23').then(m => m.openEvent(key)); };
  $('#jrShoot').onclick = () => (back ? back() : openShoot(p.id));
}

/* ---------- in the briefing: past shoots under a similar sky ---------- */
export function fillSimilar(e, sect) {
  const box = sect?.querySelector('.jr-in');
  if (!box) return;
  const list = similarShoots(e, 3);
  if (!list.length) { sect.remove(); return; }
  sect.hidden = false;
  box.innerHTML = `<div class="jr-list">${list.map(({ p, sim }) => `<button class="jr-row" data-jsim="${p.id}">
      <span class="jr-name">${esc(p.spotName)}<small>${esc(TYPE_NAME[p.type] || cap(p.type))}, ${esc(shortWhen(p))}</small></span>
      ${cloudBar(conditionsOf(p)?.c)}<span class="jr-you num">${ratedS10(p)}/10</span><span class="jr-sim num">${sim}% alike</span></button>`).join('')}</div>
    <p class="small muted">Shoots you've rated under a similar sky. Tap one to see them side by side. <button class="link-btn" id="jrAll">All past shoots</button></p>`;
  $$('[data-jsim]', box).forEach(b => b.onclick = () => openCompare(b.dataset.jsim, e.key, () => import('./event.js?v=8.23').then(m => m.openEvent(e.key))));
  $('#jrAll', box).onclick = openJournal;
}
