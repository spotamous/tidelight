// Tidelight: A session's briefing: the full detail sheet for one sunrise, sunset or night.
import { cap, esc, fmtTime, toast, compass } from './util.js?v=8.25';
import { gearFor } from './gear.js?v=8.25';
import { coverUrl } from './photos.js?v=8.25';
import { HUNT_LABEL } from './hunts.js?v=8.25';
import { currentUser } from './sync.js?v=8.25';
import { MIN_KEEPERS, personalModelSummary, tempAt } from './scoring.js?v=8.25';
const openSkyAR = (...a) => import('./skyar.js?v=8.25').then(m => m.openSkyAR(...a));   // loaded when first opened (8.12)
import { hasAI, aiBriefing, briefingContext } from './ai.js?v=8.25';
import { $, briefing, closeSheet, eventIndex, huntList, openSheet, placeTz, S, sessionName } from './core.js?v=8.25';
import { ideasFor } from './ideas.js?v=8.25';
import { avatarStack, cloudChips, commitPanel, huntPhrase, sceneOfEvent, labModel, partBar, phaseColor, runCounts, sessionWhen, skyClass, skyOf, toneDot, toneOf, whySentence } from './forecast.js?v=8.25';
import { crewGoing, crewState, goingText, openShareSheet } from './crews.js?v=8.25';
import { tideChart, wireTide } from './tools.js?v=8.25';
import { drawHere, saveHere } from './here.js?v=8.25';
import { openShareCard } from './planners.js?v=8.25';
import { addPlan } from './plans.js?v=8.25';

/* ================= event detail ================= */

const BI = {
  cal: '<path d="M7 3v3M17 3v3M4 8.5h16"/><rect x="4" y="5" width="16" height="15" rx="2.5"/>',
  plan: '<rect x="4" y="5" width="16" height="15" rx="2.5"/><path d="M7 3v3M17 3v3M8 11h8M8 15h5"/>',
  pin: '<path d="M12 21s-6.5-6.1-6.5-11.2a6.5 6.5 0 0 1 13 0C18.5 14.9 12 21 12 21z"/><circle cx="12" cy="9.8" r="2.3"/>',
  compass: '<circle cx="12" cy="12" r="8.5"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8"/>',
  cloud: '<path d="M7.5 18.5h9.8a4.2 4.2 0 0 0 .6-8.4 5.8 5.8 0 0 0-11.2-1.2A4.8 4.8 0 0 0 7.5 18.5z"/>',
  camera: '<path d="M4 8.5h3l1.8-2.5h6.4L17 8.5h3v10.5H4z"/><circle cx="12" cy="13.3" r="3.4"/>',
  share: '<path d="M12 15V3.5M7.5 8L12 3.5 16.5 8"/><path d="M5 12.5V20h14v-7.5"/>',
  idea: '<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.6 10.8c.7.5 1.1 1.3 1.1 2.2h5c0-.9.4-1.7 1.1-2.2A6 6 0 0 0 12 3z"/>',
  note: '<path d="M5 4h14v16H5z"/><path d="M8.5 8.5h7M8.5 12h7M8.5 15.5h4"/>',
  gauge: '<path d="M4 16a8 8 0 1 1 16 0"/><path d="M12 16l4-5"/>',
  drop: '<path d="M12 3.5s6 6.6 6 11a6 6 0 0 1-12 0c0-4.4 6-11 6-11z"/>',
  bag: '<rect x="4.5" y="7.5" width="15" height="12.5" rx="2.5"/><path d="M9 7.5V5.5a3 3 0 0 1 6 0v2"/>',
};
const bi = (k, sz = 18) => `<svg viewBox="0 0 24 24" width="${sz}" height="${sz}" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${BI[k]}</svg>`;
const sec = (k, t) => `<h3 class="sec bf-sec">${bi(k)}<span>${t}</span></h3>`;
export function openEvent(key) {
  const e = eventIndex.get(key);
  if (!e) return;
  const o = e.offset, h = e.hour, L = e.light;

  const tl = [{ t: e.leave, label: e.drive != null ? `Leave home (${e.drive} min drive)` : e.hike ? 'Start walking' : 'Be on location', cls: 'leave' }];
  if (e.hike && e.drive != null) tl.push({ t: e.walkStart, label: `Start the hike (${[e.spot.hikeKm ? `${Number(e.spot.hikeKm)} km` : '', e.spot.difficulty || '', `${e.hike} min`].filter(Boolean).join(', ')})`, cls: 'leave' });
  if (L.blueStart) tl.push({ t: L.blueStart, label: 'Blue hour starts' });
  if (L.blueEnd) tl.push({ t: L.blueEnd, label: 'Blue hour ends' });
  if (L.goldenStart && e.type === 'sunset') tl.push({ t: L.goldenStart, label: 'Golden hour starts' });
  if (e.timeline) tl.push(...e.timeline); else tl.push({ t: e.t, label: cap(e.type), cls: 'key' });
  if (e.access && !e.access.none) {
    if (!e.access.openStart) tl.push({ t: e.access.start, label: 'Tide access opens' });
    tl.push({ t: e.access.backBy, label: 'Be back off the rocks', cls: 'warn' });
  }
  if (L.goldenEnd && e.type === 'sunrise') tl.push({ t: L.goldenEnd, label: 'Golden hour ends' });
  if (e.tide?.low && Math.abs(e.tide.low.t - e.t) < 4 * 3600) tl.push({ t: e.tide.low.t, label: 'Low tide' });
  if (e.tide?.high && Math.abs(e.tide.high.t - e.t) < 4 * 3600) tl.push({ t: e.tide.high.t, label: 'High tide' });
  tl.sort((a, b) => a.t - b.t);

  const planned = S().plans.some(p => p.key === e.key);
  const cond = [
    ['Low cloud', `${Math.round(h.low ?? 0)}%`], ['Mid cloud', `${Math.round(h.mid ?? 0)}%`], ['High cloud', `${Math.round(h.high ?? 0)}%`],
    ['Rain chance', h.pp != null ? `${Math.round(h.pp)}%` : '–'], ['Wind', h.wind != null ? `${Math.round(h.wind)} km/h${h.wdir != null ? ` ${compass(h.wdir)}` : ''}` : '–'],
    ['Visibility', h.vis != null ? `${(h.vis / 1000).toFixed(0)} km` : '–'],
    ...(e.sky?.aod != null ? [['Smoke/haze', e.sky.aod >= 0.4 ? 'Hazy' : e.sky.aod <= 0.12 ? 'Clean air' : 'Light haze']] : []),
    ['Waves', h.wave != null ? `${h.wave.toFixed(1)} m` : '–'], ['Tide', e.tide ? `${Math.round(e.tide.pos * 100)}%` : '–'],
    ['Temp', h.temp != null ? `${Math.round(h.temp)}°C` : '–'],
    ['Dew point', h.dew != null ? `${Math.round(h.dew)}°C` : '–'], ['Humidity', h.rh != null ? `${Math.round(h.rh)}%` : '–'],
    ['Storm energy', h.cape != null ? `${Math.round(h.cape)} J/kg` : '–'],
  ];

  const huntBlock = ([k, v]) => `
      <div class="part-list">${(v.parts || []).map(p => partBar(p)).join('')}</div>
      <ul class="factors">${v.factors.map(f => `<li class="${f.k}">${esc(f.t)}</li>`).join('') || '<li>Nothing stands out either way.</li>'}</ul>
      ${k === 'lightning' ? '<button class="link-btn" data-lightning>Open the lightning distance timer</button>' : ''}`;
  const hunts = huntList(e);
  const topHunt = hunts.find(([k]) => k === e.topHunt) || hunts[0];
  const otherHunts = hunts.filter(h => h !== topHunt);
  const going = crewGoing(e);
  const gear = gearFor(e, S().settings);

  openSheet(`
    <div class="bf-sky ${skyClass(e)} has-photo ${coverUrl(e.spot) ? '' : 'art'}" style="--sky:${skyOf(e)}; --photo:url('${coverUrl(e.spot) || sceneOfEvent(e)}')">${cloudChips(e)}</div>
    <header class="bf-head">
      <div>
        <h2 class="bf-name">${esc(e.spot.name)}</h2>
        <p class="bf-when">${bi('cal', 17)}<span>${esc(cap(sessionName(e)))}, ${sessionWhen(e)}${(() => { const pk = e.hunts?.[e.topHunt]?.peak; return pk && Math.abs(pk - e.t) > 45 * 60 ? `. ${HUNT_LABEL[e.topHunt]} peaks around ${fmtTime(pk, o)}` : ''; })()}</span></p>
      </div>
      <p class="bf-score num tone-${toneOf(e.score)}-score" aria-label="Score ${e.score} out of 100, ${e.score >= 75 ? 'go' : e.score >= 50 ? 'maybe' : 'skip'}"><span data-count="${e.score}">${e.score}</span><small>Score</small></p>
    </header>
    <p class="bf-verdict">${esc(huntPhrase(e))}. ${esc(whySentence(e))}</p>
    ${e.topHunt === 'colour' && e.confidence ? `<p class="bf-note conf-${e.confidence.level}">${{ high: 'The weather models agree.', medium: 'The weather models roughly agree.', low: 'The weather models disagree, so treat this as a maybe.' }[e.confidence.level]}</p>` : ''}
    <div class="bf-chance" id="bfChance" hidden></div>
    <div class="bf-chance bf-learn" id="bfLearn" hidden><div id="bfTrend" hidden></div><div id="bfTuned" hidden></div></div>
    <div class="bf-live" id="bfLive" hidden></div>
    ${e.access && !e.access.inside ? `<p class="bf-note conf-low">${e.access.none ? 'The tide stays above your access level around this session.' : `Tide access runs ${fmtTime(e.access.start, o)} to ${fmtTime(e.access.backBy, o)}, which doesn't cover this session.`}</p>` : ''}
    ${going.length ? `<p class="bf-note crew">${avatarStack(going, 22)}${esc(goingText(going))}.</p>` : ''}
    ${e.spot.here ? `<p class="bf-note">${e.spot.hereMode === 'place' ? 'Not a saved spot. Leave times are from home.' : 'Right here, not a saved spot. Times assume you\'re already here.'}</p>` : ''}

    ${sec('plan', 'The plan')}
    <ol class="tline">
      ${tl.map((x, i) => {
        // Temperature at the spot for each step you're there (not for leaving home).
        const away = i === 0 && e.drive != null;
        const tc = away ? null : tempAt(e.hours, x.t);
        return `<li class="${x.cls || ''}"><i class="tl-dot" aria-hidden="true"></i><time class="num">${fmtTime(x.t, o)}</time><span>${esc(x.label)}</span>${tc != null ? `<em class="tl-temp num" aria-label="${Math.round(tc)} degrees">${Math.round(tc)}°</em>` : ''}</li>`;
      }).join('')}
    </ol>

    ${tideChart(e)}

    ${(() => { const ideas = ideasFor(e); return ideas.length ? `${sec('idea', 'Ideas for this light')}
    <ul class="ideas">${ideas.map(i => `<li><b>${esc(i.title)}</b><span>${esc(i.text)}</span><small>${esc(i.tip)}</small></li>`).join('')}</ul>` : ''; })()}
    ${sec('pin', 'On location')}
    <div class="bf-loc" role="group" aria-label="On location">
      <button class="bf-loc-btn" data-compass="${esc(e.key)}">${bi('compass', 26)}<span>Compass</span></button>
      <button class="bf-loc-btn" id="skyBtn">${bi('eye', 26)}<span>Sky view</span></button>
      <button class="bf-loc-btn" data-dial="${esc(e.key)}">${bi('sun', 26)}<span>Light map</span></button>
    </div>
    <div class="bf-pills" role="group" aria-label="More">
      ${labModel(e) ? `<button class="bf-pill" data-lab="${esc(e.key)}">${bi('cloud', 20)}<span>Try other weather</span></button>` : ''}
      <button class="bf-pill" id="cardBtn">${bi('share', 19)}<span>Share card</span></button>
      ${currentUser() && crewState.crews.length && !e.spot.here ? `<button class="bf-pill" id="shareBtn">${bi('share', 19)}<span>With your crew</span></button>` : ''}
    </div>

    ${sec('note', 'Briefing')}
    <p class="bf-brief" id="briefText">${esc(briefing(e))}</p>
    <button class="link-btn" id="aiBriefBtn">Rewrite with the AI coach</button>

    ${sec('gauge', 'Why this score')}
    ${topHunt ? `<div class="bf-hunt"><div class="bf-hunt-head"><span>${HUNT_LABEL[topHunt[0]]}</span><b class="num">${topHunt[1].score}</b></div>${huntBlock(topHunt)}</div>` : ''}
    ${otherHunts.map(h => `<details class="bf-hunt more"><summary><span>${HUNT_LABEL[h[0]]}</span><b class="num">${h[1].score}</b></summary>${huntBlock(h)}</details>`).join('')}
    <p class="small muted bf-personal">${e.personal
      ? `The ${e.score} blends ${e.base} from conditions with ${e.personal.score} from your ${e.personal.n} keepers (${Math.round(e.personal.weight * 100)}% weight).`
      : `Add ${MIN_KEEPERS} or more keeper photos under You, in Light profile, and this score will start reflecting your taste.`}</p>

    ${sec('drop', `Conditions at ${e.type === 'night' || e.type === 'day' ? fmtTime(e.t, o) : e.type}`)}
    <dl class="bf-cond">${cond.filter(([, val]) => val !== '–').map(([k, val]) => `<div><dt>${k}</dt><dd class="num">${val}</dd></div>`).join('')}</dl>

    <section id="bfPast" hidden>${sec('cloud', 'Past shoots under a similar sky')}<div class="jr-in"></div></section>

    ${sec('bag', 'What to bring')}
    <ul class="gear-preview">${gear.map(g => `<li><strong>${esc(g.label)}</strong><span>${esc(g.why)}</span></li>`).join('')}</ul>
    <p class="small muted">${e.spot.here ? 'Your always-bring items live under You, in My kit.' : 'Plan the shoot to tick these off as you pack. Your always-bring items live under You, in My kit.'}</p>

    <div class="sheet-actions">${e.spot.here ? '<div class="row"><button class="btn primary" id="hereSave">Save as a spot</button><button class="btn" id="hereBack">Back</button></div>'
      : planned ? commitPanel(e) : `<button class="btn primary bf-cta" data-plan="${esc(e.key)}">${bi('camera', 22)}<span>Plan this shoot</span></button>`}</div>
  `);
  runCounts($('#sheetBody'));
  wireTide(e);
  if (!e.spot.here) import('./journal.js?v=8.25').then(m => m.fillSimilar(e, $('#bfPast'))).catch(() => {});
  // 8.21: the chance of good colour from many model runs, and a live satellite look in the last few hours
  const nowS = Date.now() / 1000;
  if (['sunrise', 'sunset'].includes(e.type) && (e.hunts?.colour || e.topHunt === 'colour') && e.t > nowS && e.t < nowS + 7.5 * 86400) {
    import('./ensemble.js?v=8.25').then(async m => {
      const box = $('#bfChance'); if (!box) return;
      const c = m.colourChance(e, await m.fetchEnsemble(e.spot.lat, e.spot.lon));
      if (c && box.isConnected) { box.innerHTML = m.chanceHtml(c, e); box.hidden = false; }
    }).catch(() => {});
  }
  // 8.22: how the forecast has moved, and the score tuned to your shoots
  if (['sunrise', 'sunset'].includes(e.type) && (e.hunts?.colour || e.topHunt === 'colour') && e.t > nowS && e.t < nowS + 6.5 * 86400) {
    import('./learn.js?v=8.25').then(m => {
      const box = $('#bfLearn'), show = (id, html) => { const el = $(id); if (!el || !box?.isConnected || !html) return; el.innerHTML = html; el.hidden = false; box.hidden = false; };
      try { const t = m.tunedScore(e); if (t) show('#bfTuned', m.tunedHtml(t)); } catch {}
      m.fetchRuns(e.spot.lat, e.spot.lon).then(H => { const tr = m.trendOf(e, H); if (tr) show('#bfTrend', m.trendHtml(tr)); }).catch(() => {});
    }).catch(() => {});
  }
  import('./livesky.js?v=8.25').then(m => { if (m.liveWindow(e)) m.liveCheck(e, $('#bfLive')); }).catch(() => {});
  if (e.spot.here) { $('#hereBack').onclick = () => drawHere(); $('#hereSave').onclick = () => saveHere(); }
  $('#cardBtn').onclick = () => openShareCard(e);
  // the sky over this spot, in its own time zone (whether you're standing there or planning from home)
  $('#skyBtn').onclick = () => { closeSheet(); openSkyAR({ time: e.t, focus: e.type === 'night' || e.topHunt === 'astro' ? 'core' : 'sun', lat: e.spot.lat, lon: e.spot.lon, name: e.spot.name, tz: placeTz(e.spot) }); };
  const sb = $('#shareBtn');
  if (sb) sb.onclick = () => {
    if (!S().plans.some(p => p.key === e.key)) addPlan(e);
    openShareSheet(S().plans.find(p => p.key === e.key).id);
  };

  $('#aiBriefBtn').onclick = async () => {
    const st = S();
    if (!hasAI(st.settings)) { toast('Add your Claude key under You, in AI coach, to use this.', 5000); return; }
    const btn = $('#aiBriefBtn'), box = $('#briefText');
    btn.disabled = true; btn.textContent = 'Thinking…';
    try {
      const text = await aiBriefing(st.settings, briefingContext(e, personalModelSummary(st.keepers)));
      box.textContent = text;
      btn.textContent = 'Rewritten by the AI coach';
    } catch (err) {
      toast(err.message, 5000);
      btn.disabled = false; btn.textContent = 'Rewrite with the AI coach';
    }
  };
}
