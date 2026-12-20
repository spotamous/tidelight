/* ===== Tidelight hourly alerts (Supabase Edge Function) =====
   Runs every hour (pg_cron → POST with x-cron-secret). For each user with a device signed up for alerts:
   loads their spots, keepers and settings, scores the next 36 hours with the app's own engine,
   and sends web-push notifications: Go alerts, called-off alerts, and a weekly digest.
   Also answers { action: 'test' } from the app (with the user's sign-in token) to send a test. */

const { evaluateSpot } = M_scoring;
const { setKp, HUNT_LABEL, HUNT_VERB, huntWord } = M_hunts;
const { fetchSpotForecast, fetchKp, clearCache } = M_api;
const { fmtTime, fmtDay, tzOffset } = M_util;
const { seasForSpots, seasReady, seasSwell, seasWhen, seasLightLine } = M_seas;
const { stormOutlook, bestArea, nearVictoria } = M_storms;
const { haversineKm } = M_util;
const { dreamsFor, dreamLine, missLine, wantsKp, WHEN } = M_dreams;
const { fetchBomWarnings, isSevereStorm, districtsOf } = M_bom;
let bomRun = null;
const bomNow = () => (bomRun ||= fetchBomWarnings().catch(e => { console.error('bom failed', e?.message); return []; }));

// Storms are the same for everyone, so they're read once per run and only when someone needs them.
let stormRun = null;
const stormsNow = now => (stormRun ||= stormOutlook({ now }).catch(e => { console.error('storms failed', e?.message); return null; }));
const stormWin = a => (a.win ? `${fmtTime(a.win.from, a.offset).replace(':00', '')} to ${fmtTime(a.win.to, a.offset).replace(':00', '')}` : '');
const stormExtra = a => (a.tags.includes('night') ? ' Lightning keeps going after dark.' : a.tags.includes('sunset') ? ' Peaking around sunset.' : '');
const stormConf = a => (!a.conf ? '' : a.conf.showing === a.conf.of ? ` All ${a.conf.of} models agree.` : ` ${a.conf.showing} of ${a.conf.of} models agree.`);

const DEFAULT_ALERTS = { go: true, threshold: 80, confident: true, calledOff: true, crew: true, rate: true, digest: true, digestDay: 4, digestHour: 19, quietStart: 21, quietEnd: 6, seas: true, seasEve: true, seasFade: true, storms: true, stormUpdates: true, stormFade: true, fog: true, fogFade: true, fogMin: 65, dreams: true, dreamFade: true, bomWarn: true, stormEvening: true, stormMin: 70 };
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
// The server-side admin key. Newer projects expose secret keys as JSON in SUPABASE_SECRET_KEYS;
// older ones as SUPABASE_SERVICE_ROLE_KEY. TIDELIGHT_SECRET_KEY lets you set one explicitly.
function adminKey() {
  const own = Deno.env.get('TIDELIGHT_SECRET_KEY');
  if (own) return { key: own, from: 'TIDELIGHT_SECRET_KEY' };
  try {
    const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}');
    const k = keys.default || Object.values(keys)[0];
    if (k) return { key: k, from: 'SUPABASE_SECRET_KEYS' };
  } catch { /* not set */ }
  const legacy = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  return { key: legacy, from: legacy ? 'SUPABASE_SERVICE_ROLE_KEY' : 'none' };
}
const keyKind = k => (!k ? 'missing' : k.startsWith('sb_secret_') ? 'secret' : k.startsWith('sb_publishable_') ? 'publishable (wrong kind)' : k.startsWith('eyJ') ? 'legacy JWT' : 'unknown');

const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const inQuiet = (h, s, e) => (s === e ? false : s < e ? h >= s && h < e : h >= s || h < e);
function sessionLabel(e) {
  const day = fmtDay(e.dayT ?? e.t, e.offset);
  if (e.type === 'night') return day === 'Today' ? 'Tonight' : `${day} night`;
  if (e.type === 'day') return `${day} daytime`;
  return `${day} ${e.type}`;
}
const goTitle = e => (e.topHunt === 'colour' ? `Worth the alarm: ${e.spot.name}` : `Go for ${HUNT_VERB[e.topHunt]} at ${e.spot.name}`);
function goBody(e) {
  const when = e.type === 'night' || e.type === 'day' ? `${sessionLabel(e)}, best around ${fmtTime(e.t, e.offset)}` : `${sessionLabel(e)} ${fmtTime(e.t, e.offset)}`;
  const hunt = e.topHunt !== 'colour' ? ` (${huntWord(e.topHunt)})` : '';
  const access = e.access && !e.access.inside ? ' Tide blocks access, check the briefing.' : '';
  const walk = e.hike ? ` (incl. ${e.hike} min hike)` : '';
  const sure = e.topHunt === 'colour' && e.confidence?.level === 'high' ? ' Models agree.' : '';
  return `${when}. Score ${e.score}${hunt}.${sure} ${e.drive != null ? 'Leave' : 'Be there by'} ${fmtTime(e.leave, e.offset)}${walk}.${access}`;
}

async function sendToUser(admin, uid, payload) {
  const { data: subs, error } = await admin.from('push_subscriptions').select('id, subscription').eq('user_id', uid);
  if (error) throw new Error(`Couldn't read your devices from the database: ${error.message}`);
  let sent = 0, failed = 0, lastFail = '';
  for (const s of subs || []) {
    try {
      await webpush.sendNotification(s.subscription, JSON.stringify(payload), { TTL: 6 * 3600 });
      sent++;
    } catch (err) {
      if (err?.statusCode === 404 || err?.statusCode === 410) await admin.from('push_subscriptions').delete().eq('id', s.id); // device gone
      else { failed++; lastFail = `${err?.statusCode || ''} ${err?.body || err?.message || ''}`.trim(); console.error('push failed', lastFail); }
    }
  }
  console.log(`push to ${uid}: ${subs?.length || 0} devices, ${sent} sent, ${failed} failed`);
  if (!sent && failed) throw new Error(`Apple/Google rejected the notification: ${lastFail.slice(0, 200)}`);
  return sent;
}

async function checkUser(admin, uid) {
  const { data: row } = await admin.from('user_state').select('data').eq('user_id', uid).maybeSingle();
  const d = row?.data;
  if (!d || !d.spots?.length) return { sent: 0 };
  const prefs = { ...DEFAULT_ALERTS, ...(d.settings?.alerts || {}) };
  const settings = { driveSpeedKmh: 60, arriveBeforeMin: 30, ...(d.settings || {}) };
  const wantsSeas = (prefs.seas || prefs.seasEve || prefs.seasFade) && d.spots.some(seasReady);
  const wantsStorms = (prefs.storms || prefs.stormUpdates || prefs.stormFade) && (nearVictoria(settings.home) || d.spots.some(nearVictoria));
  const wantsFog = (prefs.fog || prefs.fogFade) && d.spots.some(s => (s.hunts || []).includes('fog'));
  const wantsDreams = (prefs.dreams || prefs.dreamFade) && d.spots.some(s => (s.dreams || []).some(x => x.alert !== false && !x.off));
  if (!prefs.go && !prefs.calledOff && !prefs.digest && !prefs.rate && !wantsSeas && !wantsStorms && !wantsFog && !wantsDreams) return { sent: 0 };

  if (d.spots.some(s => (s.hunts || []).includes('aurora')) || wantsKp(d.spots)) { try { setKp(await fetchKp()); } catch { setKp([]); } }
  const events = [];
  const dataOf = {};
  let offset = null;
  for (const spot of d.spots) {
    try {
      const data = await fetchSpotForecast(spot);
      dataOf[spot.id] = data;
      if (offset == null) offset = data.offset;
      events.push(...evaluateSpot(spot, data, d.keepers || [], settings));
    } catch (e) { console.error('forecast failed', spot.name, e?.message); }
  }
  if (offset == null) return { sent: 0 };

  const now = Date.now() / 1000;
  // Your hour of the day (quiet hours, the digest, morning asks) is where you are, from the phone's time
  // zone; older app versions didn't send it, so fall back to your first spot's.
  const userOff = tzOffset(settings.tz, now) ?? offset;
  const local = new Date((now + userOff) * 1000);
  const hour = local.getUTCHours(), day = local.getUTCDay();
  const quiet = inQuiet(hour, prefs.quietStart, prefs.quietEnd);
  const { data: log } = await admin.from('alert_log').select('kind, key, score').eq('user_id', uid)
    .gte('sent_at', new Date(Date.now() - 10 * 86400000).toISOString());
  const done = new Map((log || []).map(l => [`${l.kind}|${l.key}`, l]));
  const byKey = new Map(events.map(e => [e.key, e]));
  const toSend = [], toLog = [];

  // Go alerts: sessions in the next 36 hours at or above the threshold, still time to leave.
  if (prefs.go && !quiet) {
    const fresh = events
      .filter(e => e.t > now + 1800 && e.t < now + 36 * 3600 && e.leave > now && e.score >= prefs.threshold && !done.has(`go|${e.key}`))
      .filter(e => !(prefs.confident && e.topHunt === 'colour' && e.confidence?.level === 'low'))   // skip coin tosses
      .sort((a, b) => b.score - a.score);
    if (fresh.length && fresh.length <= 2) fresh.forEach(e => toSend.push({ title: goTitle(e), body: goBody(e), tag: `go-${e.key}`, url: './' }));
    else if (fresh.length > 2) toSend.push({
      title: `${fresh.length} sessions worth the alarm`,
      body: fresh.slice(0, 3).map(e => `${sessionLabel(e)}: ${e.spot.name}, ${e.score}`).join('\n'),
      tag: 'go-group', url: './',
    });
    fresh.forEach(e => toLog.push({ kind: 'go', key: e.key, score: e.score }));
  }

  // Called off: a session you were alerted about has dropped 20+ points and below your threshold.
  if (prefs.calledOff && !quiet) {
    const off = [];
    for (const l of log || []) {
      if (l.kind !== 'go' || done.has(`off|${l.key}`)) continue;
      const e = byKey.get(l.key);
      if (e && e.t > now + 2 * 3600 && e.score <= (l.score ?? 0) - 20 && e.score < prefs.threshold) off.push({ e, was: l.score });
    }
    if (off.length && off.length <= 2) off.forEach(({ e, was }) => {
      const why = (e.factors || []).find(f => f.k === 'bad')?.t;
      toSend.push({ title: `Called off: ${e.spot.name}`, body: `${sessionLabel(e)} has dropped to ${e.score} (was ${was}).${why ? ` ${why}.` : ''}`, tag: `off-${e.key}`, url: './' });
    });
    else if (off.length > 2) toSend.push({
      title: `${off.length} sessions called off`,
      body: off.slice(0, 3).map(({ e, was }) => `${sessionLabel(e)}: ${e.spot.name}, ${was} → ${e.score}`).join('\n'),
      tag: 'off-group', url: './',
    });
    off.forEach(({ e }) => toLog.push({ kind: 'off', key: e.key, score: e.score }));
  }

  // BOM severe thunderstorm warnings (8.24), for people with storm alerts on, once per warning.
  if (prefs.storms && prefs.bomWarn !== false && !quiet && (nearVictoria(settings.home) || d.spots.some(nearVictoria))) {
    for (const w of (await bomNow()).filter(isSevereStorm)) {
      const key = String(w.id).slice(0, 200);
      if (done.has(`bom|${key}`) || (w.pub && w.pub < now - 6 * 3600)) continue;
      const ds = districtsOf(w.title);
      toSend.push({ title: 'BOM: severe thunderstorm warning', body: `${ds.length ? `For ${ds.join(', ')}. ` : ''}Issued by the Bureau of Meteorology. Tap to see the warning, and follow BOM's advice.`, tag: `bom-${key.slice(-40)}`, url: './#bom' });
      toLog.push({ kind: 'bom', key, score: null });
    }
  }

  // Dreams (8.23): your own recipe for a special shot at a spot. Word when every must lines up and the
  // models agree (up to 4 days ahead), once per dream per day, and word if one you were told about falls
  // through. Possible matches and near misses stay in the app.
  if (wantsDreams && !quiet) {
    const spotsA = d.spots.map(sp => ({ ...sp, dreams: (sp.dreams || []).filter(x => x.alert !== false) }));
    let list = [];
    try { list = dreamsFor(spotsA, dataOf, { now }); } catch (e) { console.error('dreams failed', e?.message); }
    const cap1 = t => t.charAt(0).toUpperCase() + t.slice(1);
    if (prefs.dreams) {
      for (const m of list) {
        if (m.status !== 'match' || m.t < now + 3600 || m.t > now + 4 * 86400 || done.has(`dream|${m.key}`)) continue;
        const p0 = m.parts[0];
        const then = m.parts.length > 1 ? `, then ${m.parts.slice(1).map(p => WHEN[p.when].toLowerCase()).join(', then ')}` : '';
        toSend.push({ title: `Dream match ${fmtDay(m.t, m.offset)} at ${m.spot.name}`, body: `${m.dream.name}: ${dreamLine(m)}. ${WHEN[p0.when]} ${fmtTime(p0.t, m.offset)}${then}.${m.agree ? ` ${m.agree.ok} of ${m.agree.n} models agree.` : ''}`, tag: `dream-${m.key}`, url: `./#dream-${encodeURIComponent(m.key)}` });
        toLog.push({ kind: 'dream', key: m.key, score: null });
      }
    }
    if (prefs.dreamFade) {
      for (const l of (log || []).filter(x => x.kind === 'dream')) {
        if (done.has(`dream-off|${l.key}`)) continue;
        const bits = l.key.split(':'), ymd = bits.pop(), did = bits.pop(), sid = bits.join(':');
        const m = list.find(x => x.key === l.key);
        if (m && m.status !== 'near') continue;
        const sp = d.spots.find(x => x.id === sid), dr = sp?.dreams?.find(x => x.id === did);
        if (!sp || !dr || !dataOf[sid]) continue;
        if (Date.parse(ymd) / 1000 - (dataOf[sid].offset || 0) + 20 * 3600 < now) continue;   // that day's been and gone
        toSend.push({ title: `Dream off: ${sp.name}`, body: `${dr.name} no longer lines up for ${fmtDay(Date.parse(ymd) / 1000 - (dataOf[sid].offset || 0) + 12 * 3600, dataOf[sid].offset || 0)}.${m ? ` ${cap1(missLine(m))}.` : ''}`, tag: `dream-${l.key}`, url: './' });
        toLog.push({ kind: 'dream-off', key: l.key, score: null });
      }
    }
  }

  // How was the light? Asked once the light has finished, while it's fresh: sunset + 45 min, sunrise + 1 h,
  // daytime + 2 h. This first ask goes through quiet hours (you've just been out shooting), but never
  // after 11pm or before 5am. Night shoots wait for 7am. If it's not answered, one follow-up the next
  // morning (7am to 8pm, outside quiet hours), then never again. Several waiting at once become one.
  if (prefs.rate) {
    const startOfDay = (t, off) => Math.floor((t + off) / 86400) * 86400 - off;
    const morningAfter = p => startOfDay(p.t - 12 * 3600, p.offset ?? offset) + 86400 + 7 * 3600;
    const lightDone = p => p.type === 'sunset' ? p.t + 45 * 60 : p.type === 'sunrise' ? p.t + 3600 : p.type === 'day' || p.type === 'seas' ? p.t + 2 * 3600 : morningAfter(p);
    const daytime = !quiet && hour >= 7 && hour <= 20;
    const fresh = [], again = [];
    for (const p of d.plans || []) {
      if (p.rating || !p.t || p.t < now - 30 * 3600) continue;
      const asked = done.has(`rate|${p.id}`), followed = done.has(`rate|${p.id}|am`);
      if (!asked) {
        if (now < lightDone(p)) continue;
        const stillFresh = now <= lightDone(p) + 3 * 3600 && hour >= 5 && hour < 23;
        if (stillFresh || (now >= morningAfter(p) && daytime)) fresh.push(p);
      } else if (!followed && p.type !== 'night' && now >= morningAfter(p) && daytime) {
        again.push(p);
      }
    }
    const word = p => (p.type === 'sunrise' ? 'sunrise' : p.type === 'sunset' ? 'sunset' : p.type === 'night' ? 'night shoot' : p.type === 'seas' ? 'big-seas shoot' : 'shoot');
    const all = [...fresh, ...again].sort((a, b) => b.t - a.t);
    if (all.length) {
      const p = all[0];
      const isFresh = fresh.includes(p) && now <= lightDone(p) + 3 * 3600;
      toSend.push(all.length > 1
        ? { title: 'How was the light?', body: `${all.length} shoots to rate, starting with ${p.spotName}. One tap each.`, tag: 'rate-group', url: `./#rate-${p.id}` }
        : isFresh
          ? { title: `How was the light at ${p.spotName}?`, body: `${p.type === 'sunset' ? "Tonight's" : p.type === 'sunrise' ? "This morning's" : "Today's"} ${word(p)}${p.score != null ? ` scored ${p.score}` : ''}. Tap to rate it while it's fresh.`, tag: `rate-${p.id}`, url: `./#rate-${p.id}` }
          : { title: `How was the light at ${p.spotName}?`, body: `${p.type === 'sunrise' || p.type === 'day' ? "Yesterday's" : "Last night's"} ${word(p)}${p.score != null ? ` scored ${p.score}` : ''}. One tap to rate it.`, tag: `rate-${p.id}`, url: `./#rate-${p.id}` });
      fresh.forEach(x => toLog.push({ kind: 'rate', key: x.id, score: x.score ?? null }));
      again.forEach(x => toLog.push({ kind: 'rate', key: `${x.id}|am`, score: x.score ?? null }));
    }
  }

  // Big seas: one of a coastal spot's biggest swells of the year. First word up to 5 days ahead, an update
  // the evening before, and word if it fades. A swell whose peak shifts a day stays the same swell.
  if (wantsSeas && !quiet) {
    let list = [];
    try { list = await seasForSpots(d.spots, { now, hoursFor: sp => dataOf[sp.id]?.hours || null }); } catch (e) { console.error('seas failed', e?.message); }
    const ymdDays = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / 86400000);
    const logged = kind => (log || []).filter(l => l.kind === kind);
    const sameSwell = (key, ev) => { const [sid, ymd] = key.split(':'); return sid === ev.spot.id && Math.abs(ymdDays(ymd, ev.ymd)) <= 1; };
    const dayLocal = (t, off) => new Date((t + off) * 1000).toISOString().slice(0, 10);
    for (const x of list) {
      if (x.error) continue;
      for (const e of x.events) {
        const first = logged('seas').find(l => sameSwell(l.key, e));
        const name = e.spot.name, day = fmtDay(e.t, e.offset);
        const light = e.night ? ` ${seasLightLine(e)}` : '';
        if (!first) {
          if (!prefs.seas || e.t > now + 5 * 86400 || e.t < now + 2 * 3600) continue;
          toSend.push({ title: `Big seas ${day} at ${name}`, body: `${seasSwell(e)}: ${e.rankText.charAt(0).toLowerCase()}${e.rankText.slice(1)}. ${e.night ? '' : `Peak ${seasWhen(e).split(', peak ')[1]}.`}${e.tide && e.best && Math.abs(e.tide - e.best.t) <= 3 * 3600 ? ` High tide ${fmtTime(e.tide, e.offset)}.` : ''}${light}`.replace(/\s+/g, ' ').trim(), tag: `seas-${e.key}`, url: './#seas' });
          toLog.push({ kind: 'seas', key: e.key, score: Math.round(e.ratio * 100) });
          continue;
        }
        // The evening before (5pm on), once.
        const eveDay = dayLocal(e.t - 86400, e.offset), today = dayLocal(now, e.offset);
        if (prefs.seasEve && today === eveDay && hour >= 17 && !done.has(`seas-eve|${first.key}`) && !done.has(`seas-off|${first.key}`)) {
          const leave = e.best ? (() => { const sp = e.spot; const drive = Number(sp.driveMin) || null; return drive ? ` Leave by ${fmtTime(e.best.t - (drive + Number(settings.arriveBeforeMin ?? 30)) * 60, e.offset)}.` : ''; })() : '';
          toSend.push({ title: `Still on for tomorrow: big seas at ${name}`, body: `Now ${seasSwell(e)}, peak ${seasWhen(e).split(', peak ')[1]}.${light}${leave}`.replace(/\s+/g, ' ').trim(), tag: `seas-${first.key}`, url: './#seas' });
          toLog.push({ kind: 'seas-eve', key: first.key, score: Math.round(e.ratio * 100) });
        }
      }
    }
    // Faded: alerted, still ahead, and now well under the line (or gone from the outlook).
    if (prefs.seasFade) {
      for (const l of logged('seas')) {
        if (done.has(`seas-off|${l.key}`)) continue;
        const [sid, ymd] = l.key.split(':');
        const x = list.find(y => y.spot.id === sid);
        if (!x || x.error) continue;
        const ahead = Date.parse(ymd) / 1000 + 86400 > now;
        if (!ahead) continue;
        const still = x.events.some(e => sameSwell(l.key, e));
        const near = (x.days || []).filter(dd => Math.abs(ymdDays(dd.ymd, ymd)) <= 1).sort((a, b) => b.ratio - a.ratio)[0];
        if (still || !near || near.ratio >= 0.85) continue;
        toSend.push({ title: `Big seas ${fmtDay(near.t, x.offset)}: downgraded`, body: `${x.spot.name}: the swell now tops out at ${(+near.h).toFixed(1)} m (${Math.round(near.ratio * 100)}% of a top-${x.spot.seas.top ?? 6} swell). No need to go for the big seas.`, tag: `seas-${l.key}`, url: './#seas' });
        toLog.push({ kind: 'seas-off', key: l.key, score: Math.round(near.ratio * 100) });
      }
    }
  }

  // Storms: a heads-up at 7pm for tomorrow, word on the day if the best area moves or strengthens (or if a
  // storm day only shows up that morning), and word if it fades. Keys are "<day>:<area>".
  // Read at set hours only (each read is four models for 37 towns): 10am, noon, 2pm, 4pm and 7pm.
  if (wantsStorms && !quiet && [10, 12, 14, 16, 19].includes(hour)) {
    const o = await stormsNow(now);
    if (o && o.days.length) {
      const min = Number(prefs.stormMin ?? 70), opt = { eveningOnly: prefs.stormEvening !== false };
      const loggedFor = (kind, ymd) => (log || []).find(l => l.kind === kind && l.key.startsWith(`${ymd}:`)) || toLog.find(l => l.kind === kind && l.key.startsWith(`${ymd}:`));
      const leaveBy = a => {
        if (!settings.home || !a.win) return '';
        const target = Math.floor((a.tags.includes('sunset') && a.sun ? Math.max(a.win.from, a.sun.sunset - 1.5 * 3600) : a.win.from) / 1800) * 1800;
        const leave = target - (Math.round(haversineKm(settings.home, a) * 1.25 / 95 * 60) + 30) * 60;
        const by = Math.floor(leave / 300) * 300;
        return by > now ? ` Leave by ${fmtTime(by, a.offset)}.` : '';
      };
      const [today, tomorrow] = o.days;
      if (hour >= 19 && prefs.storms && tomorrow) {
        const a = bestArea(tomorrow, opt);
        if (a && a.score >= min && !loggedFor('storm', tomorrow.ymd)) {
          toSend.push({ title: `Storms tomorrow: ${a.name} ${a.score}`, body: `${a.label} around ${a.town}, ${stormWin(a)}.${stormExtra(a)}${stormConf(a)}${leaveBy(a)}`, tag: `storm-${tomorrow.ymd}`, url: './#storms' });
          toLog.push({ kind: 'storm', key: `${tomorrow.ymd}:${a.id}`, score: a.score });
        }
      }
      if (hour <= 17 && today) {
        const a = bestArea(today, opt);
        const first = loggedFor('storm', today.ymd);
        if (first) {
          const latest = loggedFor('storm-up', today.ymd) || first;   // the area we last told them about
          const was = today.areas.find(x => x.id === latest.key.split(':')[1]);
          const best = a?.score ?? 0;
          if (prefs.stormFade && best < min - 15 && !loggedFor('storm-off', today.ymd)) {
            toSend.push({ title: `Storms fading: ${was?.name || 'today'} down to ${was?.score ?? best}`, body: `${best < 25 ? 'No area has much storm energy now.' : `The best area is now ${a.name} at ${best}.`} No need to make the drive.`, tag: `storm-${today.ymd}`, url: './#storms' });
            toLog.push({ kind: 'storm-off', key: `${today.ymd}:${a?.id || 'none'}`, score: best });
          } else if (prefs.stormUpdates && a && a.score >= min && !loggedFor('storm-up', today.ymd) && !loggedFor('storm-off', today.ymd)) {
            const moved = a.id !== first.key.split(':')[1];
            if (moved || a.score >= (first.score || 0) + 10) {
              toSend.push({
                title: moved ? `Storms have moved: ${a.name} now ${a.score}` : `Storms strengthening: ${a.name} up to ${a.score}`,
                body: `${moved && was ? `${was.name} is down to ${was.score}. ` : ''}${a.label} around ${a.town}, ${stormWin(a)}.${stormExtra(a)}${leaveBy(a)}`,
                tag: `storm-${today.ymd}`, url: './#storms',
              });
              toLog.push({ kind: 'storm-up', key: `${today.ymd}:${a.id}`, score: a.score });
            }
          }
        } else if (prefs.storms && hour <= 14 && a && a.score >= min && a.win && a.win.to > now + 3 * 3600) {
          toSend.push({ title: `Storms today: ${a.name} ${a.score}`, body: `${a.label} around ${a.town}, ${stormWin(a)}.${stormExtra(a)}${stormConf(a)}${leaveBy(a)}`, tag: `storm-${today.ymd}`, url: './#storms' });
          toLog.push({ kind: 'storm', key: `${today.ymd}:${a.id}`, score: a.score });
        }
      }
    }
  }

  // Fog (8.13): a heads-up the evening before when tomorrow's sunrise looks foggy at a spot with Fog on,
  // and word before bed if it no longer does. Fog forecasts sharpen late, so this waits for the evening run.
  if (wantsFog) {
    const fogMin = Number(prefs.fogMin ?? 65);
    const sendAt = Math.min(19, (prefs.quietStart || 24) - 1);   // 7pm, or the hour before quiet hours start
    const fogEvents = events.filter(e => e.type === 'sunrise' && e.hunts?.fog && e.t > now + 3 * 3600 && e.t < now + 16 * 3600);
    const goNow = new Set(toLog.filter(l => l.kind === 'go').map(l => l.key));
    const fogBits = e => {
      const r = e.hunts.fog, p = Object.fromEntries((r.parts || []).map(x => [x.label, x.note]));
      const why = [r.spread != null ? `air within ${Math.max(0, r.spread).toFixed(1)}° of its dew point` : '', p['Calm night'] ? p['Calm night'].replace(' overnight', ' wind overnight') : '', p['Clear night'] || ''].filter(Boolean).join(', ');
      const above = e.spot.fogMode === 'above' && (r.factors || []).some(f => f.k === 'good' && /looking down/.test(f.t)) ? ' High enough to look down on it.' : '';
      return { why, above };
    };
    if (prefs.fog && !quiet && hour >= sendAt) {
      const fresh = fogEvents.filter(e => e.hunts.fog.score >= fogMin && !done.has(`fog|${e.key}`) && !done.has(`go|${e.key}`) && !goNow.has(e.key))
        .sort((a, b) => b.hunts.fog.score - a.hunts.fog.score);
      if (fresh.length === 1) {
        const e = fresh[0], { why, above } = fogBits(e);
        const walk = e.hike ? ` (incl. ${e.hike} min hike)` : '';
        toSend.push({ title: `Fog likely at sunrise: ${e.spot.name} ${e.hunts.fog.score}`,
          body: `Sunrise ${fmtTime(e.t, e.offset)}. ${why ? `${why.charAt(0).toUpperCase()}${why.slice(1)}.` : ''}${above} ${e.drive != null ? 'Leave' : 'Be there by'} ${fmtTime(e.leave, e.offset)}${walk}.`.replace(/\s+/g, ' ').trim(),
          tag: `fog-${e.key}`, url: './' });
      } else if (fresh.length > 1) {
        toSend.push({ title: `Fog likely at sunrise at ${fresh.length} spots`,
          body: fresh.slice(0, 3).map(e => `${e.spot.name}: fog ${e.hunts.fog.score}, ${e.drive != null ? 'leave' : 'be there by'} ${fmtTime(e.leave, e.offset)}`).join('\n'),
          tag: 'fog-group', url: './' });
      }
      fresh.forEach(e => toLog.push({ kind: 'fog', key: e.key, score: e.hunts.fog.score }));
    }
    if (prefs.fogFade && !quiet) {
      for (const l of (log || []).filter(x => x.kind === 'fog' && !done.has(`fog-off|${x.key}`))) {
        const e = byKey.get(l.key);
        if (!e || !e.hunts?.fog || e.t < now + 3 * 3600) continue;
        if (e.hunts.fog.score >= Math.min(fogMin, l.score ?? fogMin) - 15) continue;
        const { why } = fogBits(e);
        toSend.push({ title: `Fog less likely now: ${e.spot.name}`, body: `Fog score down from ${l.score} to ${e.hunts.fog.score}.${why ? ` Now ${why}.` : ''}`, tag: `fog-${e.key}`, url: './' });
        toLog.push({ kind: 'fog-off', key: l.key, score: e.hunts.fog.score });
      }
    }
  }

  // Weekly digest: the best 3 sessions in the next 3 days, on your chosen day and hour.
  if (prefs.digest && day === prefs.digestDay && hour === prefs.digestHour) {
    const dkey = `digest-${local.toISOString().slice(0, 10)}`;
    if (!done.has(`digest|${dkey}`)) {
      const top = events.filter(e => e.t > now && e.t < now + 3 * 86400).sort((a, b) => b.score - a.score).slice(0, 3);
      if (top.length) {
        toSend.push({
          title: 'Your best light, next 3 days',
          body: top.map(e => `${sessionLabel(e)}: ${e.spot.name}, ${e.score}${e.topHunt !== 'colour' ? ` (${huntWord(e.topHunt)})` : ''}`).join('\n'),
          tag: 'digest', url: './',
        });
        toLog.push({ kind: 'digest', key: dkey, score: top[0].score });
      }
    }
  }

  let sent = 0;
  for (const p of toSend) sent += await sendToUser(admin, uid, p);
  if (sent && toLog.length) {
    await admin.from('alert_log').upsert(toLog.map(l => ({ ...l, user_id: uid })), { onConflict: 'user_id,kind,key', ignoreDuplicates: true });
  }
  return { sent };
}

async function handler(req) {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const ak = adminKey();
  if (!ak.key) return json({ error: 'The function has no admin key. Add your Secret key (sb_secret_…) as an Edge Function secret named TIDELIGHT_SECRET_KEY.' }, 500);
  const admin = createClient(Deno.env.get('SUPABASE_URL'), ak.key, { auth: { persistSession: false, autoRefreshToken: false } });
  try {
    webpush.setVapidDetails(Deno.env.get('VAPID_SUBJECT') || 'mailto:hello@example.com', Deno.env.get('VAPID_PUBLIC_KEY'), Deno.env.get('VAPID_PRIVATE_KEY'));
  } catch {
    return json({ error: 'The VAPID keys are missing or invalid in Edge Function secrets.' }, 500);
  }
  let body = {};
  try { body = await req.json(); } catch { /* empty body from cron is fine */ }

  // A crewmate shared a plan: tell everyone else in that crew.
  if (body.action === 'crew') {
    const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    const { data, error } = await admin.auth.getUser(jwt);
    if (error || !data?.user) return json({ error: 'Not signed in.' }, 401);
    const { data: cp, error: e1 } = await admin.from('crew_plans').select('*').eq('id', body.crewPlanId).maybeSingle();
    if (e1 || !cp) return json({ error: 'That crew plan was not found.' }, 404);
    if (cp.user_id !== data.user.id) return json({ error: 'You can only announce your own plans.' }, 403);
    // Announce a plan once, when it's first shared (editing its note later doesn't notify everyone again).
    if (!body.force && Date.now() - new Date(cp.created_at).getTime() > 10 * 60 * 1000) return json({ sent: 0, skipped: 'already announced' });
    const { data: mates } = await admin.from('crew_members').select('user_id').eq('crew_id', cp.crew_id).neq('user_id', data.user.id);
    // Respect each crewmate's own setting (You → Alerts → crew notifications).
    const ids = (mates || []).map(m => m.user_id);
    const { data: states } = ids.length ? await admin.from('user_state').select('user_id, data').in('user_id', ids) : { data: [] };
    const muted = new Set((states || []).filter(r => r.data?.settings?.alerts?.crew === false).map(r => r.user_id));
    const e = { type: cp.type, t: cp.t, dayT: cp.day_t ?? cp.t, offset: cp.offset_s || 0 };
    const hunt = cp.hunt && cp.hunt !== 'colour' && HUNT_LABEL[cp.hunt] ? ` (${huntWord(cp.hunt)})` : '';
    const payload = {
      title: `${cp.display_name} is heading to ${cp.spot_name}`,
      body: `${sessionLabel(e)} ${fmtTime(cp.t, e.offset)}${cp.score != null ? `, score ${cp.score}${hunt}` : ''}.${cp.note ? ` "${cp.note}"` : ''} Tap to see the spot.`,
      tag: `crew-${cp.session_key}`, url: `./#crew-${cp.id}`,
    };
    let sent = 0;
    for (const m of mates || []) { if (muted.has(m.user_id)) continue; try { sent += await sendToUser(admin, m.user_id, payload); } catch (err) { console.error('crew push failed', err?.message); } }
    console.log(`crew plan ${cp.id}: ${mates?.length || 0} crewmates, ${sent} notifications`);
    return json({ sent });
  }

  if (body.action === 'test') {
    const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    const { data, error } = await admin.auth.getUser(jwt);
    if (error || !data?.user) return json({ error: 'Not signed in.' }, 401);
    console.log(`test for ${data.user.id} using admin key from ${ak.from} (${keyKind(ak.key)})`);
    try {
      const sent = await sendToUser(admin, data.user.id, { title: 'Tidelight alerts are on', body: "You'll hear from me when the light lines up.", tag: 'test', url: './' });
      return json(sent ? { sent } : { sent: 0, error: `No devices found for your account (admin key: ${keyKind(ak.key)} from ${ak.from}). Turn alerts on first.` });
    } catch (e) {
      console.error('test failed:', e?.message);
      return json({ sent: 0, error: `${e?.message} (admin key: ${keyKind(ak.key)} from ${ak.from})` });
    }
  }

  const secret = Deno.env.get('CRON_SECRET');
  if (!secret || req.headers.get('x-cron-secret') !== secret) return json({ error: 'Forbidden' }, 403);
  const { data: subs, error } = await admin.from('push_subscriptions').select('user_id');
  if (error) { console.error('cron: could not read devices:', error.message, `(admin key from ${ak.from}, ${keyKind(ak.key)})`); return json({ error: error.message }, 500); }
  console.log(`cron: ${subs?.length || 0} devices found (admin key from ${ak.from}, ${keyKind(ak.key)})`);
  const users = [...new Set((subs || []).map(s => s.user_id))];
  clearCache();   // a warm function keeps memory between runs: always score with fresh forecasts
  stormRun = null;
  let sent = 0;
  for (const uid of users) {
    try { sent += (await checkUser(admin, uid)).sent; } catch (e) { console.error('user check failed', uid, e?.message); }
  }
  return json({ users: users.length, sent });
}

Deno.serve(handler);
