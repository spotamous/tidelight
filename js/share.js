// Tidelight 8.21: share rated shoots to tune the score (opt in). Builds the anonymous sample for a rated
// plan, and sends it when sharing is on and you're signed in. Weather and ratings only.
import { S } from './core.js?v=8.25';
import { currentUser, shareSamples } from './sync.js?v=8.25';
import { APP_VERSION } from './version.js?v=8.25';

const RATED = ['keeper', 'meh', 'dud'];
export const sharing = () => S().settings.shareRatings === true && !!currentUser();
export function sampleOf(p) {
  if (!RATED.includes(p.rating)) return null;
  const sp = S().spots.find(s => s.id === p.spotId);
  const a = p.actual && !p.actual.error ? p.actual : null;
  const clean = o => (o && typeof o === 'object' ? JSON.parse(JSON.stringify(o)) : null);
  return {
    plan_id: String(p.id), app_version: APP_VERSION, type: p.type || null, hunt: p.hunt || null, rating: p.rating,
    rating10: typeof p.lightScore === 'number' ? p.lightScore : null, tags: Array.isArray(p.tags) ? p.tags.slice(0, 20) : null,
    pred_score: typeof p.score === 'number' ? Math.round(p.score) : null, actual_score: typeof a?.score === 'number' ? Math.round(a.score) : null,
    fc: clean(p.last?.fc || p.fc), actual_fc: clean(a?.fc), signals: clean(p.signals), coastal: sp ? !!sp.coastal : null,
  };
}
// Send everything rated (on turning sharing on), or just the plans given.
export async function shareRated(ids = null) {
  if (!sharing()) return 0;
  const rows = S().plans.filter(p => !ids || ids.includes(p.id)).map(sampleOf).filter(Boolean);
  try { return await shareSamples(rows); } catch { return 0; }
}
