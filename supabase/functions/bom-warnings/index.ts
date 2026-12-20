// Tidelight: BOM's Victorian warnings, read on the server (the feed can't be read from a web page) and
// passed on as JSON. Public, no sign-in. Cached for 3 minutes. Deploy with verify_jwt off.
const FEED = 'http://www.bom.gov.au/fwo/IDZ00059.warnings_vic.xml';
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'GET, OPTIONS' };
let cache: { at: number; body: string } | null = null;
const decode = (t: string) => t.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").trim();
function parse(xml: string) {
  const out = [];
  for (const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const f = (tag: string) => { const x = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`).exec(m[1]); return x ? decode(x[1]) : ''; };
    const title = f('title');
    if (!title) continue;
    const link = f('link');
    out.push({ title, link: link.replace(/^http:/, 'https:'), pub: Date.parse(f('pubDate')) / 1000 || null, id: f('guid') || link || title });
  }
  return out;
}
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    if (!cache || Date.now() - cache.at > 180000) {
      const r = await fetch(FEED, { headers: { 'User-Agent': 'Tidelight photography planner (spotamous.github.io/tidelight)', Accept: 'application/rss+xml, application/xml, text/xml' } });
      if (!r.ok) throw new Error(`BOM ${r.status}`);
      cache = { at: Date.now(), body: JSON.stringify({ at: Math.floor(Date.now() / 1000), items: parse(await r.text()) }) };
    }
    return new Response(cache.body, { headers: { ...CORS, 'Content-Type': 'application/json', 'Cache-Control': 'max-age=120' } });
  } catch (e) {
    console.error('bom failed', (e as Error).message);
    return new Response(JSON.stringify({ error: 'BOM feed unavailable', items: [] }), { status: 502, headers: { ...CORS, 'Content-Type': 'application/json' } });
  }
});
