// Tidelight: shot ideas (7.6). Two or three ideas matched to a session's weather, light, tide and moon,
// to nudge you past the shot you'd normally plan. Rules only: each idea says when it fits and how well.
import { forecasts } from './core.js?v=7.9.8';
import { fmtTime } from './util.js?v=7.9.8';

const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
const dirWord = deg => COMPASS[Math.round(((deg % 360) + 360) % 360 / 45) % 8];

// Everything the ideas look at, worked out once per session.
function contextOf(e) {
  const h = e.hour || {}, data = forecasts[e.spot.id] || {};
  const low = h.low ?? 0, mid = h.mid ?? 0, high = h.high ?? 0;
  const cover = 100 * (1 - (1 - 0.95 * high / 100) * (1 - 0.9 * mid / 100));
  const total = h.total ?? Math.max(low, mid, high);
  const near = e.sky?.near ?? null;
  const golden = e.type === 'sunrise' || e.type === 'sunset';
  // Rain in the 24 hours before the session
  let rain24 = 0;
  for (const x of data.hours || []) if (x.t < e.t && x.t >= e.t - 86400) rain24 += x.precip ?? 0;
  // The moon near the time
  let moon = null;
  const SC = window.SunCalc;
  if (SC) {
    const day = new Date(e.t * 1000);
    const mt = SC.getMoonTimes(day, e.spot.lat, e.spot.lon);
    const ill = SC.getMoonIllumination(day).fraction;
    const posAt = d => { const p = SC.getMoonPosition(d, e.spot.lat, e.spot.lon); return { az: (p.azimuth * 180 / Math.PI + 180 + 360) % 360, alt: p.altitude * 180 / Math.PI }; };
    moon = { ill, rise: mt.rise ? mt.rise.getTime() / 1000 : null, set: mt.set ? mt.set.getTime() / 1000 : null, now: posAt(day) };
    if (moon.rise) moon.riseAz = posAt(mt.rise).az;
    if (moon.set) moon.setAz = posAt(mt.set).az;
  }
  return {
    e, h, type: e.type, golden, night: e.type === 'night', coastal: !!e.spot.coastal, hunts: e.spot.hunts || [],
    wind: h.wind ?? 0, low, mid, high, cover, total, vis: h.vis ?? null, rh: h.rh ?? null, temp: h.temp ?? null, dew: h.dew ?? null,
    precip: h.precip ?? 0, pp: h.pp ?? 0, cape: h.cape ?? 0, wave: h.wave ?? null, tide: e.tide || null, aod: e.sky?.aod ?? null,
    rain24, moon, sunAz: e.sunAz, offset: e.offset,
    // a clear line to the sun near the horizon
    sunClear: golden && low < 35 && cover < 70 && (near == null || near < 0.5),
    clearSky: low < 20 && cover < 20,
  };
}

// The ideas. weight(c): 0 = not today, up to 1 = made for these conditions.
const IDEAS = [
  { id: 'mist', title: 'Layers in the mist',
    weight: c => (c.vis != null && c.vis < 3000 ? 0.95 : c.rh >= 95 && c.wind <= 8 && c.low >= 40 ? 0.5 : 0),
    text: () => 'Low visibility hides the clutter. Use a longer lens to stack trees or ridges fading into the mist, or isolate one subject against the white.',
    tip: 'Add +0.7 to +1 stop so the mist stays white, not grey.' },
  { id: 'rivermist', title: 'Mist on the water',
    weight: c => (c.type === 'sunrise' && c.rh >= 90 && c.wind <= 6 && c.temp != null && c.dew != null && c.temp - c.dew <= 2 ? 0.75 : 0),
    text: () => 'Damp, still air at dawn often lifts mist off rivers, dams and lakes. Find water with a clear view east and catch it backlit as the sun comes up.',
    tip: 'Be there 30 minutes before sunrise. It burns off fast once the sun is on it.' },
  { id: 'frost', title: 'Frost at first light',
    weight: c => (c.type === 'sunrise' && c.temp != null && c.temp <= 3 && c.wind <= 10 && c.low < 40 ? 0.8 : 0),
    text: c => `Around ${Math.round(c.temp)}°C, still and clear, so look for frost on grass, leaves and fences. It glows when the first sun lights it from behind.`,
    tip: 'Close-focus or macro lens, and get in before the sun melts it.' },
  { id: 'mirror', title: 'Mirror reflections',
    weight: c => (c.wind <= 8 ? (c.coastal ? 0.85 : 0.4) : 0),
    text: c => `Barely any wind (${Math.round(c.wind)} km/h), so ${c.coastal ? 'calm water' : 'any lake, dam or river nearby'} should hold a clean reflection. Get low and close to it, and keep the horizon level for symmetry.`,
    tip: 'Take the polariser off for the reflection, and wait for the stillest moment between ripples.' },
  { id: 'wash', title: 'Catch the wash',
    weight: c => (c.coastal && (c.wave ?? 0) >= 1.5 ? clamp(0.55 + (c.wave - 1.5) / 4) : 0),
    text: c => `There's swell running (${(+c.wave).toFixed(1)} m). Shoot the water draining back over the rocks for white trails, timing each frame with the sets.`,
    tip: 'Around 0.3 to 1 s. Watch the sets for a few minutes first, and never turn your back on the sea.' },
  { id: 'wind', title: 'Show the wind',
    weight: c => (c.wind >= 28 ? clamp(0.5 + (c.wind - 28) / 40) : 0),
    text: c => `Strong wind (${Math.round(c.wind)} km/h) can be the subject. Blur grasses, trees or blown spray with a slow shutter, and keep one solid thing sharp.`,
    tip: 'About 1/4 to 1 s. Hang your bag off the tripod and shoot in bursts.' },
  { id: 'streaks', title: 'Stretch the clouds',
    weight: c => (c.cover >= 20 && c.cover <= 85 && c.low < 50 && c.wind >= 5 ? 0.6 : 0),
    text: () => 'Broken cloud plus a strong ND filter turns the sky into streaks. Frame so the clouds move towards or away from you for the best lines.',
    tip: '10-stop ND, 30 s to 2 min, tripod and remote.' },
  { id: 'wide', title: 'Make the sky the story',
    weight: c => (c.golden && c.cover >= 45 && c.low < 40 && (c.e.colour ?? c.e.score) >= 55 ? 0.7 : 0),
    text: () => 'A big canvas of cloud overhead. Go wide, give the sky two-thirds of the frame, and find one strong line in the foreground that leads into it.',
    tip: '14 to 20 mm. Focus about a third of the way into the scene.' },
  { id: 'afterglow', title: 'Stay for the afterglow',
    weight: c => (c.golden && c.cover >= 35 && c.low < 60 ? 0.55 : 0),
    text: c => (c.type === 'sunset'
      ? 'With cloud overhead, the strongest colour often comes 10 to 20 minutes after the sun has gone. Don\'t pack up when it dips.'
      : 'With cloud overhead, the colour can start 20 to 30 minutes before the sun rises. Be set up early.'),
    tip: 'Keep shooting into the blue hour. The cloud often turns violet.' },
  { id: 'sunstar', title: 'A sunstar',
    weight: c => (c.sunClear && c.cover < 40 ? 0.6 : 0),
    text: c => `The sun should be clear as it ${c.type === 'sunset' ? 'sets' : 'rises'}. Stop right down and catch it just as it clips an edge, like the horizon, a rock or a branch, for a crisp star.`,
    tip: 'f/16 to f/22, and bracket for the bright sky.' },
  { id: 'silhouette', title: 'Silhouettes',
    weight: c => (c.sunClear ? 0.45 : 0),
    text: () => 'A bright, clean horizon makes strong silhouettes. Look for a shape with a clear outline against the light: a person, a tree, a lighthouse or a rock stack.',
    tip: 'Expose for the sky and let the subject go black.' },
  { id: 'belt', title: 'Turn around for the Belt of Venus',
    weight: c => (c.golden && c.clearSky ? 0.65 : 0),
    text: c => (c.type === 'sunset'
      ? 'With a clear sky, a pink band rises in the east 10 to 20 minutes after sunset, sitting on the blue shadow of the earth. Most people are facing the other way.'
      : 'With a clear sky, a pink band sits low in the west 10 to 20 minutes before sunrise, above the blue shadow of the earth. Look away from the sunrise for it.'),
    tip: 'A calm reflection or a rising moon under it makes the frame.' },
  { id: 'rainbow', title: 'Look for a rainbow',
    weight: c => ((c.golden || c.type === 'day') && c.pp >= 30 && c.precip < 1.5 && c.low < 70 ? 0.6 : 0),
    text: c => `Showers about with a low sun. Rainbows form opposite the sun, so once a shower passes, look ${c.sunAz != null ? `to the ${dirWord(c.sunAz + 180)}` : 'away from the sun'}. A low sun gives a tall arc.`,
    tip: 'A polariser can strengthen it. Rotate it slowly while you watch.' },
  { id: 'puddles', title: 'Puddle reflections',
    weight: c => (c.rain24 >= 2 && c.precip < 0.3 ? 0.6 : 0),
    text: c => `About ${Math.round(c.rain24)} mm of rain in the last day, so look for puddles and wet surfaces. Put the lens a few centimetres above a puddle to double your subject.`,
    tip: 'Wet rock and sand mirror the sky too.' },
  { id: 'rockpools', title: 'Low-tide foreground',
    weight: c => (c.coastal && c.tide && c.tide.pos <= 0.3 ? 0.6 : 0),
    text: () => 'The tide is low, so rock pools, ripples in the sand and exposed reef are open. Use them as reflections and lines leading into the scene.',
    tip: 'Check when the tide turns, and keep an exit route.' },
  { id: 'haze', title: 'Compress the haze',
    weight: c => (c.aod != null && c.aod >= 0.25 ? 0.75 : 0),
    text: () => 'Smoke or haze softens distant hills into layers, and the sun turns into a deep red disc near the horizon. Reach for the long lens.',
    tip: '200 mm or longer. Use live view, and only frame the sun when it\'s low and dim.' },
  { id: 'moonrise', title: 'Moonrise in the blue hour',
    weight: c => (c.type === 'sunset' && c.moon?.rise && c.moon.ill >= 0.7 && c.moon.rise >= c.e.t - 3600 && c.moon.rise <= c.e.t + 75 * 60 && c.low < 60 ? 0.9 : 0),
    text: c => `The moon (${Math.round(c.moon.ill * 100)}% full) rises at ${fmtTime(c.moon.rise, c.offset)} in the ${dirWord(c.moon.riseAz)}, as the light fades. Line it up with a landmark and get both in while the sky still has colour.`,
    tip: 'A longer lens makes the moon bigger. Expose for the moon and keep the shutter under a second.' },
  { id: 'moonset', title: 'Moonset at dawn',
    weight: c => (c.type === 'sunrise' && c.moon?.set && c.moon.ill >= 0.7 && c.moon.set >= c.e.t - 75 * 60 && c.moon.set <= c.e.t + 3600 && c.low < 60 ? 0.9 : 0),
    text: c => `The moon (${Math.round(c.moon.ill * 100)}% full) sets at ${fmtTime(c.moon.set, c.offset)} in the ${dirWord(c.moon.setAz)}, just as the dawn colour comes up behind you.`,
    tip: 'Shoot towards the moon in the pink light opposite the sunrise.' },
  { id: 'moonlit', title: 'A moonlit landscape',
    weight: c => (c.night && c.moon && c.moon.ill >= 0.6 && c.moon.now.alt > 10 && c.low < 40 ? 0.7 : 0),
    text: c => `A bright moon (${Math.round(c.moon.ill * 100)}% full) lights the land like soft daylight, with stars still showing. Long exposures look surreal.`,
    tip: 'ISO 400 to 800, 15 to 30 s. Keep the moon out of frame.' },
  { id: 'trails', title: 'Star trails',
    weight: c => (c.night && c.clearSky && (!c.moon || c.moon.ill < 0.4 || c.moon.now.alt < 0) ? 0.6 : 0),
    text: c => `A dark, clear night. Beyond the Milky Way, try star trails: point ${c.e.spot.lat < 0 ? 'south' : 'north'} and the stars circle the celestial pole.`,
    tip: 'Stack 100 or more 30 s frames, with a fully charged battery and a dew heater.' },
  { id: 'storm', title: 'Storm light',
    weight: c => (c.cape >= 800 && c.pp >= 40 ? 0.7 : 0),
    text: () => 'Unstable air with storms about. Watch for shafts of light under the cloud base, and dark skies over sunlit land.',
    tip: 'If you can hear thunder, you\'re close enough to be struck. Shoot from shelter.' },
  { id: 'soft', title: 'Go small and soft',
    weight: c => (!c.night && c.total >= 85 && (c.e.colour ?? 100) < 45 ? 0.6 : 0),
    text: () => 'Thick cloud gives soft, even light. Leave the big view and look for details and textures, waterfalls and forest, or think in black and white.',
    tip: 'A polariser cuts the glare off wet leaves and rocks.' },
];

// The best two or three ideas for a session, strongest first. Leaves out what the session is already about.
export function ideasFor(e, max = 3) {
  if (!e || e.type === 'seas') return [];
  const c = contextOf(e);
  const skip = new Set(e.topHunt === 'fog' ? ['mist'] : e.topHunt === 'storm' || e.topHunt === 'lightning' ? ['storm'] : []);
  return IDEAS.filter(i => !skip.has(i.id))
    .map(i => ({ i, w: (() => { try { return i.weight(c); } catch { return 0; } })() }))
    .filter(x => x.w > 0)
    .sort((a, b) => b.w - a.w)
    .slice(0, max)
    .map(({ i }) => ({ id: i.id, title: i.title, text: i.text(c), tip: i.tip }));
}
