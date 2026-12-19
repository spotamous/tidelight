// Sky view: the live camera with the sun's path, the moon's path and phase, and the Milky Way drawn
// over it, at any time you scrub to. Uses the camera, the motion sensors and the compass; without
// them (a computer, or sensors refused) you drag to look around a drawn sky instead.
import { esc, fmtTime, toast, getPosition, compass, tzOffset, deviceOffset } from './util.js?v=8.21';

const D2R = Math.PI / 180, R2D = 180 / Math.PI;
const LENS_FOV = 67;                       // phone main camera, degrees across the long side of the frame
const MIN_DAY = 24 * 60;

/* ---------- where things are in the sky ---------- */
const azOf = rad => (rad * R2D + 180 + 360) % 360;   // SunCalc azimuth (from south, west +) to compass bearing
function sunAt(d, lat, lon) { const p = window.SunCalc.getPosition(d, lat, lon); return { az: azOf(p.azimuth), alt: p.altitude * R2D }; }
function moonAt(d, lat, lon) { const p = window.SunCalc.getMoonPosition(d, lat, lon); return { az: azOf(p.azimuth), alt: p.altitude * R2D }; }
// Right ascension / declination (degrees) to compass bearing and altitude.
function raDecToAltAz(ra, dec, d, lat, lon) {
  const days = d.getTime() / 864e5 - 10957.5;
  const lst = (280.16 + 360.9856235 * days + lon) * D2R;
  const H = lst - ra * D2R, de = dec * D2R, phi = lat * D2R;
  const alt = Math.asin(Math.sin(phi) * Math.sin(de) + Math.cos(phi) * Math.cos(de) * Math.cos(H));
  const az = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(phi) - Math.tan(de) * Math.cos(phi));
  return { az: (az * R2D + 180 + 360) % 360, alt: alt * R2D };
}
// 8.15: the bright planets, from JPL's approximate orbital elements (Standish, good for 1800 to 2050).
// Accurate to well under a degree, which is plenty for finding them and framing a shot.
const PLANET_EL = {   // a, e, I, L, long. perihelion, long. node, then their rates per century
  Mercury: [0.38709927, 0.20563593, 7.00497902, 252.2503235, 77.45779628, 48.33076593, 0.00000037, 0.00001906, -0.00594749, 149472.67411175, 0.16047689, -0.12534081],
  Venus: [0.72333566, 0.00677672, 3.39467605, 181.9790995, 131.60246718, 76.67984255, 0.0000039, -0.00004107, -0.0007889, 58517.81538729, 0.00268329, -0.27769418],
  Earth: [1.00000261, 0.01671123, -0.00001531, 100.46457166, 102.93768193, 0, 0.00000562, -0.00004392, -0.01294668, 35999.37244981, 0.32327364, 0],
  Mars: [1.52371034, 0.0933941, 1.84969142, -4.55343205, -23.94362959, 49.55953891, 0.00001847, 0.00007882, -0.00813131, 19140.30268499, 0.44441088, -0.29257343],
  Jupiter: [5.202887, 0.04838624, 1.30439695, 34.39644051, 14.72847983, 100.47390909, -0.00011607, -0.00013253, -0.00183714, 3034.74612775, 0.21252668, 0.20469106],
  Saturn: [9.53667594, 0.05386179, 2.48599187, 49.95424423, 92.59887831, 113.66242448, -0.0012506, -0.00050991, 0.00193609, 1222.49362201, -0.41897216, -0.28867794],
};
const PLANET_H = { Mercury: [-0.6, 0.038], Venus: [-4.47, 0.013], Mars: [-1.52, 0.016], Jupiter: [-9.4, 0.005], Saturn: [-9.3, 0.044] };   // brightness, and how it fades with phase
export const PLANET_COLOUR = { Mercury: '#E8DCC8', Venus: '#FFF6DC', Mars: '#FF9B70', Jupiter: '#FFE2B8', Saturn: '#F2D9A0' };
function helio(name, T) {
  const el = PLANET_EL[name], v = i => el[i] + el[i + 6] * T;
  const a = v(0), e = v(1), I = v(2) * D2R, L = v(3), wb = v(4), Om = v(5);
  const w = (wb - Om) * D2R, O = Om * D2R;
  let M = ((L - wb) % 360 + 540) % 360 - 180; M *= D2R;
  let E = M + e * Math.sin(M);
  for (let k = 0; k < 6; k++) E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
  const xp = a * (Math.cos(E) - e), yp = a * Math.sqrt(1 - e * e) * Math.sin(E);
  const cw = Math.cos(w), sw = Math.sin(w), cO = Math.cos(O), sO = Math.sin(O), cI = Math.cos(I), sI = Math.sin(I);
  return [(cw * cO - sw * sO * cI) * xp + (-sw * cO - cw * sO * cI) * yp, (cw * sO + sw * cO * cI) * xp + (-sw * sO + cw * cO * cI) * yp, sw * sI * xp + cw * sI * yp];
}
export function planetsAt(d) {
  const T = (d.getTime() / 864e5 + 2440587.5 - 2451545) / 36525, eps = 23.43928 * D2R;
  const E = helio('Earth', T), out = [];
  for (const name of ['Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn']) {
    const P = helio(name, T), g = [P[0] - E[0], P[1] - E[1], P[2] - E[2]];
    const x = g[0], y = g[1] * Math.cos(eps) - g[2] * Math.sin(eps), z = g[1] * Math.sin(eps) + g[2] * Math.cos(eps);
    const dist = Math.hypot(x, y, z), r = Math.hypot(...P), re = Math.hypot(...E);
    const phase = Math.acos(Math.max(-1, Math.min(1, (r * r + dist * dist - re * re) / (2 * r * dist)))) * R2D;
    const [H, k] = PLANET_H[name];
    out.push({ name, ra: (Math.atan2(y, x) * R2D + 360) % 360, dec: Math.asin(z / dist) * R2D, mag: Math.max(-4.9, H + 5 * Math.log10(r * dist) + k * phase) });
  }
  return out;
}
// Galactic longitude/latitude to RA/Dec (J2000). The core is l = 0.
function galToEq(l, b) {
  const L = l * D2R, B = b * D2R;
  const raNGP = 192.85948 * D2R, decNGP = 27.12825 * D2R, lNCP = 122.93192 * D2R;
  const sinDec = Math.sin(B) * Math.sin(decNGP) + Math.cos(B) * Math.cos(decNGP) * Math.cos(lNCP - L);
  const dec = Math.asin(sinDec);
  const y = Math.cos(B) * Math.sin(lNCP - L);
  const x = Math.sin(B) * Math.cos(decNGP) - Math.cos(B) * Math.sin(decNGP) * Math.cos(lNCP - L);
  return { ra: ((raNGP + Math.atan2(y, x)) * R2D + 360) % 360, dec: dec * R2D };
}
const CORE = galToEq(0, 0);

/* ---------- the Milky Way photo (7.7) ---------- */
// An all-sky panorama in galactic coordinates (the core in the middle, the plane across the centre,
// longitude increasing to the left), mapped onto the real sky pixel by pixel. Photo: ESO/S. Brunier
// (CC BY 4.0). Loaded the first time Sky view needs it, then kept by the service worker for offline use.
const MW_PHOTO = './img/milkyway.jpg?v=2';
const MW_TEX_W = 8192;   // the most detail kept (WebGL caps it at the phone's own limit)
// The panorama sits a touch off true galactic coordinates (measured on the Magellanic Clouds): nudge it back.
const MW_DL = -1.75 * D2R, MW_DB = 1.2 * D2R;
let mwTex = null, mwTexLoading = null;
function loadMwPhoto() {
  if (mwTex || mwTexLoading) return mwTexLoading;
  mwTexLoading = new Promise(resolve => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      try {
        const w = Math.min(MW_TEX_W, img.naturalWidth), h = Math.round(w * img.naturalHeight / img.naturalWidth);
        const c = document.createElement('canvas'); c.width = w; c.height = h;
        const x = c.getContext('2d', { willReadFrequently: true });
        x.drawImage(img, 0, 0, w, h);
        const id = x.getImageData(0, 0, w, h), d = id.data;
        // Keep the glow, drop the black: alpha from brightness, so the camera shows through the dark sky.
        for (let i = 0; i < d.length; i += 4) {
          const lum = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
          const a = Math.max(0, Math.min(1, (lum - 9) / 110));
          d[i + 3] = Math.round(255 * Math.pow(a, 0.8));
        }
        mwTex = { w, h, d, img: id };
      } catch { mwTex = null; }
      resolve(mwTex);
    };
    img.onerror = () => resolve(null);
    img.src = MW_PHOTO;
  });
  return mwTexLoading;
}

/* ---------- the Milky Way's shape ---------- */
// How wide (degrees either side of the plane) and how bright the band looks along galactic longitude l,
// roughly as it does to the eye from a dark site: broad and bright through Sagittarius and Scorpius,
// bright patches in Cygnus, Scutum and Carina, thin and faint towards Auriga.
const wrapL = l => ((l + 540) % 360) - 180;
const bump = (l, at, w) => Math.exp(-((wrapL(l - at) / w) ** 2));
const mwBright = l => Math.min(1, 0.22 + 0.78 * bump(l, 0, 32) + 0.42 * bump(l, 78, 14) + 0.32 * bump(l, 27, 8) + 0.36 * bump(l, -72, 13) + 0.18 * bump(l, -50, 18));
const mwWidth = l => 5 + 11 * bump(l, 0, 28) + 4 * bump(l, 78, 18) + 3 * bump(l, -72, 16);
// Dark lanes: the Great Rift (Cygnus down through Aquila to Ophiuchus, just north of the plane) and the Coalsack.
const RIFT = []; for (let l = 2; l <= 86; l += 2) RIFT.push([l, 1.6 + 1.2 * bump(l, 45, 30), (1.2 + 1.6 * bump(l, 30, 22)) * Math.sin(Math.PI * (l - 2) / 84)]);   // [l, centre b, half width], fading out at both ends
// Landmarks people look for. g: galactic [l, b]; or q: equatorial [RA, Dec] degrees (J2000).
const MW_SPOTS = [
  { n: 'Sagittarius Star Cloud', g: [1.5, -4], kind: 'cloud' },
  { n: 'Lagoon Nebula', g: [6.0, -1.2], kind: 'neb' },
  { n: 'Scutum Star Cloud', g: [27, -2.5], kind: 'cloud' },
  { n: 'Great Rift', g: [32, 3], kind: 'dark' },
  { n: 'Dark Horse', g: [358, 5.5], kind: 'dark' },
  { n: 'Antares, Rho Ophiuchi', q: [247.35, -26.43], kind: 'star' },
  { n: 'Carina Nebula', g: [287.6, -0.6], kind: 'neb' },
  { n: 'Southern Cross', q: [187.5, -60.0], kind: 'star' },
  { n: 'Coalsack', g: [301, -1], kind: 'dark' },
  { n: 'Alpha & Beta Centauri', q: [215.4, -60.6], kind: 'star' },
  { n: 'Large Magellanic Cloud', q: [80.9, -69.8], kind: 'gal' },
  { n: 'Small Magellanic Cloud', q: [13.2, -72.8], kind: 'gal' },
  { n: 'Cygnus, Northern Cross', g: [78, 2], kind: 'cloud' },
  { n: 'North America Nebula', g: [85.5, -1], kind: 'neb' },
  { n: 'Andromeda Galaxy', q: [10.68, 41.27], kind: 'gal' },
  { n: 'Galactic anticentre', g: [180, 0], kind: 'faint' },
  // More night sky targets: nebulae, clusters, bright stars and the pole, for planning a frame
  { n: 'Trifid Nebula', q: [270.6, -23.03], kind: 'neb' },
  { n: 'Eagle Nebula', q: [274.7, -13.8], kind: 'neb' },
  { n: 'Omega Centauri', q: [201.7, -47.48], kind: 'cluster' },
  { n: '47 Tucanae', q: [6.02, -72.08], kind: 'cluster' },
  { n: 'Jewel Box', q: [193.4, -60.37], kind: 'cluster' },
  { n: 'Tarantula Nebula', q: [84.68, -69.1], kind: 'neb' },
  { n: 'Orion Nebula', q: [83.82, -5.39], kind: 'neb' },
  { n: 'Orion\'s Belt', q: [84.05, -1.2], kind: 'star' },
  { n: 'Pleiades', q: [56.75, 24.12], kind: 'cluster' },
  { n: 'Hyades, Aldebaran', q: [68.98, 16.51], kind: 'cluster' },
  { n: 'Sirius', q: [101.29, -16.72], kind: 'star' },
  { n: 'Canopus', q: [95.99, -52.7], kind: 'star' },
  { n: 'Achernar', q: [24.43, -57.24], kind: 'star' },
  { n: 'Fomalhaut', q: [344.41, -29.62], kind: 'star' },
  { n: 'Arcturus', q: [213.92, 19.18], kind: 'star' },
  { n: 'Vega', q: [279.23, 38.78], kind: 'star' },
  { n: 'Altair', q: [297.7, 8.87], kind: 'star' },
  { n: 'Betelgeuse', q: [88.79, 7.41], kind: 'star' },
  { n: 'Rigel', q: [78.63, -8.2], kind: 'star' },
  { n: 'Spica', q: [201.3, -11.16], kind: 'star' },
  { n: 'Scorpius\' tail', q: [263.4, -37.1], kind: 'star' },
  { n: 'Helix Nebula', q: [337.41, -20.84], kind: 'neb' },
];
for (const sp of MW_SPOTS) { const e = sp.g ? galToEq(sp.g[0], sp.g[1]) : { ra: sp.q[0], dec: sp.q[1] }; sp.ra = e.ra; sp.dec = e.dec; }
const COALSACK = galToEq(301, -1);
const coreAt = (d, lat, lon) => raDecToAltAz(CORE.ra, CORE.dec, d, lat, lon);

// Magnetic declination, roughly, from reference points around Australia and New Zealand (degrees east).
// Calibrating on the sun or moon replaces this with a measured correction.
const DECL = [[-31.95, 115.86, -0.9], [-34.93, 138.6, 8.0], [-37.81, 144.96, 11.7], [-33.87, 151.21, 12.9], [-27.47, 153.03, 11.2],
  [-42.88, 147.33, 15.5], [-12.46, 130.84, 3.9], [-8.65, 115.22, 1.2], [-6.2, 106.85, 0.7], [-8.58, 116.1, 1.3], [-16.92, 145.77, 7.6], [-23.7, 133.88, 5.2], [-35.28, 149.13, 12.4],
  [-36.85, 174.76, 20.0], [-43.53, 172.63, 24.0], [-20.73, 139.49, 6.6], [-19.26, 146.82, 8.0], [-38.15, 144.36, 11.4],
  // further afield, for travellers (rounded; calibrating on the sun or moon is still the way to be exact)
  [43.65, -79.38, -10.0], [45.5, -73.57, -13.5], [44.65, -63.57, -16.5], [47.56, -52.71, -18.5], [49.9, -97.14, 1.5],
  [51.05, -114.07, 13.5], [53.55, -113.49, 13.9], [49.28, -123.12, 15.5], [60.72, -135.06, 18.0], [62.45, -114.37, 15.0],
  [61.2, -149.9, 14.5], [47.6, -122.33, 15.0], [37.77, -122.42, 12.9], [34.05, -118.24, 11.5], [39.74, -104.99, 7.5],
  [32.78, -96.8, 2.5], [41.88, -87.63, -3.5], [40.71, -74.0, -12.7], [25.76, -80.19, -6.5], [19.43, -99.13, 4.0], [21.3, -157.86, 9.0],
  [51.5, -0.13, 1.0], [48.86, 2.35, 1.8], [52.52, 13.4, 4.5], [40.4, -3.7, 0.5], [41.9, 12.5, 4.0], [59.9, 10.75, 4.0], [64.15, -21.94, -10.0],
  [-33.9, 18.4, -25.5], [-26.2, 28.05, -19.0], [35.68, 139.69, -8.0], [1.35, 103.8, 0.2], [-8.65, 115.2, 1.0], [28.6, 77.2, 1.0],
  [25.2, 55.3, 2.0], [-33.45, -70.67, 0.0], [-34.6, -58.4, -9.0], [-12.05, -77.04, -2.0], [-22.9, -43.2, -23.0]];
function declinationAt(lat, lon) {
  let wsum = 0, v = 0, nearest = Infinity;
  for (const [a, b, d] of DECL) {
    const km = Math.hypot((lat - a) * 111, (lon - b) * 111 * Math.cos(lat * D2R));
    nearest = Math.min(nearest, km);
    const w = 1 / Math.max(1, km) ** 2; wsum += w; v += w * d;
  }
  return nearest < 2500 ? { deg: v / wsum, known: true } : { deg: 0, known: false };
}

/* ---------- vectors ---------- */
const vec = (az, alt) => { const A = az * D2R, h = alt * D2R; return [Math.sin(A) * Math.cos(h), Math.cos(A) * Math.cos(h), Math.sin(h)]; };   // east, north, up
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const mix = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];

// The phone's axes in the world (east, north, up), from the W3C orientation angles.
function deviceBasis(alpha, beta, gamma) {
  const a = alpha * D2R, b = beta * D2R, g = gamma * D2R;
  const cA = Math.cos(a), sA = Math.sin(a), cB = Math.cos(b), sB = Math.sin(b), cG = Math.cos(g), sG = Math.sin(g);
  const x = [cA * cG - sA * sB * sG, cG * sA + cA * sB * sG, -cB * sG];
  const y = [-cB * sA, cA * cB, sB];
  const z = [cG * sA * sB + cA * sG, sA * sG - cA * cG * sB, cB * cG];
  return { x, y, z };
}

// 8.15: steadier sky. The old filter took 22% of every reading, so a phone held still still wandered with
// the compass's own noise (often a few degrees). Now the filter looks at how fast the view is changing:
// tiny changes (sensor noise while you hold still) are followed very slowly, so the sky sits still, and
// real turns are followed quickly, so it doesn't lag when you sweep across the sky.
export function steady(prev, fwd, up) {
  if (!prev) { const right = norm(cross(fwd, up)); up = norm(cross(right, fwd)); return { fwd, up, right, tf: fwd, tu: up, vel: [0, 0, 0] }; }
  // 1. A moderate low-pass takes the edge off the raw readings.
  const tf = norm(mix(prev.tf, fwd, 0.18)), tu = norm(mix(prev.tu, up, 0.18));
  // 2. How fast is it really turning? Frame-to-frame changes are averaged as a direction, so noise
  //    cancels out and only a steady turn reads as speed.
  const vel = mix(prev.vel, [tf[0] - prev.tf[0], tf[1] - prev.tf[1], tf[2] - prev.tf[2]], 0.3);
  const speed = Math.hypot(vel[0], vel[1], vel[2]) * R2D;   // degrees per frame
  // 3. Held still: the view doesn't move at all until the reading has really moved away (over 1.2°).
  const off = Math.acos(Math.max(-1, Math.min(1, dot(prev.fwd, tf)))) * R2D;
  const roll = Math.acos(Math.max(-1, Math.min(1, dot(prev.up, tu)))) * R2D;
  const resting = speed < 0.12 && off < 1.2 && roll < 2;
  const k = resting ? 0 : Math.min(0.75, 0.06 + speed * 0.6);
  fwd = norm(mix(prev.fwd, tf, k)); up = norm(mix(prev.up, tu, k));
  const right = norm(cross(fwd, up)); up = norm(cross(right, fwd));
  return { fwd, up, right, tf, tu, vel };
}

/* ---------- state ---------- */
let S = null;   // the open view

export async function openSkyAR(opts = {}) {
  if (S) closeSkyAR();
  const root = document.createElement('div');
  root.className = 'skyar';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', 'Sky view');
  root.innerHTML = `
    <video class="sa-video" playsinline muted autoplay></video>
    <canvas class="sa-canvas" aria-hidden="true"></canvas>
    <div class="sa-ring" aria-hidden="true"></div>
    <header class="sa-top">
      <button class="sa-btn round" data-sa="close" aria-label="Close Sky view"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg></button>
      <div class="sa-title"><b>Sky view</b><small class="sa-point" aria-live="off">–</small></div>
      <button class="sa-btn sa-layers-btn" data-sa="layers" aria-expanded="false"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true"><path d="M12 3.5l9 4.5-9 4.5-9-4.5z"/><path d="M3 12l9 4.5 9-4.5"/><path d="M3 16l9 4.5 9-4.5"/></svg><span>Layers</span></button>
    </header>
    <div class="sa-layers" hidden>
      <label><input type="checkbox" data-layer="sun" checked> Sun</label>
      <label><input type="checkbox" data-layer="moon" checked> Moon</label>
      <label><input type="checkbox" data-layer="mw" checked> Milky Way</label>
      <div class="sa-mwstyle" role="group" aria-label="Milky Way style"><button data-mwstyle="photo">Photo</button><button data-mwstyle="drawn">Drawn</button></div>
      <label class="sa-fov sa-mwop"><span>Milky Way strength <b class="num"><span data-mwopv></span>%</b></span><input type="range" min="15" max="100" step="5" data-mwop></label>
      <label><input type="checkbox" data-layer="mwnames" checked> Night sky targets</label>
      <label><input type="checkbox" data-layer="planets" checked> Planets</label>
      <label><input type="checkbox" data-layer="pole" checked> Celestial pole, for star trails</label>
      <label><input type="checkbox" data-layer="grid" checked> Grid</label>
      <label class="sa-fov"><span>Lens field of view <b class="num"><span data-fovv></span>°</b></span><input type="range" min="40" max="110" step="1" data-fov></label>
      <p class="sa-hint" data-decl></p>
      <p class="sa-hint">Milky Way photo: ESO/S. Brunier (CC BY 4.0).</p>
    </div>
    <div class="sa-banner" hidden></div>
    <div class="sa-cal" role="dialog" aria-label="Pick a date" hidden></div>
    <section class="sa-panel">
      <div class="sa-when"><b class="sa-time num">–</b><span class="sa-date">–</span></div>
      <input class="sa-slider" type="range" min="0" max="${MIN_DAY - 5}" step="5" aria-label="Time">
      <div class="sa-events"></div>
      <div class="sa-row">
        <button class="sa-btn" data-sa="prev" aria-label="Day before">‹</button>
        <button class="sa-btn sa-datepick" data-sa="pick" aria-haspopup="dialog" aria-label="Pick a date">–</button>
        <button class="sa-btn" data-sa="next" aria-label="Day after">›</button>
        <button class="sa-btn" data-sa="now">Now</button>
      </div>
      <div class="sa-row">
        <button class="sa-btn" data-sa="cal">Calibrate</button>
        <button class="sa-btn primary" data-sa="snap">Snapshot</button>
      </div>
    </section>
    <div class="sa-start">
      <h2>Sky view</h2>
      <p>Hold your phone up to see where the sun, the moon and the Milky Way will be, drawn over the camera. Scrub the time to see them move.</p>
      <p class="small">It needs your camera, motion sensors and location. Nothing is recorded.</p>
      <button class="btn primary" data-sa="start">Start</button>
      <button class="btn" data-sa="close">Not now</button>
    </div>`;
  document.body.appendChild(root);
  document.body.classList.add('skyar-open');
  const q = sel => root.querySelector(sel);
  const now = new Date();
  const start = opts.time ? new Date(opts.time * 1000) : now;
  zone = opts.tz || null;   // the place's time zone (a spot far away); otherwise the phone's
  S = {
    root, q, video: q('.sa-video'), canvas: q('.sa-canvas'), ctx: q('.sa-canvas').getContext('2d'),
    lat: opts.lat ?? null, lon: opts.lon ?? null, place: opts.name || null,
    mwStyle: (() => { try { return localStorage.getItem('tidelight:arMwStyle') || 'photo'; } catch { return 'photo'; } })(),
    mwOpacity: (() => { try { const v = Number(localStorage.getItem('tidelight:arMwOpacity')); return v > 0 && v <= 1 ? v : 0.5; } catch { return 0.5; } })(),
    layers: { sun: true, moon: true, mw: true, mwnames: localStorage.getItem('tidelight:arMwNames') !== '0', pole: localStorage.getItem('tidelight:arPole') !== '0', planets: localStorage.getItem('tidelight:arPlanets') !== '0', grid: true, ...(opts.layers || {}) },
    focus: opts.focus || null,          // 'moon' | 'sun' | 'core': open looking for it
    fov: Number(localStorage.getItem('tidelight:arFov')) || LENS_FOV,
    day: dayStart(start), minute: minuteOfWindow(start),
    basis: null, smooth: null, sensors: false, absolute: false, compassOffset: null, untrustedFrames: 0, jumpFrames: 0,
    manual: { az: 180, alt: 15 }, decl: 0, userCorr: Number(localStorage.getItem('tidelight:arCorr')) || 0, corrSet: !!localStorage.getItem('tidelight:arCorr'),
    calibrating: false, raf: 0, stream: null, cache: null, listeners: [],
  };
  // layers & lens
  root.querySelectorAll('[data-layer]').forEach(cb => { cb.checked = S.layers[cb.dataset.layer]; cb.onchange = () => { S.layers[cb.dataset.layer] = cb.checked; if (cb.dataset.layer === 'mwnames') { try { localStorage.setItem('tidelight:arMwNames', cb.checked ? '1' : '0'); } catch {} } if (cb.dataset.layer === 'pole') { try { localStorage.setItem('tidelight:arPole', cb.checked ? '1' : '0'); } catch {} } if (cb.dataset.layer === 'planets') { try { localStorage.setItem('tidelight:arPlanets', cb.checked ? '1' : '0'); } catch {} } }; });
  const styleBtns = root.querySelectorAll('[data-mwstyle]');
  const showStyle = () => { styleBtns.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.mwstyle === S.mwStyle))); q('.sa-mwop').hidden = S.mwStyle !== 'photo'; };
  styleBtns.forEach(b => b.onclick = () => { S.mwStyle = b.dataset.mwstyle; try { localStorage.setItem('tidelight:arMwStyle', S.mwStyle); } catch {} if (S.mwStyle === 'photo') loadMwPhoto().then(t => { if (!t) toast('Couldn\'t load the Milky Way photo. Showing the drawn one.'); }); showStyle(); });
  showStyle();
  const opIn = q('[data-mwop]'); opIn.value = Math.round(S.mwOpacity * 100); q('[data-mwopv]').textContent = opIn.value;
  opIn.oninput = () => { S.mwOpacity = Number(opIn.value) / 100; q('[data-mwopv]').textContent = opIn.value; try { localStorage.setItem('tidelight:arMwOpacity', S.mwOpacity); } catch {} };
  if (S.mwStyle === 'photo') loadMwPhoto();
  const fovIn = q('[data-fov]'); fovIn.value = S.fov; q('[data-fovv]').textContent = S.fov;
  fovIn.oninput = () => { S.fov = Number(fovIn.value); q('[data-fovv]').textContent = S.fov; try { localStorage.setItem('tidelight:arFov', S.fov); } catch {} };
  root.addEventListener('click', onClick);
  const sl = q('.sa-slider');
  sl.value = S.minute;
  sl.oninput = () => { S.minute = Number(sl.value); S.cache = null; updateTimeUI(); };
  q('.sa-cal').addEventListener('click', onCalClick);
  // drag to look (no sensors), and to fine-tune after calibrating
  let drag = null;
  S.canvas.addEventListener('pointerdown', e => { if (!S.sensors) { drag = { x: e.clientX, y: e.clientY, az: S.manual.az, alt: S.manual.alt }; S.canvas.setPointerCapture(e.pointerId); } });
  S.canvas.addEventListener('pointermove', e => {
    if (!drag) return;
    const k = S.fov / Math.max(innerWidth, innerHeight);
    S.manual.az = (drag.az - (e.clientX - drag.x) * k + 360) % 360;
    S.manual.alt = Math.max(-30, Math.min(85, drag.alt + (e.clientY - drag.y) * k));
  });
  S.canvas.addEventListener('pointerup', () => { drag = null; });
  updateTimeUI();
  if (opts.autostart) startAR();
}

// Times are shown in the place's own time zone: the phone's when you're standing there, the spot's
// when you open Sky view for a spot somewhere else.
let zone = null;
const offAt = sec => tzOffset(zone, sec) ?? deviceOffset(sec);
const hhmm = d => fmtTime(d.getTime() / 1000, offAt(d.getTime() / 1000));
const localDay = d => new Date((d.getTime() / 1000 + offAt(d.getTime() / 1000)) * 1000);   // read with getUTC*
function dayStart(d) {   // the night's window runs noon to noon, local to the place
  const sec = d.getTime() / 1000, off = offAt(sec);
  let mid = Math.floor((sec + off) / 86400) * 86400 - off;
  if (sec - mid < 12 * 3600) mid -= 86400;
  return new Date((mid + 12 * 3600) * 1000);
}
function minuteOfWindow(d) { return Math.max(0, Math.min(MIN_DAY - 5, Math.round((d - dayStart(d)) / 60000 / 5) * 5)); }
const selTime = () => new Date(S.day.getTime() + S.minute * 60000);

async function onClick(e) {
  const b = e.target.closest('[data-sa]');
  if (!b) return;
  const act = b.dataset.sa;
  if (act === 'close') return closeSkyAR();
  if (act === 'start') return startAR();
  if (act === 'layers') { const p = S.q('.sa-layers'); p.hidden = !p.hidden; b.setAttribute('aria-expanded', String(!p.hidden)); return; }
  if (act === 'now') { const n = new Date(); S.day = dayStart(n); S.minute = minuteOfWindow(n); S.cache = null; updateTimeUI(); return; }
  if (act === 'prev' || act === 'next') { S.day = new Date(S.day.getTime() + (act === 'next' ? 864e5 : -864e5)); S.cache = null; updateTimeUI(); return; }
  if (act === 'pick') return openCal();
  if (act === 'cal') return calibrate();
  if (act === 'setcal') return setCalibration();
  if (act === 'resetcal') { S.userCorr = 0; S.corrSet = false; try { localStorage.removeItem('tidelight:arCorr'); } catch {} hideBanner(); toast('Calibration cleared.'); return; }
  if (act === 'snap') return snapshot();
  const ev = e.target.closest('[data-at]');
  if (ev) { const d = new Date(Number(ev.dataset.at)); S.day = dayStart(d); S.minute = minuteOfWindow(d); S.cache = null; updateTimeUI(); }
}
// event chips are buttons with data-at, routed here too
function onEventChip(e) { const ev = e.target.closest('[data-at]'); if (!ev) return; const d = new Date(Number(ev.dataset.at)); S.day = dayStart(d); S.minute = minuteOfWindow(d); S.cache = null; updateTimeUI(); }

async function startAR() {
  const start = S.q('.sa-start');
  start.querySelector('[data-sa="start"]').disabled = true;
  // 1. motion sensors (iOS asks, and must be asked from the tap)
  let motionOK = true;
  try {
    if (window.DeviceOrientationEvent && typeof DeviceOrientationEvent.requestPermission === 'function') {
      motionOK = (await DeviceOrientationEvent.requestPermission()) === 'granted';
    }
  } catch { motionOK = false; }
  // 2. camera
  try {
    S.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
    S.video.srcObject = S.stream;
    await S.video.play().catch(() => {});
  } catch { S.root.classList.add('no-camera'); }
  // 3. where you are
  if (S.lat == null) {
    try { const p = await getPosition(); S.lat = p.lat; S.lon = p.lon; }
    catch (err) { toast(`${err.message} Using home instead.`, 4000); const home = JSON.parse(localStorage.getItem('tidelight:v1') || '{}')?.settings?.home; if (home) { S.lat = home.lat; S.lon = home.lon; } else { S.lat = -37.81; S.lon = 144.96; } }
  }
  const dc = declinationAt(S.lat, S.lon);
  S.decl = dc.deg;
  S.q('[data-decl]').textContent = dc.known
    ? `Compass corrected by ${S.decl >= 0 ? '+' : ''}${S.decl.toFixed(1)}° for magnetic north here.${S.corrSet ? ' Plus your calibration.' : ' Calibrate on the sun or moon for best accuracy.'}`
    : 'Calibrate on the sun or moon: the compass correction for this area isn\'t known.';
  start.remove();
  S.cache = null; updateTimeUI();
  listenSensors();   // always listen: some browsers send readings even when the permission prompt says no
  // if no sensor data turns up, fall back to drag-to-look
  setTimeout(() => {
    if (!S || S.sensors) return;
    S.root.classList.add('manual');
    if (S.focus) { const t = focusTarget(); if (t) { S.manual.az = t.az; S.manual.alt = Math.max(5, Math.min(60, t.alt)); } }
    const why = !motionOK ? 'Motion access was turned off, so the view can\'t follow your phone.' : 'No motion sensors here.';
    showBanner(`${S.root.classList.contains('no-camera') ? 'No camera, so this is a drawn sky. ' : ''}${why} Drag to look around.`, 5000);
  }, 1500);
  loop();
}

function listenSensors() {
  const onOri = e => {
    if (e.beta == null || e.gamma == null) return;
    let alpha = e.alpha ?? 0;
    if (e.webkitCompassHeading != null && !isNaN(e.webkitCompassHeading)) {
      // iOS: alpha is the gyro (smooth, but starts wherever the phone was); webkitCompassHeading is magnetic.
      // Keep a slowly-smoothed offset between them, but only learn it while the compass can be trusted:
      // with the camera tipped well up (screen facing the ground) iOS's heading wobbles and can flip 180°,
      // which used to drag the whole sky round. Up there we just ride the gyro on the last good offset.
      const camAlt = Math.asin(Math.max(-1, Math.min(1, Math.cos(e.beta * D2R) * Math.cos(e.gamma * D2R)))) / D2R * -1;
      const acc = e.webkitCompassAccuracy;
      const trusted = camAlt < 45 && camAlt > -75 && !(acc < 0) && !(acc > 35);
      const want = (360 - e.webkitCompassHeading - alpha + 720) % 360;
      if (S.compassOffset == null) {
        if (trusted || S.untrustedFrames++ > 90) S.compassOffset = want;   // first fix (or give up waiting after ~1.5 s)
        else return;
      } else if (trusted) {
        const d = ((want - S.compassOffset + 540) % 360) - 180;
        if (Math.abs(d) > 25) {
          // a big jump: believe it only if it holds for a moment (a real recalibration), not a single glitch
          S.jumpFrames = (S.jumpFrames || 0) + 1;
          if (S.jumpFrames > 30) { S.compassOffset = want; S.jumpFrames = 0; }
        } else {
          // 8.15: the magnetic heading wobbles a few degrees even with the phone still, and following it
          // dragged the whole sky about. Small differences are now learned very slowly.
          S.jumpFrames = 0;
          const gain = Math.abs(d) < 4 ? 0.002 : 0.012;
          S.compassOffset = (S.compassOffset + d * gain + 360) % 360;
        }
      }
      alpha = alpha + S.compassOffset;
    } else if (S.absolute && !e.absolute) {
      return;   // Android sends both; once we have the absolute stream, ignore the relative one so they don't fight
    } else if (!e.absolute && !S.absolute) {
      return;   // a relative-only alpha can't point anywhere real
    }
    S.sensors = true; S.root.classList.remove('manual');
    S.basis = deviceBasis(alpha, e.beta, e.gamma);
  };
  const onAbs = e => { S.absolute = true; onOri({ ...e, absolute: true, alpha: e.alpha, beta: e.beta, gamma: e.gamma }); };
  window.addEventListener('deviceorientationabsolute', onAbs);
  window.addEventListener('deviceorientation', onOri);
  S.listeners.push(['deviceorientationabsolute', onAbs], ['deviceorientation', onOri]);
}

export function closeSkyAR() {
  if (!S) return;
  cancelAnimationFrame(S.raf);
  S.listeners.forEach(([t, f]) => window.removeEventListener(t, f));
  if (S.stream) S.stream.getTracks().forEach(t => t.stop());
  S.root.remove();
  document.body.classList.remove('skyar-open');
  S = null;
}

/* ---------- the camera's frame in the world ---------- */
// right, up and forward (into the scene), east/north/up, with the compass corrected.
function cameraFrame() {
  let right, up, fwd;
  if (S.sensors && S.basis) {
    const { x, y, z } = S.basis;
    const ang = (screen.orientation?.angle ?? window.orientation ?? 0) * D2R;
    right = [x[0] * Math.cos(ang) - y[0] * Math.sin(ang), x[1] * Math.cos(ang) - y[1] * Math.sin(ang), x[2] * Math.cos(ang) - y[2] * Math.sin(ang)];
    up = [x[0] * Math.sin(ang) + y[0] * Math.cos(ang), x[1] * Math.sin(ang) + y[1] * Math.cos(ang), x[2] * Math.sin(ang) + y[2] * Math.cos(ang)];
    fwd = [-z[0], -z[1], -z[2]];
    // smooth out sensor jitter, then square the axes up again (8.15: heavier when the phone is still)
    S.smooth = steady(S.smooth, fwd, up);
    ({ fwd, up, right } = S.smooth);
    // compass correction: rotate the frame about the vertical by the declination and your calibration
    const c = (S.decl + S.userCorr) * D2R;
    const rot = v => [v[0] * Math.cos(c) + v[1] * Math.sin(c), -v[0] * Math.sin(c) + v[1] * Math.cos(c), v[2]];
    return { right: rot(right), up: rot(up), fwd: rot(fwd) };
  }
  fwd = vec(S.manual.az, S.manual.alt);
  right = norm(cross(fwd, [0, 0, 1]));
  up = norm(cross(right, fwd));
  return { right, up, fwd };
}
const pointing = f => ({ az: (Math.atan2(f.fwd[0], f.fwd[1]) * R2D + 360) % 360, alt: Math.asin(Math.max(-1, Math.min(1, f.fwd[2]))) * R2D });

/* ---------- drawing ---------- */
// The Milky Way photo, mapped onto the sky: each pixel of a small hidden canvas looks up its own patch
// of the panorama (view direction → galactic l, b), then the canvas is scaled up over the camera.
// The directions change linearly across the screen, so each pixel costs a few multiplications.
// Sharp version: the phone's graphics chip does the lookup for every screen pixel, with smooth filtering.
// Falls back to the small-canvas version below if WebGL 2 isn't there.
const MW_VS = `#version 300 es
in vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }`;
const MW_FS = `#version 300 es
precision highp float;
uniform sampler2D tex; uniform vec3 gBase, gDi, gDj; uniform vec3 upBDJ; uniform float hpx, opacity, dl, db;
out vec4 o;
const float PI = 3.14159265358979;
void main() {
  vec2 q = vec2(gl_FragCoord.x, hpx - gl_FragCoord.y);
  vec3 g = gBase + q.x * gDi + q.y * gDj;
  float len = length(g);
  float up = (upBDJ.x + q.x * upBDJ.y + q.y * upBDJ.z) / len;
  if (up < -0.035) { o = vec4(0.0); return; }
  float fade = clamp((up + 0.035) / 0.07, 0.0, 1.0);
  float l = atan(g.y, g.x) + dl, b = asin(clamp(g.z / len, -1.0, 1.0)) + db;
  vec2 uv = vec2(fract(0.5 - l / (2.0 * PI)), clamp(0.5 - b / PI, 0.0, 1.0));
  // the seam at the back of the panorama: take the smaller of the two possible steps for the filtering
  vec2 uv2 = vec2(fract(uv.x + 0.5), uv.y);
  vec2 dx = dFdx(uv), dy = dFdy(uv), dx2 = dFdx(uv2), dy2 = dFdy(uv2);
  if (abs(dx2.x) < abs(dx.x)) dx.x = dx2.x;
  if (abs(dy2.x) < abs(dy.x)) dy.x = dy2.x;
  o = textureGrad(tex, uv, dx, dy) * opacity * fade;
}`;
let mwGL = null;   // { c, gl, loc, ok, texFor, max }
function mwGLInit() {
  if (mwGL) return mwGL.ok ? mwGL : null;
  mwGL = { ok: false };
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2', { premultipliedAlpha: true, alpha: true, antialias: false });
    if (!gl) return null;
    const sh = (type, src) => { const x = gl.createShader(type); gl.shaderSource(x, src); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x)); return x; };
    const prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, MW_VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, MW_FS));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    gl.useProgram(prog);
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const ap = gl.getAttribLocation(prog, 'p'); gl.enableVertexAttribArray(ap); gl.vertexAttribPointer(ap, 2, gl.FLOAT, false, 0, 0);
    const loc = {}; ['tex', 'gBase', 'gDi', 'gDj', 'upBDJ', 'hpx', 'opacity', 'dl', 'db'].forEach(n => { loc[n] = gl.getUniformLocation(prog, n); });
    c.addEventListener('webglcontextlost', e => { e.preventDefault(); mwGL = { ok: false }; });
    Object.assign(mwGL, { c, gl, loc, ok: true, texFor: null, max: gl.getParameter(gl.MAX_TEXTURE_SIZE) });
    return mwGL;
  } catch { mwGL = { ok: false }; return null; }
}
function mwGLTexture(G, T) {
  if (G.texFor === T) return true;
  if (!T.img) return false;
  const gl = G.gl;
  let src = T.img;
  if (T.w > G.max) {   // bigger than this phone allows: scale it down once
    const w = G.max, h = Math.round(w * T.h / T.w), c = document.createElement('canvas'); c.width = w; c.height = h;
    const t = document.createElement('canvas'); t.width = T.w; t.height = T.h; t.getContext('2d').putImageData(T.img, 0, 0);
    c.getContext('2d').drawImage(t, 0, 0, w, h); src = c;
  }
  const tex = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const ext = gl.getExtension('EXT_texture_filter_anisotropic');
  if (ext) gl.texParameterf(gl.TEXTURE_2D, ext.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(ext.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
  G.texFor = T;
  return true;
}
function drawMwPhotoGL(g, P, f, fpx, W, H, dark) {
  const G = mwGLInit();
  if (!G || !mwGLTexture(G, mwTex)) return false;
  const gl = G.gl, dpr = Math.min(2, devicePixelRatio || 1), wd = Math.round(W * dpr), hd = Math.round(H * dpr);
  if (G.c.width !== wd || G.c.height !== hd) { G.c.width = wd; G.c.height = hd; }
  gl.viewport(0, 0, wd, hd);
  const [gx, gy, gz] = P.galAxes, cx = W / 2, cy = H / 2;
  // direction to device pixel (x, y from the top) = base + x·di + y·dj, in east/north/up
  const base = [0, 1, 2].map(k => f.fwd[k] - (cx / fpx) * f.right[k] + (cy / fpx) * f.up[k]);
  const di = [0, 1, 2].map(k => f.right[k] / (fpx * dpr)), dj = [0, 1, 2].map(k => -f.up[k] / (fpx * dpr));
  const Gv = v => [dot(v, gx), dot(v, gy), dot(v, gz)];
  const L = G.loc;
  gl.uniform3fv(L.gBase, Gv(base)); gl.uniform3fv(L.gDi, Gv(di)); gl.uniform3fv(L.gDj, Gv(dj));
  gl.uniform3f(L.upBDJ, base[2], di[2], dj[2]);
  gl.uniform1f(L.hpx, hd);
  gl.uniform1f(L.opacity, S.mwOpacity * (0.55 + 0.45 * dark));
  gl.uniform1f(L.dl, MW_DL); gl.uniform1f(L.db, MW_DB);
  gl.uniform1i(L.tex, 0);
  gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  g.drawImage(G.c, 0, 0, W, H);
  return true;
}
function drawMwPhoto(g, P, f, fpx, W, H, dark) {
  if (drawMwPhotoGL(g, P, f, fpx, W, H, dark)) return;
  if (!mwTex.d) return;
  const T = mwTex, K = 3, ow = Math.ceil(W / K), oh = Math.ceil(H / K);
  const off = S.mwPhotoCanvas || (S.mwPhotoCanvas = document.createElement('canvas'));
  if (off.width !== ow || off.height !== oh) { off.width = ow; off.height = oh; S.mwPhotoImg = null; }
  const o = off.getContext('2d');
  const img = S.mwPhotoImg || (S.mwPhotoImg = o.createImageData(ow, oh));
  const out = img.data;
  const [gx, gy, gz] = P.galAxes, cx = W / 2, cy = H / 2;
  // direction to pixel (i, j) = base + i·di + j·dj, in east/north/up
  const base = [0, 1, 2].map(k => f.fwd[k] + ((K / 2 - cx) / fpx) * f.right[k] - ((K / 2 - cy) / fpx) * f.up[k]);
  const di = [0, 1, 2].map(k => (K / fpx) * f.right[k]), dj = [0, 1, 2].map(k => -(K / fpx) * f.up[k]);
  const G = v => [dot(v, gx), dot(v, gy), dot(v, gz)];
  const gb = G(base), gi = G(di), gj = G(dj);
  const opacity = S.mwOpacity * (0.55 + 0.45 * dark);
  const tw = T.w, th = T.h, td = T.d, inv2pi = 1 / (2 * Math.PI), invpi = 1 / Math.PI;
  let p = 0;
  for (let j = 0; j < oh; j++) {
    let x0 = gb[0] + j * gj[0], y0 = gb[1] + j * gj[1], z0 = gb[2] + j * gj[2];
    let u0 = base[2] + j * dj[2];   // the 'up' part of the direction, for the horizon
    for (let i = 0; i < ow; i++, p += 4) {
      const x = x0 + i * gi[0], y = y0 + i * gi[1], z = z0 + i * gi[2];
      const len = Math.sqrt(x * x + y * y + z * z);
      const up = (u0 + i * di[2]) / len;          // sine of the altitude
      if (up < -0.035) { out[p + 3] = 0; continue; }
      const fade = up < 0.035 ? (up + 0.035) / 0.07 : 1;
      const l = Math.atan2(y, x) + MW_DL, b = Math.asin(z / len) + MW_DB;
      // panorama: l = 0 in the middle, increasing to the left; b = +90 at the top
      let tx = ((0.5 - l * inv2pi) * tw) | 0; tx = ((tx % tw) + tw) % tw;
      const ty = Math.min(th - 1, Math.max(0, ((0.5 - b * invpi) * th) | 0));
      const q = (ty * tw + tx) * 4;
      out[p] = td[q]; out[p + 1] = td[q + 1]; out[p + 2] = td[q + 2];
      out[p + 3] = td[q + 3] * opacity * fade;
    }
  }
  o.putImageData(img, 0, 0);
  g.save(); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.drawImage(off, 0, 0, ow * K, oh * K); g.restore();
}
function loop() {
  if (!S) return;
  draw();
  S.raf = requestAnimationFrame(loop);
}
function computePaths() {
  const { lat, lon } = S;
  const t0 = S.day.getTime(), sel = selTime();
  const SC = window.SunCalc;
  const out = { sun: [], moon: [], core: [], band: [] };
  for (let m = 0; m <= MIN_DAY; m += 10) {
    const d = new Date(t0 + m * 60000);
    const hour = m % 60 === 0;
    out.sun.push({ ...sunAt(d, lat, lon), d, hour });
    out.moon.push({ ...moonAt(d, lat, lon), d, hour });
    out.core.push({ ...coreAt(d, lat, lon), d, hour });
  }
  for (let l = -180; l <= 180; l += 3) { const eq = galToEq(l, 0); out.band.push({ ...raDecToAltAz(eq.ra, eq.dec, sel, lat, lon), l }); }
  // the band's edges at three depths (for a soft falloff), the dark lanes, and the landmarks
  const at = (l, b) => { const eq = galToEq(l, b); return raDecToAltAz(eq.ra, eq.dec, sel, lat, lon); };
  // Each layer is one continuous shape (no joins to show): the whole band at five depths for a soft
  // edge, plus the bright regions as extra shapes that taper away at their ends.
  const strip = (from, to, wfn, alpha) => { const up = [], dn = []; for (let l = from; l <= to; l += 2) { const w = wfn(l); up.push(at(l, w)); dn.push(at(l, -w)); } return { up, dn, alpha }; };
  const taper = (l, from, to) => Math.sin(Math.PI * Math.min(1, Math.max(0, (l - from) / (to - from))));
  out.strips = [
    ...[1.15, 0.9, 0.68, 0.48, 0.28].map(k => strip(-180, 180, l => mwWidth(l) * k, 0.022)),
    strip(-42, 42, l => 13 * taper(l, -42, 42), 0.05), strip(-22, 22, l => 8 * taper(l, -22, 22), 0.05), strip(-4, 9, l => 6 * taper(l, -4, 9), 0.04),
    strip(58, 98, l => 7 * taper(l, 58, 98), 0.05), strip(-96, -52, l => 6 * taper(l, -96, -52), 0.045), strip(21, 34, l => 4.5 * taper(l, 21, 34), 0.045),
  ];
  // The galactic axes as east/north/up vectors at this moment: turns any view direction into galactic l, b.
  const gv = (l, b) => { const p = at(l, b); return vec(p.az, p.alt); };
  out.galAxes = [gv(0, 0), gv(90, 0), gv(0, 90)];
  out.rift = RIFT.map(([l, b, w]) => ({ l, up: at(l, b + w), dn: at(l, b - w) }));
  out.coalsack = raDecToAltAz(COALSACK.ra, COALSACK.dec, sel, lat, lon);
  out.mwSpots = MW_SPOTS.map(sp => ({ ...sp, ...raDecToAltAz(sp.ra, sp.dec, sel, lat, lon) }));
  out.planets = planetsAt(sel).map(pl => ({ ...pl, ...raDecToAltAz(pl.ra, pl.dec, sel, lat, lon) }));
  out.selSun = sunAt(sel, lat, lon); out.selMoon = moonAt(sel, lat, lon); out.selCore = coreAt(sel, lat, lon);
  out.illum = SC.getMoonIllumination(sel);
  out.sunDark = out.selSun.alt < -18;
  return out;
}
function draw() {
  const c = S.canvas, g = S.ctx;
  const dpr = Math.min(2, devicePixelRatio || 1), W = innerWidth, H = innerHeight;
  if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); c.style.width = W + 'px'; c.style.height = H + 'px'; }
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, W, H);
  if (S.lat == null) return;
  if (!S.cache) S.cache = computePaths();
  const P = S.cache;
  const f = cameraFrame();
  const pt = pointing(f);
  S.q('.sa-point').textContent = `${Math.round(pt.az)}° ${compass(pt.az)}, ${pt.alt >= 0 ? '' : '−'}${Math.abs(Math.round(pt.alt))}° ${pt.alt >= 0 ? 'up' : 'down'}`;
  // the camera image covers the screen: work out its focal length in screen pixels
  const vw = S.video.videoWidth || 0, vh = S.video.videoHeight || 0;
  let fpx;
  if (vw && vh && !S.root.classList.contains('no-camera')) {
    const scale = Math.max(W / vw, H / vh);
    fpx = (Math.max(vw, vh) * scale / 2) / Math.tan(S.fov / 2 * D2R);
  } else fpx = (Math.max(W, H) / 2) / Math.tan(S.fov / 2 * D2R);
  const cx = W / 2, cy = H / 2;
  const proj = (az, alt) => {
    const w = vec(az, alt);
    const z = dot(w, f.fwd);
    if (z <= 0.02) return null;
    return { x: cx + fpx * dot(w, f.right) / z, y: cy - fpx * dot(w, f.up) / z, z };
  };
  const inView = p => p && p.x > -200 && p.x < W + 200 && p.y > -200 && p.y < H + 200;
  const line = (pts, style, width, dash) => {
    g.save(); g.strokeStyle = style; g.lineWidth = width; g.lineJoin = 'round'; g.lineCap = 'round'; if (dash) g.setLineDash(dash);
    g.beginPath(); let pen = false, last = null;
    for (const p of pts) {
      if (!p || (last && Math.hypot(p.x - last.x, p.y - last.y) > W)) { pen = false; last = p; continue; }
      if (!pen) { g.moveTo(p.x, p.y); pen = true; } else g.lineTo(p.x, p.y);
      last = p;
    }
    g.stroke(); g.restore();
  };
  const label = (t, x, y, opt = {}) => {
    // every name on the sky in the app's serif, with a soft dark glow behind it to read over stars
    g.save(); g.font = `400 ${(opt.size || 12) + (opt.serif ? 0 : 3)}px "Instrument Serif", Georgia, serif`; g.textAlign = opt.align || 'left'; g.textBaseline = 'middle';
    g.shadowColor = 'rgba(0,0,0,.85)'; g.shadowBlur = 6; g.lineWidth = 2.5; g.strokeStyle = 'rgba(0,0,0,.4)'; g.strokeText(t, x, y); g.fillStyle = opt.color || '#F4EFE7'; g.fillText(t, x, y); g.restore();
  };
  const hm = d => hhmm(d).replace(':00', '');

  // grid: the horizon, altitude rings, compass points
  if (S.layers.grid) {
    const hz = []; for (let a = 0; a <= 360; a += 2) hz.push(proj(a, 0));
    line(hz, 'rgba(255,255,255,.75)', 2);
    for (const alt of [30, 60]) { const r = []; for (let a = 0; a <= 360; a += 3) r.push(proj(a, alt)); line(r, 'rgba(255,255,255,.22)', 1, [4, 6]); }
    for (let a = 0; a < 360; a += 15) {
      const p = proj(a, 0), p2 = proj(a, a % 45 === 0 ? 2.2 : 1.1);
      if (!p || !p2 || !inView(p)) continue;
      g.save(); g.strokeStyle = 'rgba(255,255,255,.75)'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(p2.x, p2.y); g.stroke(); g.restore();
      if (a % 45 === 0) label(compass(a), p.x, p.y + 16, { align: 'center', size: 15, weight: 700 });
      else label(`${a}°`, p.x, p.y + 14, { align: 'center', size: 10, color: 'rgba(244,239,231,.75)' });
    }
    for (const alt of [30, 60]) { const p = proj(pt.az, alt); if (p && inView(p)) label(`${alt}°`, p.x + 6, p.y - 8, { size: 10, color: 'rgba(244,239,231,.6)' }); }
  }
  // the Milky Way: a soft band along the galactic plane, the core, and the core's path through the night
  if (S.layers.mw) {
    const dark = P.sunDark ? 1 : P.selSun.alt < -6 ? 0.7 : 0.45;
    if (S.mwStyle === 'photo' && !mwTex) loadMwPhoto();
    if (S.mwStyle === 'photo' && mwTex) drawMwPhoto(g, P, f, fpx, W, H, dark);
    else {
    // The band itself: soft layers whose width and brightness follow the real Milky Way. It's drawn
    // brighter once it's properly dark, the way it actually appears.
    // Drawn small on a hidden canvas, then scaled up: the scaling blurs it into a smooth glow
    // with no seams between the pieces (and it's quicker to draw).
    const K = 5, ow = Math.ceil(W / K), oh = Math.ceil(H / K);
    const off = S.mwCanvas || (S.mwCanvas = document.createElement('canvas'));
    if (off.width !== ow || off.height !== oh) { off.width = ow; off.height = oh; }
    const o = off.getContext('2d');
    o.setTransform(1, 0, 0, 1, 0, 0); o.clearRect(0, 0, ow, oh); o.setTransform(1 / K, 0, 0, 1 / K, 0, 0);
    const quad = (pts, col) => { o.fillStyle = col; o.beginPath(); o.moveTo(pts[0].x, pts[0].y); for (let i = 1; i < pts.length; i++) o.lineTo(pts[i].x, pts[i].y); o.closePath(); o.fill(); };
    for (const st of P.strips) {
      // split into runs that are all in front of the camera, and fill each run as one shape
      o.fillStyle = `rgba(206,212,255,${(st.alpha * dark).toFixed(4)})`;
      let run = [];
      const flush = () => {
        if (run.length > 1) { o.beginPath(); run.forEach(([u], i) => (i ? o.lineTo(u.x, u.y) : o.moveTo(u.x, u.y))); for (let i = run.length - 1; i >= 0; i--) o.lineTo(run[i][1].x, run[i][1].y); o.closePath(); o.fill(); }
        run = [];
      };
      for (let i = 0; i < st.up.length; i++) {
        const a = st.up[i], d = st.dn[i];
        const pa = a.alt > -6 ? proj(a.az, a.alt) : null, pd = d.alt > -6 ? proj(d.az, d.alt) : null;
        const prev = run[run.length - 1];
        if (!pa || !pd || (prev && Math.hypot(pa.x - prev[0].x, pa.y - prev[0].y) > W)) { flush(); if (!pa || !pd) continue; }
        run.push([pa, pd]);
      }
      flush();
    }
    // the dark lanes, cut out of the glow
    o.globalCompositeOperation = 'destination-out';
    { const ups = P.rift.map(r => (r.up.alt > -3 ? proj(r.up.az, r.up.alt) : null)), dns = P.rift.map(r => (r.dn.alt > -3 ? proj(r.dn.az, r.dn.alt) : null));
      o.fillStyle = 'rgba(0,0,0,.4)'; o.beginPath(); let n = 0;
      ups.forEach((u, i) => { if (u && dns[i]) { n ? o.lineTo(u.x, u.y) : o.moveTo(u.x, u.y); n++; } });
      for (let i = dns.length - 1; i >= 0; i--) if (ups[i] && dns[i]) o.lineTo(dns[i].x, dns[i].y);
      if (n > 1) { o.closePath(); o.fill(); } }
    const cs = P.coalsack.alt > -2 ? proj(P.coalsack.az, P.coalsack.alt) : null;
    if (cs && inView(cs)) { const r = fpx * Math.tan(3.2 * D2R); o.fillStyle = 'rgba(0,0,0,.6)'; o.beginPath(); o.ellipse(cs.x, cs.y, r, r * 0.8, 0, 0, Math.PI * 2); o.fill(); }
    o.globalCompositeOperation = 'source-over';
    g.save(); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.drawImage(off, 0, 0, ow * K, oh * K); g.restore();
    }
    const band = P.band.map(b => (b.alt > -5 ? proj(b.az, b.alt) : null));
    line(band, 'rgba(225,228,255,.28)', 1.2, [2, 6]);   // the plane itself, faint
    // the landmarks, named (Layers, Milky Way names)
    if (S.layers.mwnames) {
      const placed = [];
      const cq0 = proj(P.selCore.az, P.selCore.alt);   // the core's own label is drawn below: keep clear of it
      if (cq0 && inView(cq0)) placed.push({ l: cq0.x - 70, y: cq0.y - 26, w: 140 });
      const ICON = { cloud: 'rgba(235,236,255,.95)', neb: '#FFB3C7', dark: 'rgba(160,165,200,.95)', star: '#FFE6B0', gal: '#C9F0FF', faint: 'rgba(210,215,255,.75)', cluster: '#BFD7FF', pole: '#F5B77A' };
      for (const sp of P.mwSpots) {
        if (sp.alt < 2) continue;
        const q = proj(sp.az, sp.alt);
        if (!q || q.x < 10 || q.x > W - 10 || q.y < 70 || q.y > H - 150) continue;
        const col = ICON[sp.kind];
        g.save(); g.strokeStyle = col; g.lineWidth = 1.6; g.shadowColor = 'rgba(0,0,0,.6)'; g.shadowBlur = 4;
        if (sp.kind === 'dark') { g.setLineDash([3, 3]); g.beginPath(); g.arc(q.x, q.y, 7, 0, Math.PI * 2); g.stroke(); }
        else if (sp.kind === 'star') { g.beginPath(); for (const [dx, dy] of [[0, -7], [0, 7], [-7, 0], [7, 0]]) { g.moveTo(q.x, q.y); g.lineTo(q.x + dx, q.y + dy); } g.stroke(); }
        else if (sp.kind === 'cluster') { g.fillStyle = col; for (const [dx, dy] of [[0, 0], [-4, -3], [4, -2], [-2, 4], [3, 4]]) { g.beginPath(); g.arc(q.x + dx, q.y + dy, 1.4, 0, Math.PI * 2); g.fill(); } g.beginPath(); g.arc(q.x, q.y, 8, 0, Math.PI * 2); g.globalAlpha = .5; g.stroke(); }
        else if (sp.kind === 'pole') { g.beginPath(); g.arc(q.x, q.y, 6, 0, Math.PI * 2); g.moveTo(q.x - 10, q.y); g.lineTo(q.x + 10, q.y); g.moveTo(q.x, q.y - 10); g.lineTo(q.x, q.y + 10); g.stroke(); }
        else { g.beginPath(); g.ellipse(q.x, q.y, sp.kind === 'gal' ? 9 : 7, sp.kind === 'gal' ? 5 : 7, sp.kind === 'gal' ? -0.5 : 0, 0, Math.PI * 2); g.stroke(); }
        g.restore();
        if (cq0 && Math.hypot(q.x - cq0.x, q.y - cq0.y) < 64) continue;   // right on the core: its label covers it
        // keep names from piling on top of each other: try the right, then the left, then below
        g.save(); g.font = '400 14px "Instrument Serif", Georgia, serif'; const tw = g.measureText(sp.n).width; g.restore();
        const tries = [[q.x + 11, q.y - 10, 'left'], [q.x - 11, q.y - 10, 'right'], [q.x, q.y + 18, 'center']];
        const box = ([x, y, al]) => ({ l: al === 'left' ? x : al === 'right' ? x - tw : x - tw / 2, y });
        const free = tries.find(tr => { const b = box(tr); return b.l > 4 && b.l + tw < W - 4 && !placed.some(p => b.l < p.l + p.w + 6 && b.l + tw + 6 > p.l && Math.abs(b.y - p.y) < 15); });
        if (!free) continue;
        placed.push({ ...box(free), w: tw });
        label(sp.n, free[0], free[1], { size: 14, color: col, weight: 400, align: free[2], serif: true });
      }
    }
    const cpath = P.core.map(p => (p.alt > -2 ? proj(p.az, p.alt) : null));
    line(cpath, 'rgba(170,160,255,.55)', 2, [6, 5]);
    P.core.forEach((p, i) => { if (!p.hour || p.alt < 0 || i % 12) return; const q = proj(p.az, p.alt); if (q && inView(q)) { dotAt(g, q.x, q.y, 3, 'rgba(200,190,255,.9)'); label(hm(p.d), q.x + 7, q.y - 8, { size: 10, color: '#D8D2FF' }); } });
    const cq = proj(P.selCore.az, P.selCore.alt);
    if (cq && inView(cq)) {
      const glow = g.createRadialGradient(cq.x, cq.y, 0, cq.x, cq.y, 34);
      glow.addColorStop(0, P.sunDark ? 'rgba(255,236,210,.85)' : 'rgba(255,236,210,.45)'); glow.addColorStop(1, 'rgba(255,236,210,0)');
      g.fillStyle = glow; g.beginPath(); g.arc(cq.x, cq.y, 34, 0, Math.PI * 2); g.fill();
      label(P.selCore.alt > 0 ? 'Milky Way core' : 'Core (below the horizon)', cq.x, cq.y - 26, { align: 'center', size: 12, color: '#F1E9FF' });
    }
  }
  // 8.15: the planets. Brighter ones get a bigger dot; ones lost in the sun's glare are left out.
  if (S.layers.planets && P.planets) {
    const sunV = vec(P.selSun.az, P.selSun.alt);
    for (const pl of P.planets) {
      if (pl.alt < -1) continue;
      if (Math.acos(Math.max(-1, Math.min(1, dot(vec(pl.az, pl.alt), sunV)))) * R2D < 10) continue;
      const q = proj(pl.az, pl.alt);
      if (!q || !inView(q)) continue;
      const col = PLANET_COLOUR[pl.name], r = Math.max(2.5, Math.min(6.5, 4.5 - pl.mag * 0.7));
      g.save();
      const glow = g.createRadialGradient(q.x, q.y, 0, q.x, q.y, r * 3.2);
      glow.addColorStop(0, col); glow.addColorStop(0.35, col + '88'); glow.addColorStop(1, col + '00');
      g.fillStyle = glow; g.beginPath(); g.arc(q.x, q.y, r * 3.2, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#fff'; g.beginPath(); g.arc(q.x, q.y, r * 0.55, 0, Math.PI * 2); g.fill();
      g.strokeStyle = col; g.lineWidth = 1.2; g.beginPath(); g.arc(q.x, q.y, r + 6, 0, Math.PI * 2); g.stroke();
      g.restore();
      label(pl.name, q.x + r + 10, q.y - 2, { size: 15, color: col, weight: 400, serif: true });
      label(`${pl.mag < 0 ? '−' : ''}${Math.abs(pl.mag).toFixed(1)} mag${pl.alt < 3 ? ', on the horizon' : ''}`, q.x + r + 10, q.y + 13, { size: 10.5, color: 'rgba(243,234,217,.75)' });
    }
  }
  // the sun: its path through the day, hour marks, and where it is at the chosen time
  if (S.layers.sun) {
    const spath = P.sun.map(p => (p.alt > -12 ? proj(p.az, p.alt) : null));
    line(spath, 'rgba(255,196,110,.85)', 3);
    P.sun.forEach(p => { if (!p.hour || p.alt < -8) return; const q = proj(p.az, p.alt); if (q && inView(q)) { dotAt(g, q.x, q.y, 3.5, '#FFD08A'); label(hm(p.d), q.x + 8, q.y - 9, { size: 11, color: '#FFE2B6' }); } });
    const s = proj(P.selSun.az, P.selSun.alt);
    if (s && inView(s)) {
      const glow = g.createRadialGradient(s.x, s.y, 0, s.x, s.y, 30); glow.addColorStop(0, 'rgba(255,214,140,.9)'); glow.addColorStop(1, 'rgba(255,214,140,0)');
      g.fillStyle = glow; g.beginPath(); g.arc(s.x, s.y, 30, 0, Math.PI * 2); g.fill();
      dotAt(g, s.x, s.y, 11, '#FFE7B8');
    }
  }
  // the moon: its path, hour marks, rise and set, and its phase at the chosen time
  if (S.layers.moon) {
    const mpath = P.moon.map(p => (p.alt > -6 ? proj(p.az, p.alt) : null));
    line(mpath, 'rgba(200,226,240,.85)', 3);
    P.moon.forEach((p, i) => {
      if (p.hour && p.alt > -3) { const q = proj(p.az, p.alt); if (q && inView(q)) { dotAt(g, q.x, q.y, 3.5, '#DDEFF8'); label(hm(p.d), q.x + 8, q.y - 9, { size: 11, color: '#E4F2FA' }); } }
      const prev = P.moon[i - 1];
      if (prev && (prev.alt < 0) !== (p.alt < 0)) { const q = proj(p.az, 0); if (q && inView(q)) label(`${p.alt >= 0 ? 'Moonrise' : 'Moonset'} ${hm(p.d)}`, q.x, q.y - 22, { align: 'center', size: 12, weight: 700, color: '#E4F2FA' }); }
    });
    const m = proj(P.selMoon.az, P.selMoon.alt);
    if (m && inView(m)) {
      // light the side that faces the sun
      const mv = vec(P.selMoon.az, P.selMoon.alt), sv = vec(P.selSun.az, P.selSun.alt);
      const t = norm([sv[0] - dot(sv, mv) * mv[0], sv[1] - dot(sv, mv) * mv[1], sv[2] - dot(sv, mv) * mv[2]]);
      const ang = Math.atan2(-dot(t, f.up), dot(t, f.right));
      drawMoon(g, m.x, m.y, 16, P.illum.fraction, ang);
      label(`${Math.round(P.illum.fraction * 100)}%`, m.x, m.y + 28, { align: 'center', size: 11, color: '#E4F2FA' });
    }
  }
  // calibration target hint
  if (S.calibrating) {
    const t = calTarget();
    S.q('.sa-banner').querySelector('b').textContent = t ? `${Math.round(t.az)}° ${compass(t.az)}, ${Math.round(t.alt)}° up` : '';
  }
  // off-screen arrow towards the thing you're looking for
  if (S.focus) {
    const t = focusTarget();
    if (t) {
      const p = proj(t.az, t.alt);
      if (!p || !inView(p) || p.x < 0 || p.x > W || p.y < 0 || p.y > H) {
        const w = vec(t.az, t.alt);
        const ax = dot(w, f.right), ay = dot(w, f.up);
        const a = Math.atan2(-ay, ax);
        const R = Math.min(W, H) * 0.36;
        const x = cx + Math.cos(a) * R, y = cy + Math.sin(a) * R;
        g.save(); g.translate(x, y); g.rotate(a); g.fillStyle = 'rgba(244,239,231,.9)';
        g.beginPath(); g.moveTo(14, 0); g.lineTo(-8, -9); g.lineTo(-8, 9); g.closePath(); g.fill(); g.restore();
        label(S.focus === 'moon' ? 'Moon' : S.focus === 'sun' ? 'Sun' : 'Core', x, y + 20, { align: 'center', size: 12, weight: 700 });
      }
    }
  }
  // The celestial pole: the still point the stars turn around, for lining up star trails.
  // It never moves: due south (true south, not magnetic) at an angle above the horizon equal to your latitude.
  if (S.layers.pole) {
    const south = S.lat < 0, paz = south ? 180 : 0, palt = Math.abs(S.lat), name = south ? 'South celestial pole' : 'North celestial pole';
    const Pv = vec(paz, palt), u = norm(cross(Pv, [0, 0, 1])), v = cross(u, Pv);
    const projV = w => { const z = dot(w, f.fwd); if (z <= 0.02) return null; return { x: cx + fpx * dot(w, f.right) / z, y: cy - fpx * dot(w, f.up) / z }; };
    const pq = projV(Pv);
    const AMB = '#F5B77A';
    if (pq && pq.x > 20 && pq.x < W - 20 && pq.y > 90 && pq.y < H - 300) {
      // rings at 5°, 12° and 22°: the paths stars near the pole trace in a night
      [5, 12, 22].forEach((r, k) => {
        const pts = []; for (let b = 0; b <= 360; b += 4) { const R = r * D2R, B = b * D2R; pts.push(projV([0, 1, 2].map(i => Math.cos(R) * Pv[i] + Math.sin(R) * (Math.cos(B) * u[i] + Math.sin(B) * v[i])))); }
        line(pts, `rgba(245,183,122,${0.5 - k * 0.12})`, 1.3, [3, 6]);
      });
      g.save(); g.strokeStyle = AMB; g.lineWidth = 2; g.shadowColor = 'rgba(255,170,90,.9)'; g.shadowBlur = 10;
      g.beginPath(); g.arc(pq.x, pq.y, 14, 0, Math.PI * 2); g.stroke();
      g.beginPath(); for (const [dx, dy] of [[0, -24], [0, 24], [-24, 0], [24, 0]]) { g.moveTo(pq.x + dx * 0.75, pq.y + dy * 0.75); g.lineTo(pq.x + dx, pq.y + dy); } g.stroke();
      g.fillStyle = AMB; g.beginPath(); g.arc(pq.x, pq.y, 2.5, 0, Math.PI * 2); g.fill(); g.restore();
      // the name to the side with room, then where it is and which way the stars turn
      const side = pq.x < W * 0.55 ? 1 : -1, lx = pq.x + side * 32, al = side > 0 ? 'left' : 'right';
      label(name, lx, pq.y - 14, { size: 17, color: AMB, serif: true, align: al });
      label(`Due ${south ? 'south' : 'north'}, ${Math.round(palt)}° up`, lx, pq.y + 6, { size: 13, color: '#F4E3CC', serif: true, align: al });
      label(`Stars turn ${south ? 'clockwise' : 'anticlockwise'} around it`, lx, pq.y + 24, { size: 13, color: '#F4E3CC', serif: true, align: al });
    } else {
      // Off screen: an arrow at the edge showing which way to turn
      const dx = dot(Pv, f.right), dy = -dot(Pv, f.up), behind = dot(Pv, f.fwd) <= 0.02;
      let ang = Math.atan2(dy, dx); if (behind && Math.abs(dx) < 0.05 && Math.abs(dy) < 0.05) ang = Math.PI / 2;
      const top = 96, bottom = H - 310, mx = W / 2, my = (top + bottom) / 2, rx = W / 2 - 34, ry = (bottom - top) / 2 - 10;
      const ex = mx + Math.cos(ang) * rx, ey = my + Math.sin(ang) * ry;
      g.save(); g.translate(ex, ey); g.rotate(ang); g.fillStyle = AMB; g.shadowColor = 'rgba(255,170,90,.9)'; g.shadowBlur = 12;
      g.beginPath(); g.moveTo(14, 0); g.lineTo(-8, -10); g.lineTo(-3, 0); g.lineTo(-8, 10); g.closePath(); g.fill(); g.restore();
      const lx = ex - Math.cos(ang) * 34, ly = ey - Math.sin(ang) * 26;
      label(south ? 'South pole' : 'North pole', lx, ly, { size: 15, color: AMB, serif: true, align: Math.cos(ang) > 0.3 ? 'right' : Math.cos(ang) < -0.3 ? 'left' : 'center' });
    }
  }
}
function dotAt(g, x, y, r, col) { g.save(); g.fillStyle = col; g.shadowColor = 'rgba(0,0,0,.5)'; g.shadowBlur = 4; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); g.restore(); }
// The moon's phase: the lit fraction, turned so the lit limb faces the sun.
function drawMoon(g, x, y, r, frac, ang) {
  g.save(); g.translate(x, y); g.rotate(ang);
  g.shadowColor = 'rgba(0,0,0,.6)'; g.shadowBlur = 8;
  g.fillStyle = 'rgba(40,46,56,.92)'; g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.fill();
  g.shadowBlur = 0;
  const rx = r * (1 - 2 * frac);
  g.fillStyle = '#F2EEE4'; g.beginPath();
  g.moveTo(0, -r); g.arc(0, 0, r, -Math.PI / 2, Math.PI / 2, false);
  g.ellipse(0, 0, Math.abs(rx), r, 0, Math.PI / 2, -Math.PI / 2, rx > 0);
  g.fill();
  g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 1; g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.stroke();
  g.restore();
}

/* ---------- time panel ---------- */
const CI = p => `<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
const CHIP_ICON = l => /Moon/.test(l) ? CI('<path d="M19.5 14.5A8 8 0 1 1 9.5 4.5a6.5 6.5 0 0 0 10 10z"/>')
  : /Core/.test(l) ? CI('<path d="M3 15c5-6 13-8 18-7"/><circle cx="13" cy="10.5" r="2.4"/>')
  : /Dark|First light/.test(l) ? CI('<path d="M12 3.5l1.9 6.6 6.6 1.9-6.6 1.9L12 20.5l-1.9-6.6L3.5 12l6.6-1.9z"/>')
  : CI('<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8"/>');
/* ---------- 8.15: date picker ---------- */
// A month of nights, each with its moon, so dark nights for the Milky Way stand out at a glance.
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
// The moon as it looks that night: phase 0 new, 0.5 full. South of the equator it's lit from the other side.
export function moonGlyph(phase, south, r = 9) {
  const f = (1 - Math.cos(2 * Math.PI * phase)) / 2, rx = Math.abs(Math.cos(2 * Math.PI * phase)) * r;
  let litRight = phase < 0.5; if (south) litRight = !litRight;
  const side = litRight ? 1 : 0, bulge = f < 0.5 ? (litRight ? 0 : 1) : (litRight ? 1 : 0);
  const lit = f < 0.02 ? '' : f > 0.98 ? `<circle cx="0" cy="0" r="${r}" class="lit"/>`
    : `<path class="lit" d="M0 ${-r}A${r} ${r} 0 0 ${side} 0 ${r}A${rx.toFixed(2)} ${r} 0 0 ${bulge} 0 ${-r}Z"/>`;
  return `<svg viewBox="${-r - 1} ${-r - 1} ${2 * r + 2} ${2 * r + 2}" width="${2 * r + 2}" height="${2 * r + 2}" aria-hidden="true"><circle cx="0" cy="0" r="${r}" class="dark"/>${lit}</svg>`;
}
const noonOf = (y, m, d) => { const noon = Date.UTC(y, m, d, 12) / 1000; return new Date((noon - offAt(noon)) * 1000); };
function openCal() {
  const dd = localDay(S.day);
  S.calMonth = { y: dd.getUTCFullYear(), m: dd.getUTCMonth() };
  renderCal(); const c = S.q('.sa-cal'); c.hidden = false;
  c.querySelector('.on')?.focus();
}
function renderCal() {
  const { y, m } = S.calMonth, SC = window.SunCalc, south = (S.lat ?? -37) < 0;
  const sel = localDay(S.day), today = localDay(dayStart(new Date()));
  const same = (a, Y, M, D) => a.getUTCFullYear() === Y && a.getUTCMonth() === M && a.getUTCDate() === D;
  const first = new Date(Date.UTC(y, m, 1)).getUTCDay(), lead = (first + 6) % 7, days = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  let cells = '';
  for (let i = 0; i < lead; i++) cells += '<span class="sa-cal-pad"></span>';
  for (let d = 1; d <= days; d++) {
    const night = new Date(noonOf(y, m, d).getTime() + 10 * 3600e3);   // about 10pm that night
    const il = SC ? SC.getMoonIllumination(night) : { phase: 0, fraction: 0 };
    const dark = il.fraction < 0.25;
    cells += `<button class="sa-cal-day${same(sel, y, m, d) ? ' on' : ''}${same(today, y, m, d) ? ' today' : ''}${dark ? ' dark' : ''}" data-day="${d}" aria-label="${d} ${MONTH[m]}, moon ${Math.round(il.fraction * 100)}% lit"${same(sel, y, m, d) ? ' aria-current="date"' : ''}><b class="num">${d}</b>${moonGlyph(il.phase, south, 8)}</button>`;
  }
  // the next new moon from the selected night: the darkest skies of the month
  let nm = '';
  if (SC) {
    const base = noonOf(sel.getUTCFullYear(), sel.getUTCMonth(), sel.getUTCDate()).getTime();
    for (let k = 0; k < 31; k++) { const t = new Date(base + k * 864e5 + 10 * 3600e3); const ph = SC.getMoonIllumination(t).phase; const t2 = SC.getMoonIllumination(new Date(t.getTime() + 864e5)).phase; if (ph > 0.9 && t2 < 0.1 || ph < 0.034) { const L = localDay(t); nm = `<button class="sa-btn" data-calgo="${L.getUTCFullYear()}-${L.getUTCMonth()}-${L.getUTCDate()}">New moon, ${WD[L.getUTCDay()]} ${L.getUTCDate()} ${MON[L.getUTCMonth()]}</button>`; break; } }
  }
  S.q('.sa-cal').innerHTML = `
    <div class="sa-cal-head"><button class="sa-btn" data-calnav="-1" aria-label="Month before">‹</button><b>${MONTH[m]} ${y}</b><button class="sa-btn" data-calnav="1" aria-label="Month after">›</button></div>
    <div class="sa-cal-wd" aria-hidden="true">${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map(x => `<span>${x}</span>`).join('')}</div>
    <div class="sa-cal-grid">${cells}</div>
    <p class="sa-cal-key"><span class="sa-cal-dot"></span>Dark nights, with the moon under a quarter lit. Best for the Milky Way.</p>
    <div class="sa-cal-foot"><button class="sa-btn" data-calgo="tonight">Tonight</button>${nm}<button class="sa-btn" data-calgo="close">Done</button></div>`;
}
function onCalClick(e) {
  const nav = e.target.closest('[data-calnav]'), go = e.target.closest('[data-calgo]'), day = e.target.closest('[data-day]');
  const pick = (Y, M, D) => { S.day = dayStart(noonOf(Y, M, D)); S.cache = null; S.q('.sa-cal').hidden = true; updateTimeUI(); };
  if (nav) { let { y, m } = S.calMonth; m += Number(nav.dataset.calnav); if (m < 0) { m = 11; y--; } if (m > 11) { m = 0; y++; } S.calMonth = { y, m }; renderCal(); return; }
  if (day) return pick(S.calMonth.y, S.calMonth.m, Number(day.dataset.day));
  if (go) {
    const v = go.dataset.calgo;
    if (v === 'close') { S.q('.sa-cal').hidden = true; return; }
    if (v === 'tonight') { const n = new Date(); S.day = dayStart(n); S.cache = null; S.q('.sa-cal').hidden = true; updateTimeUI(); return; }
    const [Y, M, D] = v.split('-').map(Number); return pick(Y, M, D);
  }
  if (e.target.classList.contains('sa-cal')) S.q('.sa-cal').hidden = true;
}
function updateTimeUI() {
  if (!S) return;
  const d = selTime();
  S.q('.sa-time').textContent = hhmm(d);
  S.q('.sa-date').textContent = d.toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: zone || undefined });
  S.q('.sa-slider').value = S.minute;
  S.q('.sa-slider').style.setProperty('--val', `${(S.minute / (MIN_DAY - 5) * 100).toFixed(1)}%`);
  { const dd = localDay(S.day); S.q('.sa-datepick').textContent = `${WD[dd.getUTCDay()]} ${dd.getUTCDate()} ${MON[dd.getUTCMonth()]}`; }
  if (S.lat == null || !window.SunCalc) return;
  // the night's moments, to jump to
  const SC = window.SunCalc, t0 = S.day, t1 = new Date(S.day.getTime() + 864e5);
  const ev = [];
  const T0 = SC.getTimes(t0, S.lat, S.lon), T1 = SC.getTimes(t1, S.lat, S.lon);
  const inWin = x => x instanceof Date && !isNaN(x) && x >= t0 && x < t1;
  const add = (x, l) => { if (inWin(x)) ev.push([x, l]); };
  add(T0.sunset, 'Sunset'); add(T0.night, 'Dark'); add(T1.nightEnd, 'First light'); add(T1.sunrise, 'Sunrise');
  for (const day of [t0, t1, new Date(t1.getTime() + 864e5)]) { const m = SC.getMoonTimes(day, S.lat, S.lon, true); add(m.rise, 'Moonrise'); add(m.set, 'Moonset'); }
  // core rise and its highest point in the dark
  let best = null, rise = null, prev = null;
  for (let k = 0; k <= MIN_DAY; k += 10) {
    const x = new Date(t0.getTime() + k * 60000), a = coreAt(x, S.lat, S.lon).alt;
    if (prev != null && prev < 0 && a >= 0) rise = x;
    if (SC.getPosition(x, S.lat, S.lon).altitude * R2D < -18 && (!best || a > best.a)) best = { x, a };
    prev = a;
  }
  if (rise) ev.push([rise, 'Core rises']);
  if (best && best.a > 5) ev.push([best.x, 'Core highest in the dark']);
  ev.sort((a, b) => a[0] - b[0]);
  const box = S.q('.sa-events');
  box.innerHTML = ev.map(([x, l]) => `<button class="sa-chip" data-at="${x.getTime()}">${CHIP_ICON(l)}${esc(l)} <b class="num">${hhmm(x)}</b></button>`).join('');
  box.onclick = onEventChip;
}

/* ---------- calibration ---------- */
// Point the ring at the sun (or the moon), tap Set: the gap between where the compass says you're
// pointing and where the sun really is becomes the correction.
function calTarget() {
  if (S.lat == null) return null;
  const now = new Date();
  const s = sunAt(now, S.lat, S.lon); if (s.alt > 2) return { ...s, name: 'sun' };
  const m = moonAt(now, S.lat, S.lon); if (m.alt > 2) return { ...m, name: 'moon' };
  return null;
}
function calibrate() {
  if (!S.sensors) { toast('Calibration needs the phone\'s motion sensors.'); return; }
  const t = calTarget();
  if (!t) { toast('Neither the sun nor the moon is up right now, so there\'s nothing to calibrate on.', 4000); return; }
  S.calibrating = true;
  showBanner(`Point the centre ring at the ${t.name} <span class="sa-muted">(right now it's at <b></b>)</span>, then tap Set. <span class="sa-row"><button class="sa-btn primary" data-sa="setcal">Set</button>${S.corrSet ? '<button class="sa-btn" data-sa="resetcal">Clear calibration</button>' : ''}</span>`, 0, true);
  S.root.classList.add('calibrating');
}
function setCalibration() {
  const t = calTarget();
  if (!t) return;
  // pointing without the user correction, so the new correction replaces the old one
  const saved = S.userCorr; S.userCorr = 0;
  const p = pointing(cameraFrame()); S.userCorr = saved;
  const corr = ((t.az - p.az + 540) % 360) - 180;
  S.userCorr = corr; S.corrSet = true;
  try { localStorage.setItem('tidelight:arCorr', String(corr)); } catch {}
  S.calibrating = false; S.root.classList.remove('calibrating'); hideBanner();
  toast(`Calibrated: ${corr >= 0 ? '+' : ''}${corr.toFixed(1)}° on the ${t.name}.`, 3000);
}
let bannerTimer = 0;
function showBanner(html, ms = 3000, isHtml = false) {
  const b = S.q('.sa-banner'); clearTimeout(bannerTimer);
  if (isHtml) b.innerHTML = html; else b.textContent = html;
  b.hidden = false;
  if (ms) bannerTimer = setTimeout(() => { if (S) b.hidden = true; }, ms);
}
function hideBanner() { if (S) { S.q('.sa-banner').hidden = true; S.calibrating = false; S.root.classList.remove('calibrating'); } }
function focusTarget() {
  if (!S.cache) return null;
  return S.focus === 'moon' ? S.cache.selMoon : S.focus === 'sun' ? S.cache.selSun : S.focus === 'core' ? S.cache.selCore : null;
}

/* ---------- snapshot ---------- */
async function snapshot() {
  const W = innerWidth, H = innerHeight, dpr = Math.min(2, devicePixelRatio || 1);
  const c = document.createElement('canvas'); c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
  const g = c.getContext('2d');
  const v = S.video;
  if (v.videoWidth && !S.root.classList.contains('no-camera')) {
    const s = Math.max(c.width / v.videoWidth, c.height / v.videoHeight);
    g.drawImage(v, (c.width - v.videoWidth * s) / 2, (c.height - v.videoHeight * s) / 2, v.videoWidth * s, v.videoHeight * s);
  } else { const sky = g.createLinearGradient(0, 0, 0, c.height); sky.addColorStop(0, '#0B1022'); sky.addColorStop(1, '#2B3560'); g.fillStyle = sky; g.fillRect(0, 0, c.width, c.height); }
  g.drawImage(S.canvas, 0, 0, c.width, c.height);
  // a caption
  const d = selTime();
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.font = '600 13px Manrope, system-ui, sans-serif'; g.fillStyle = 'rgba(0,0,0,.45)'; g.fillRect(0, H - 34, W, 34);
  g.fillStyle = '#F4EFE7'; g.textBaseline = 'middle';
  g.fillText(`${d.toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: zone || undefined })}, ${hhmm(d)}  ·  Sky view, Tidelight`, 14, H - 17);
  const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.9));
  if (!blob) return toast('Couldn\'t take the snapshot.');
  const file = new File([blob], `sky-view-${d.toISOString().slice(0, 16).replace(':', '')}.jpg`, { type: 'image/jpeg' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) { navigator.share({ files: [file], title: 'Sky view' }).catch(() => {}); return; }
  const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = file.name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  toast('Snapshot saved.');
}
