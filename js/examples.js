// Tidelight: example spots (7.9.2). New users start with four real Victorian spots that show off what
// the app does, so the forecast isn't empty on day one. They're marked example: true, stay on this
// device (sync leaves them out), and can be kept as real spots or removed in one tap.
import { update, getState } from './storage.js?v=8.6.1';
import { uid } from './util.js?v=8.6.1';

const SEEDED = 'tidelight:examplesSeeded';

// Cape Woolamai's Big seas history: the storm swells of the last three years at The Pinnacles, so the
// Big seas forecast works straight away without reading three years of history first.
const WOOLAMAI_CLIM = { v: 1, at: 1795856903, top: 6, auto: true, years: 3, facing: 238, autoFacing: 238, storms: [
  { T: 11, h: 5.4, p: 155, t: 1725256800, dir: 246 }, { T: 11, h: 5, p: 136, t: 1724832000, dir: 246 }, { T: 11, h: 4.6, p: 118, t: 1785283200, dir: 236 },
  { T: 10, h: 4.9, p: 114, t: 1756501200, dir: 218 }, { T: 10, h: 4.7, p: 112, t: 1778187600, dir: 235 }, { T: 11, h: 4.5, p: 108, t: 1775948400, dir: 234 },
  { T: 11, h: 4.6, p: 108, t: 1783058400, dir: 242 }, { T: 11, h: 4.5, p: 108, t: 1746630000, dir: 239 }, { T: 11, h: 4.3, p: 99, t: 1784840400, dir: 230 },
  { T: 10, h: 4.3, p: 89, t: 1705568400, dir: 241 }, { T: 10, h: 4.1, p: 87, t: 1758326400, dir: 241 }, { T: 12, h: 3.8, p: 86, t: 1783933200, dir: 243 },
  { T: 9, h: 4.5, p: 83, t: 1721041200, dir: 214 }, { T: 11, h: 3.8, p: 83, t: 1726833600, dir: 241 }, { T: 13, h: 3.5, p: 80, t: 1759006800, dir: 233 },
  { T: 12, h: 3.6, p: 76, t: 1717135200, dir: 252 }, { T: 11, h: 3.8, p: 76, t: 1760076000, dir: 251 }, { T: 9, h: 4.1, p: 76, t: 1718128800, dir: 240 },
  { T: 11, h: 3.8, p: 75, t: 1750129200, dir: 246 }, { T: 10, h: 3.9, p: 74, t: 1765713600, dir: 235 }, { T: 10, h: 3.8, p: 70, t: 1750831200, dir: 229 },
  { T: 10, h: 3.7, p: 69, t: 1731877200, dir: 245 }, { T: 12, h: 3.5, p: 69, t: 1788944400, dir: 226 }, { T: 13, h: 3.3, p: 66, t: 1788469200, dir: 239 },
  { T: 10, h: 3.7, p: 66, t: 1766566800, dir: 233 }, { T: 10, h: 3.6, p: 66, t: 1743930000, dir: 237 }, { T: 10, h: 3.6, p: 64, t: 1758067200, dir: 247 },
  { T: 9, h: 3.8, p: 62, t: 1739610000, dir: 229 }, { T: 9, h: 3.6, p: 60, t: 1789462800, dir: 232 }, { T: 14, h: 3, p: 60, t: 1790056800, dir: 226 },
  { T: 10, h: 3.6, p: 59, t: 1709449200, dir: 224 }, { T: 11, h: 3.4, p: 58, t: 1742162400, dir: 225 }, { T: 10, h: 3.4, p: 57, t: 1708668000, dir: 238 },
  { T: 14, h: 2.9, p: 57, t: 1731153600, dir: 234 }, { T: 10, h: 3.4, p: 57, t: 1791277200, dir: 233 }, { T: 12, h: 3.1, p: 56, t: 1786600800, dir: 236 },
  { T: 10, h: 3.4, p: 56, t: 1787367600, dir: 238 },
] };

const base = { tide: 'any', facing: '', driveMin: '', accessPct: 40, tideAccess: false, accessBuffer: 30, events: ['sunrise', 'sunset'] };
export const EXAMPLE_SPOTS = [
  { ...base, id: 'ex-woolamai', photos: ['ex:woolamai'], name: 'Cape Woolamai (The Pinnacles)', lat: -38.55861, lon: 145.34258, coastal: true, fogMode: 'in',
    hunts: ['colour', 'storm', 'lightning', 'aurora', 'astro'], facing: 270, hikeKm: 3.2, hikeMin: 35, difficulty: 'moderate', maxSwell: 1.5,
    seas: { on: true, top: 6, facing: '', err: null, clim: WOOLAMAI_CLIM } },
  { ...base, id: 'ex-rainforest', photos: ['ex:rainforest'], name: 'Rainforest Gallery', lat: -37.7109, lon: 145.70935, coastal: false, fogMode: 'in',
    hunts: ['forest', 'waterfall', 'fog'], events: [], hikeKm: 0.3, hikeMin: 15, difficulty: 'moderate' },
  { ...base, id: 'ex-albertpark', photos: ['ex:albertpark'], name: 'Albert Park', lat: -37.84521, lon: 144.95711, coastal: false, fogMode: 'in',
    hunts: ['colour', 'fog'], hikeKm: 0.1, difficulty: 'easy' },
  { ...base, id: 'ex-grampians', photos: ['ex:grampians'], name: 'The Pinnacle (Grampians)', lat: -37.1604, lon: 142.51567, coastal: false, fogMode: 'above',
    hunts: ['colour', 'aurora', 'fog'], hikeKm: 4, hikeMin: 50, difficulty: 'moderate' },
];
export const EXAMPLE_NOTE = {
  'ex-woolamai': 'Shows Big seas: an alert when the swell is one of the biggest of the year. Also sunrise and sunset colour, storms, aurora and the Milky Way.',
  'ex-rainforest': 'Shows daytime sessions: soft rainforest light and waterfall flow after rain, plus fog.',
  'ex-albertpark': 'Shows sunrise and sunset colour over the lake, and fog in the city.',
  'ex-grampians': 'Shows sunrise and sunset from a summit, fog in the valleys below, and aurora.',
};

export const PHOTO_CREDIT = 'Photo: Tyson Waldron';
export const isExample = sp => !!sp?.example;
export const hasExamples = () => getState().spots.some(isExample);

// First run only: no spots yet, never welcomed, never seeded on this device.
export function seedExamplesIfNew() {
  try {
    if (localStorage.getItem(SEEDED) || localStorage.getItem('tidelight:welcomed') || getState().spots.length) return false;
    localStorage.setItem(SEEDED, '1');
  } catch { return false; }
  addExamples();
  return true;
}
export function addExamples() {
  update(s => {
    for (const ex of EXAMPLE_SPOTS) if (!s.spots.some(x => x.id === ex.id)) s.spots.push({ ...JSON.parse(JSON.stringify(ex)), example: true });
  });
}
export function removeExamples() {
  update(s => { s.spots = s.spots.filter(x => !isExample(x)); });
}
export function removeExample(id) {
  update(s => { s.spots = s.spots.filter(x => x.id !== id); });
}
// Keeping one makes it a normal spot: a fresh id, no example flag, so it syncs and can raise alerts.
export function keepExample(id) {
  let newId = null;
  update(s => {
    const sp = s.spots.find(x => x.id === id);
    if (!sp) return;
    newId = uid();
    delete sp.example;
    sp.id = newId;
    for (const p of s.plans) if (p.spotId === id) p.spotId = newId;
  });
  return newId;
}
