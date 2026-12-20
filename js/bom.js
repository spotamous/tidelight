// Tidelight 8.24: Bureau of Meteorology warnings for Victoria, from BOM's public RSS feed. Shared with the
// alerts function. The app reads it through the bom-warnings function, because BOM's feed can't be read
// from a web page directly. BOM asks that the feed isn't anyone's only source of warnings, so the app
// always links to BOM.
export const BOM_VIC_RSS = 'http://www.bom.gov.au/fwo/IDZ00059.warnings_vic.xml';
const decode = t => t.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").trim();
export function parseBomRss(xml) {
  const out = [];
  for (const m of String(xml || '').matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const f = tag => { const x = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`).exec(m[1]); return x ? decode(x[1]) : ''; };
    const title = f('title');
    if (!title) continue;
    const link = f('link');
    out.push({ title, link: link.replace(/^http:/, 'https:'), pub: Date.parse(f('pubDate')) / 1000 || null, id: f('guid') || link || title });
  }
  return out;
}
export const isStormWarning = w => /thunderstorm/i.test(w.title) && !/cancel/i.test(w.title);
export const isSevereStorm = w => /severe thunderstorm/i.test(w.title) && !/cancel/i.test(w.title);
// Victoria's forecast districts named in a warning's title, longest names first so "West and South
// Gippsland" isn't read as "West" and "South Gippsland".
export const VIC_DISTRICTS = ['West and South Gippsland', 'East Gippsland', 'Northern Country', 'North Central', 'North East', 'South West', 'Mallee', 'Wimmera', 'Central'];
export function districtsOf(title) {
  let t = ` ${title} `;
  const out = [];
  for (const d of VIC_DISTRICTS) if (t.includes(` ${d}`)) { out.push(d); t = t.replace(` ${d}`, ' '); }
  return out;
}
export async function fetchBomWarnings(fetchFn = fetch) {
  const r = await fetchFn(BOM_VIC_RSS, { headers: { 'User-Agent': 'Tidelight photography planner (spotamous.github.io/tidelight)', Accept: 'application/rss+xml, application/xml, text/xml' } });
  if (!r.ok) throw new Error(`BOM ${r.status}`);
  return parseBomRss(await r.text());
}
