// Prepare keywords — cleans the keyword list, collects the site's page URLs (from a list, a sitemap,
// or a domain's robots.txt) and splits the keywords into chunks for the AI, one item per chunk.
// @include lib/web.js
const MAX_KEYWORDS = 300;
const CHUNK_SIZE = 120;
const MAX_PAGES = 60000;
const MAX_CHILD_SITEMAPS = 40; // sixt.de has about 34: read them all, so every template can be matched
const input = $input.first().json;

// ---- Keywords: one per line (or comma/semicolon/tab separated); for CSV exports the first column is used
const keywords = [];
for (const raw of String(input.Keywords || '').split(/\r?\n/)) {
  const cells = raw.includes('\t') || raw.includes(';') ? raw.split(/[\t;]/) : raw.split(',');
  if (/^\s*"?(keywords?|query|queries|suchbegriff)"?\s*$/i.test(cells[0])) continue; // header row of an export
  const parts = /\d/.test(cells[1] || '') ? [cells[0]] : cells; // "keyword, volume" rows: keep the keyword
  for (const part of parts) {
    const k = part.trim().toLowerCase().replace(/\s+/g, ' ').replace(/^"|"$/g, '');
    if (!k || k === 'keyword' || k === 'keywords' || /^\d+$/.test(k)) continue;
    if (!keywords.includes(k)) keywords.push(k);
  }
}
if (keywords.length === 0) throw new Error('No keywords given. Paste one keyword per line.');
const dropped = Math.max(0, keywords.length - MAX_KEYWORDS);
keywords.length = Math.min(keywords.length, MAX_KEYWORDS);

// ---- Pages to match against
const urls = (String(input['Site or pages'] || '').match(/https?:\/\/[^\s,;"'<>]+/gi) || []);
let pages = [];
let pagesSource = 'none given';
const locsIn = xml => (xml.match(/<loc>\s*([^<]+?)\s*<\/loc>/gi) || []).map(t => t.replace(/<\/?loc>/gi, '').trim().replace(/&amp;/g, '&'));

async function readSitemap(url) {
  const res = await fetchUrl(this.helpers, url);
  if (res.status !== 200) return [];
  if (/<sitemapindex\b/i.test(res.body)) {
    const children = locsIn(res.body).filter(u => !u.endsWith('.gz'));
    const picked = [];
    for (let i = 0; i < Math.min(MAX_CHILD_SITEMAPS, children.length); i++) {
      picked.push(children[Math.floor(i * children.length / Math.min(MAX_CHILD_SITEMAPS, children.length))]);
    }
    const found = [];
    for (const child of picked) {
      const c = await fetchUrl(this.helpers, child);
      await sleep(300);
      if (c.status === 200) found.push(...locsIn(c.body));
    }
    return found;
  }
  return locsIn(res.body);
}

if (urls.length === 1 && !/\.xml(\?|$)/i.test(urls[0]) && /^https?:\/\/[^\/]+\/?$/.test(urls[0])) {
  // A bare domain: find its sitemap through robots.txt
  const robots = await fetchUrl(this.helpers, origin(urls[0]) + '/robots.txt');
  const sitemap = (robots.body.match(/^\s*sitemap\s*:\s*(\S+)/im) || [])[1];
  if (sitemap) { pages = await readSitemap.call(this, sitemap); pagesSource = `sitemap ${sitemap} (via robots.txt)`; }
  else pagesSource = `no sitemap found in ${origin(urls[0])}/robots.txt`;
} else if (urls.length === 1 && /\.xml(\?|$)/i.test(urls[0])) {
  pages = await readSitemap.call(this, urls[0]);
  pagesSource = `sitemap ${urls[0]}`;
} else if (urls.length > 0) {
  pages = urls;
  pagesSource = `${urls.length} pages pasted in`;
}
pages = [...new Set(pages)].slice(0, MAX_PAGES);

// ---- One item per chunk; the prompt text for the AI is built here
const market = String(input.Market || 'not specified').trim();
const chunks = [];
for (let i = 0; i < keywords.length; i += CHUNK_SIZE) chunks.push(keywords.slice(i, i + CHUNK_SIZE));

return chunks.map((chunk, index) => ({
  json: {
    chunkIndex: index,
    keywords: chunk,
    prompt: `Market: ${market}\nGroup these ${chunk.length} search keywords. Return JSON only.\n\n${JSON.stringify(chunk)}`,
    // Shared details, kept on the first item only
    ...(index === 0 ? { market, pages, pagesSource, totalKeywords: keywords.length, dropped } : {}),
  },
}));
