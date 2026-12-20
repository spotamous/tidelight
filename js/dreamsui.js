// Tidelight 8.23: dream conditions on screen. The editor (on a spot), the dream cards at the top of the
// forecast, the dream briefing, and the Dream badge on sessions. The checking is in dreams.js.
import { esc, fmtTime, fmtDay, toast, uid } from './util.js?v=8.24';
import { $, $$, S, openSheet, closeSheet, forecasts, eventIndex } from './core.js?v=8.24';
import { update } from './storage.js?v=8.24';
import { CONDS, COND_GROUPS, DIRS, MONTHS, WHEN, condText, dreamsFor, missLine, resText, STATUS_RANK } from './dreams.js?v=8.24';

const STAR = '<svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true"><path d="M12 2.5l2.7 6.3 6.8.6-5.2 4.5 1.6 6.7L12 17l-5.9 3.6 1.6-6.7-5.2-4.5 6.8-.6z"/></svg>';
const TICK = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
const CROSS = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
const QMARK = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14"/><circle cx="12" cy="17.5" r=".6" fill="currentColor"/></svg>';
const cap1 = t => t.charAt(0).toUpperCase() + t.slice(1);
export const STATUS_WORD = { match: 'Dream match', possible: 'Possible dream', near: 'Near miss' };

/* ---------- this week's dreams, worked out once per forecast ---------- */
let memo = { at: 0, list: [] };
export function weekDreams() {
  const st = S();
  if (!st.spots.some(s => s.dreams?.length)) return [];
  const sig = st.spots.map(s => `${s.id}:${JSON.stringify(s.dreams || [])}:${forecasts[s.id]?.hours?.[0]?.t ?? ''}`).join('|');
  if (memo.sig === sig && Date.now() - memo.at < 10 * 60e3) return memo.list;
  memo = { sig, at: Date.now(), list: dreamsFor(st.spots, forecasts) };
  return memo.list;
}
// The sessions a matched dream sits on get e.dream, so they rank first and wear the badge.
export function tagDreams(evs) {
  const list = weekDreams().filter(m => m.status !== 'near');
  for (const e of evs) {
    delete e.dream;
    for (const m of list) {
      if (m.spot.id !== e.spot.id) continue;
      const hit = m.parts.some(p => p.when === e.type && (p.when === 'sunrise' || p.when === 'sunset' ? Math.abs(p.t - e.t) < 1800 : Math.abs((e.dayT ?? e.t) - p.win[0]) < 6 * 3600));
      if (hit && (!e.dream || STATUS_RANK[m.status] > STATUS_RANK[e.dream.status])) e.dream = { key: m.key, status: m.status, name: m.dream.name };
    }
  }
  return evs;
}
export const dreamRank = e => (e.dream ? STATUS_RANK[e.dream.status] : 0);
export const dreamBadge = e => (e.dream ? `<span class="dr-badge ${e.dream.status}">${STAR}${esc(STATUS_WORD[e.dream.status])}</span>` : '');

/* ---------- the cards at the top of the forecast ---------- */
const whenLine = m => `${fmtDay(m.t, m.offset)} · ${esc(m.spot.name)}`;
function chips(m, max = 5) {
  const seen = new Set(), rs = m.parts.flatMap(p => p.res.filter(r => r.must)).filter(r => { const k = resText(r); return !seen.has(k) && seen.add(k); }).slice(0, max);
  return rs.map(r => `<span class="dr-chip ${r.ok ? 'ok' : r.ok == null ? 'unk' : 'no'}">${r.ok ? TICK : r.ok == null ? QMARK : CROSS}${esc(cap1(resText(r)))}</span>`).join('');
}
export function dreamBanner() {
  const list = weekDreams();
  if (!list.length) return '';
  const top = list.filter(m => m.status !== 'near').slice(0, 2), near = list.filter(m => m.status === 'near').slice(0, top.length ? 1 : 2);
  return `<section class="dr-slot" aria-label="Dream conditions">${[...top, ...near].map(m => `
    <button class="dr-card ${m.status}" data-dream="${esc(m.key)}">
      <span class="dr-top"><span class="dr-kind">${m.status === 'near' ? '' : STAR}${esc(STATUS_WORD[m.status])}</span><span class="dr-where">${whenLine(m)}</span></span>
      <span class="dr-name">${esc(m.dream.name)}${m.status === 'near' ? ', nearly' : ''}</span>
      <span class="dr-chips">${chips(m)}</span>
      <span class="dr-foot">${esc(footText(m))}<b>Open ›</b></span>
    </button>`).join('')}</section>`;
}
function footText(m) {
  if (m.status === 'near') return missLine(m) + '.';
  const ag = m.agree ? ` ${m.agree.ok} of ${m.agree.n} models agree on the cloud.` : '';
  if (m.status === 'possible') return m.t > Date.now() / 1000 + 4 * 86400 ? `All the musts, but it's ${Math.round((m.t - Date.now() / 1000) / 86400)} days out.` : `All the musts, but the models don't agree yet.${ag}`;
  return `All ${m.parts.reduce((s, p) => s + p.res.filter(r => r.must).length, 0)} musts.${ag}`;
}
export function wireDreams(root) { $$('[data-dream]', root).forEach(b => b.onclick = () => openDream(b.dataset.dream)); }

/* ---------- one dream's briefing ---------- */
export function openDream(key) {
  const m = weekDreams().find(x => x.key === key);
  if (!m) { toast('That dream has moved on. The forecast has changed.'); return; }
  const lead = { match: 'Everything you set as a must lines up.', possible: m.t > Date.now() / 1000 + 4 * 86400 ? 'Everything lines up, but it\'s far enough out to change. Tidelight will alert you when it firms up.' : 'Everything lines up in the main forecast, but the weather models don\'t agree yet. Check again closer to the time.', near: 'All but one must lines up. Worth watching.' }[m.status];
  const parts = m.parts.map(p => `
    <div class="dr-part">
      <div class="dr-part-head"><span class="dr-when ${p.when}">${esc(WHEN[p.when])}</span><b>${p.win[0] === p.win[1] ? fmtTime(p.t, m.offset) : `Best around ${fmtTime(p.t, m.offset)}`}</b></div>
      ${p.res.map(r => `<div class="dr-row ${r.ok ? 'ok' : r.ok == null ? 'unk' : 'no'}"><i>${r.ok ? TICK : r.ok == null ? QMARK : CROSS}</i><span>${esc(CONDS[r.c.k].label)}${r.must ? '' : ' <small>nice</small>'}<small>Wanted: ${esc(condText(r.c).replace(CONDS[r.c.k].label, '').replace(/^[: ]+/, '') || 'yes')}</small></span><b>${esc(String(r.v))}</b></div>`).join('')}
    </div>`).join('<div class="dr-then">Then</div>');
  const ev = (() => { const p = m.parts[0]; for (const e of eventIndex.values()) if (e.spot.id === m.spot.id && e.type === p.when && Math.abs((p.when === 'night' || p.when === 'day' ? (e.dayT ?? e.t) - p.win[0] : e.t - p.t)) < (p.when === 'night' || p.when === 'day' ? 6 * 3600 : 1800)) return e; return null; })();
  openSheet(`
    <p class="eyebrow dr-eyebrow ${m.status}">${m.status === 'near' ? '' : STAR}${esc(STATUS_WORD[m.status])} · ${esc(fmtDay(m.t, m.offset))}</p>
    <h2 class="bf-name">${esc(m.dream.name)}</h2>
    <p class="bf-when">${esc(m.spot.name)}. ${esc(lead)}</p>
    ${m.agree ? `<p class="bf-note conf-${m.agree.ok === m.agree.n ? 'high' : m.agree.ok / m.agree.n >= 0.6 ? 'medium' : 'low'}">${m.agree.ok} of ${m.agree.n} weather models agree on the cloud.</p>` : ''}
    <div class="dr-parts">${parts}</div>
    ${m.extras.n ? `<p class="small muted">${m.extras.ok} of ${m.extras.n} nice-to-haves line up too.</p>` : ''}
    <div class="row">
      ${ev ? `<button class="btn primary" id="drSession">Open the ${esc(WHEN[m.parts[0].when].toLowerCase())} briefing</button>` : ''}
      <button class="btn" id="drEdit">Edit dream</button>
    </div>
    <p class="small muted">A dream match ranks above the colour score, which still shows on the session. The score measures colour. The dream is your own idea of a great shot.</p>`);
  if (ev) $('#drSession').onclick = () => import('./event.js?v=8.24').then(x => x.openEvent(ev.key));
  $('#drEdit').onclick = () => openDreamEditor(m.spot.id, m.dream.id, () => openDream(key));
}

/* ---------- on a spot: its dreams ---------- */
export function dreamSpotSection(spot) {
  const ds = spot.dreams || [];
  const list = weekDreams().filter(m => m.spot.id === spot.id);
  return `<h3 class="sec">Dream conditions</h3>
    ${ds.length ? `<div class="dr-list">${ds.map(d => {
      const next = list.find(m => m.dream.id === d.id && m.status !== 'near'), near = list.find(m => m.dream.id === d.id && m.status === 'near');
      return `<button class="dr-spotrow" data-dredit="${esc(d.id)}"><span class="dr-ic ${next ? next.status : ''}">${STAR}</span><span class="dr-sr-text"><b>${esc(d.name)}</b><small>${esc(d.parts.map(p => WHEN[p.when]).join(', then '))}${d.alert === false ? ', no alerts' : ''}</small><small class="dr-sr-next ${next ? next.status : ''}">${next ? `${esc(STATUS_WORD[next.status])} ${esc(fmtDay(next.t, next.offset))}` : near ? `Near miss ${esc(fmtDay(near.t, near.offset))}` : 'Not this week'}</small></span><span class="dr-sr-go" aria-hidden="true">›</span></button>`;
    }).join('')}</div>` : '<p class="small muted">What makes this spot special? Set the conditions for your dream shot here, and Tidelight tells you when they line up, whatever the colour score says.</p>'}
    <button class="btn dr-add" id="drAdd">+ Add a dream</button>`;
}
export function wireDreamSpot(spot, back) {
  const a = $('#drAdd'); if (a) a.onclick = () => openDreamEditor(spot.id, null, back);
  $$('[data-dredit]').forEach(b => b.onclick = () => openDreamEditor(spot.id, b.dataset.dredit, back));
}

/* ---------- the editor ---------- */
const IDEAS = [
  { name: 'Monster seas', parts: [{ when: 'sunset', conds: [{ k: 'waves', op: 'min', v: 3.5 }, { k: 'waveDir', v: ['SW', 'SSW', 'S'] }, { k: 'period', op: 'min', v: 13, must: false }, { k: 'wind', op: 'max', v: 25, must: false }] }] },
  { name: 'Golden mist, then the Milky Way', parts: [{ when: 'sunset', conds: [{ k: 'total', op: 'max', v: 20 }, { k: 'rh', op: 'min', v: 80 }, { k: 'wind', op: 'max', v: 15, must: false }] }, { when: 'night', conds: [{ k: 'core', op: 'min', v: 10 }, { k: 'moon', v: 'dark' }, { k: 'total', op: 'max', v: 20 }] }] },
  { name: 'Fresh snow at sunrise', parts: [{ when: 'sunrise', conds: [{ k: 'snowNew', op: 'min', v: 5 }, { k: 'low', op: 'max', v: 30 }, { k: 'high', op: 'min', v: 20, must: false }] }] },
  { name: 'Valley fog', parts: [{ when: 'sunrise', conds: [{ k: 'fog', op: 'min', v: 65 }, { k: 'high', op: 'min', v: 20, must: false }] }] },
  { name: 'Calm reflections', parts: [{ when: 'sunrise', conds: [{ k: 'wind', op: 'max', v: 6 }, { k: 'high', op: 'min', v: 30 }, { k: 'low', op: 'max', v: 30, must: false }] }] },
  { name: 'Aurora over the sea', parts: [{ when: 'night', conds: [{ k: 'aurora' }, { k: 'total', op: 'max', v: 30 }, { k: 'moon', v: 'dark', must: false }] }] },
];
let draft = null, picking = null, spotRef = null, backFn = null;
const clone = o => JSON.parse(JSON.stringify(o));
const newCond = k => ({ k, ...clone(CONDS[k].def), must: true });

export function openDreamEditor(spotId, dreamId, back) {
  const sp = S().spots.find(s => s.id === spotId);
  if (!sp) return;
  spotRef = sp; backFn = back || closeSheet; picking = null;
  const old = (sp.dreams || []).find(d => d.id === dreamId);
  draft = old ? clone(old) : { id: uid(), name: '', alert: true, parts: [{ when: 'sunset', conds: [] }], isNew: true };
  openSheet(`<p class="eyebrow">${esc(sp.name)}</p><h2 class="bf-name">${old ? 'Edit dream' : 'A new dream'}</h2><div id="drEd"></div>`);
  draw();
}
function condEditor(c, pi, ci) {
  const d = CONDS[c.k], id = `${pi}:${ci}`;
  if (d.kind === 'num') return `${d.ops.length > 1 ? `<select data-op="${id}" aria-label="${esc(d.label)}: at most or at least">${d.ops.map(o => `<option value="${o}" ${c.op === o ? 'selected' : ''}>${o === 'min' ? 'At least' : 'At most'}</option>`).join('')}</select>` : `<span class="dr-op">${d.ops[0] === 'min' ? 'At least' : 'At most'}</span>`}
    <input type="number" inputmode="decimal" data-v="${id}" value="${c.v}" min="${d.min}" max="${d.max}" step="${d.step}" aria-label="${esc(d.label)} value"><span class="dr-unit">${esc(d.unit)}</span>`;
  if (d.kind === 'pick') return `<select data-v="${id}" aria-label="${esc(d.label)}">${Object.entries(d.options).map(([k, l]) => `<option value="${k}" ${c.v === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
  if (d.kind === 'dirs') return `<div class="dr-dirs" role="group" aria-label="${esc(d.label)}">${DIRS.map(x => `<button type="button" class="${(c.v || []).includes(x) ? 'on' : ''}" aria-pressed="${(c.v || []).includes(x)}" data-dir="${id}:${x}">${x}</button>`).join('')}</div>`;
  if (d.kind === 'months') return `<div class="dr-dirs months" role="group" aria-label="Months">${MONTHS.map((x, mi) => `<button type="button" class="${(c.v || []).includes(mi) ? 'on' : ''}" aria-pressed="${(c.v || []).includes(mi)}" data-month="${id}:${mi}">${x}</button>`).join('')}</div>`;
  if (d.kind === 'bearing') return `<span class="dr-op">Bearing</span><input type="number" data-v="${id}" value="${c.v}" min="0" max="359" step="1" aria-label="Bearing in degrees"><span class="dr-unit">°</span><span class="dr-op">within</span><input type="number" data-tol="${id}" value="${c.tol ?? 5}" min="1" max="30" step="1" aria-label="Tolerance in degrees"><span class="dr-unit">°</span>`;
  return '<span class="dr-op">Yes</span>';
}
function draw() {
  const box = $('#drEd');
  if (!box) return;
  const sp = spotRef;
  const avail = (pi) => COND_GROUPS.map(g => {
    const ks = Object.entries(CONDS).filter(([k, d]) => d.g === g && (!d.only || d.only.includes(draft.parts[pi].when)) && (!d.coastal || sp.coastal) && !draft.parts[pi].conds.some(c => c.k === k));
    return ks.length ? `<div class="dr-pick-g"><p>${esc(g)}</p>${ks.map(([k, d]) => `<button type="button" data-pick="${pi}:${k}">${esc(d.label)}</button>`).join('')}</div>` : '';
  }).join('');
  box.innerHTML = `
    ${draft.isNew && !draft.parts.some(p => p.conds.length) ? `<div class="dr-ideas"><p class="small muted">Start from an idea, or build your own below.</p><div>${IDEAS.map((x, i) => `<button type="button" data-idea="${i}">${esc(x.name)}</button>`).join('')}</div></div>` : ''}
    <label class="dr-namel">Name<input id="drName" value="${esc(draft.name)}" placeholder="Monster seas at sunset" maxlength="60"></label>
    ${draft.parts.map((p, pi) => `
      ${pi ? '<div class="dr-then">Then, the same day or night</div>' : ''}
      <fieldset class="dr-edpart">
        <legend>Part ${pi + 1}</legend>
        <div class="dr-whens" role="group" aria-label="When">${Object.entries(WHEN).map(([k, l]) => `<button type="button" class="${p.when === k ? 'on' : ''}" aria-pressed="${p.when === k}" data-when="${pi}:${k}">${l}</button>`).join('')}</div>
        ${p.conds.map((c, ci) => `<div class="dr-cond">
          <div class="dr-cond-head"><b>${esc(CONDS[c.k].label)}</b>
            <button type="button" class="dr-must ${c.must !== false ? 'on' : ''}" data-must="${pi}:${ci}" aria-label="${c.must !== false ? 'Must have. Tap for nice to have' : 'Nice to have. Tap for must have'}">${c.must !== false ? 'Must' : 'Nice'}</button>
            <button type="button" class="dr-x" data-rm="${pi}:${ci}" aria-label="Remove ${esc(CONDS[c.k].label)}">${CROSS}</button></div>
          <div class="dr-cond-ed">${condEditor(c, pi, ci)}</div>
        </div>`).join('')}
        ${picking === pi ? `<div class="dr-pick">${avail(pi)}<button type="button" class="link-btn" data-pickclose>Done</button></div>` : `<button type="button" class="dr-addc" data-add="${pi}">+ Add a condition</button>`}
        ${draft.parts.length > 1 ? `<button type="button" class="link-btn dr-rmpart" data-rmpart="${pi}">Remove this part</button>` : ''}
      </fieldset>`).join('')}
    ${draft.parts.length < 3 ? '<button type="button" class="btn dr-addpart" id="drAddPart">+ Add another part</button>' : ''}
    <label class="switch-row"><span><strong>Alert me when it lines up</strong><small>Up to 4 days ahead when the models agree, and word if it falls through.</small></span><input type="checkbox" id="drAlert" ${draft.alert !== false ? 'checked' : ''}></label>
    <p class="small muted">Must: it has to happen. Nice: it adds to the shot but isn't needed. A dream with one must missing shows as a near miss.</p>
    <div class="row"><button class="btn primary" id="drSave">Save dream</button>${draft.isNew ? '' : '<button class="btn ghost" id="drDel">Delete</button>'}<button class="btn ghost" id="drCancel">Cancel</button></div>`;
  wire(box);
}
const at = s => s.split(':').map((x, i) => (i < 2 ? Number(x) : x));
function wire(box) {
  const redraw = () => { const y = $('#sheetBody').scrollTop; draw(); $('#sheetBody').scrollTop = y; };
  $('#drName', box).oninput = e => { draft.name = e.target.value; };
  $('#drAlert', box).onchange = e => { draft.alert = e.target.checked; };
  $$('[data-idea]', box).forEach(b => b.onclick = () => { const x = IDEAS[+b.dataset.idea]; draft.name = draft.name || x.name; draft.parts = clone(x.parts).map(p => ({ ...p, conds: p.conds.filter(c => !CONDS[c.k].coastal || spotRef.coastal).map(c => ({ ...newCond(c.k), ...c })) })); redraw(); });
  $$('[data-when]', box).forEach(b => b.onclick = () => { const [pi, w] = b.dataset.when.split(':'); const p = draft.parts[+pi]; p.when = w; p.conds = p.conds.filter(c => !CONDS[c.k].only || CONDS[c.k].only.includes(w)); redraw(); });
  $$('[data-must]', box).forEach(b => b.onclick = () => { const [pi, ci] = at(b.dataset.must); const c = draft.parts[pi].conds[ci]; c.must = c.must === false; redraw(); });
  $$('[data-rm]', box).forEach(b => b.onclick = () => { const [pi, ci] = at(b.dataset.rm); draft.parts[pi].conds.splice(ci, 1); redraw(); });
  $$('[data-op]', box).forEach(s => s.onchange = () => { const [pi, ci] = at(s.dataset.op); draft.parts[pi].conds[ci].op = s.value; });
  $$('[data-v]', box).forEach(s => s.onchange = s.oninput = () => { const [pi, ci] = at(s.dataset.v); const c = draft.parts[pi].conds[ci]; c.v = s.type === 'number' ? (s.value === '' ? c.v : Number(s.value)) : s.value; });
  $$('[data-tol]', box).forEach(s => s.oninput = () => { const [pi, ci] = at(s.dataset.tol); draft.parts[pi].conds[ci].tol = Number(s.value) || 5; });
  $$('[data-dir]', box).forEach(b => b.onclick = () => { const [pi, ci, x] = at(b.dataset.dir); const c = draft.parts[pi].conds[ci]; c.v = c.v.includes(x) ? c.v.filter(y => y !== x) : DIRS.filter(y => y === x || c.v.includes(y)); redraw(); });
  $$('[data-month]', box).forEach(b => b.onclick = () => { const [pi, ci, x] = at(b.dataset.month); const c = draft.parts[pi].conds[ci], m = Number(x); c.v = c.v.includes(m) ? c.v.filter(y => y !== m) : [...c.v, m].sort((a, b2) => a - b2); redraw(); });
  $$('[data-add]', box).forEach(b => b.onclick = () => { picking = +b.dataset.add; redraw(); });
  $$('[data-pickclose]', box).forEach(b => b.onclick = () => { picking = null; redraw(); });
  $$('[data-pick]', box).forEach(b => b.onclick = () => { const [pi, k] = b.dataset.pick.split(':'); const c = newCond(k); if (CONDS[k].kind === 'bearing' && spotRef.facing != null && spotRef.facing !== '') c.v = Number(spotRef.facing); draft.parts[+pi].conds.push(c); picking = null; redraw(); });
  $$('[data-rmpart]', box).forEach(b => b.onclick = () => { draft.parts.splice(+b.dataset.rmpart, 1); redraw(); });
  const ap = $('#drAddPart', box); if (ap) ap.onclick = () => { const last = draft.parts[draft.parts.length - 1].when; draft.parts.push({ when: last === 'sunset' ? 'night' : last === 'sunrise' ? 'day' : last === 'day' ? 'sunset' : 'sunrise', conds: [] }); redraw(); };
  $('#drCancel', box).onclick = () => backFn();
  const del = $('#drDel', box);
  if (del) del.onclick = () => { if (!confirmDelete(del)) return; saveDream(null); toast('Dream deleted'); backFn(); };
  $('#drSave', box).onclick = () => {
    if (!draft.parts.every(p => p.conds.length)) { toast('Each part needs at least one condition.'); return; }
    if (!draft.parts.some(p => p.conds.some(c => c.must !== false))) { toast('Mark at least one condition as a must.'); return; }
    if (draft.parts.some(p => p.conds.some(c => (CONDS[c.k].kind === 'dirs' || CONDS[c.k].kind === 'months') && !c.v.length))) { toast('Pick at least one direction or month.'); return; }
    const name = draft.name.trim() || `${WHEN[draft.parts[0].when]} dream`;
    const { isNew, ...d } = draft;
    saveDream({ ...d, name });
    toast(isNew ? 'Dream saved. Tidelight will watch for it.' : 'Dream saved');
    backFn();
  };
}
// Two taps to delete: the first arms the button.
function confirmDelete(b) {
  if (b.dataset.armed) return true;
  b.dataset.armed = '1'; b.textContent = 'Tap again to delete';
  setTimeout(() => { if (b.isConnected) { delete b.dataset.armed; b.textContent = 'Delete'; } }, 3000);
  return false;
}
function saveDream(d) {
  const id = draft.id;
  update(s => {
    const sp = s.spots.find(x => x.id === spotRef.id);
    if (!sp) return;
    const list = (sp.dreams || []).filter(x => x.id !== id);
    if (d) { const i = (sp.dreams || []).findIndex(x => x.id === id); list.splice(i < 0 ? list.length : i, 0, d); }
    sp.dreams = list;
  });
  memo = { at: 0, list: [] };
}
