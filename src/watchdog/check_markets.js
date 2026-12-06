// Check markets — for every domain: fetch robots.txt, read its rules for Googlebot,
// then fetch the first sitemap it lists and count its entries. One request at a time.
// @include lib/web.js
const MAX_ROBOTS_CHARS = 10000;
const settings = $('Settings').first().json;
const checkedAt = new Date().toISOString();

// Group robots.txt rules by user-agent, the way crawlers read them
function readRobots(text) {
  const groups = [];
  const sitemaps = [];
  let current = null;
  let lastWasAgent = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    const match = line.match(/^([a-z-]+)\s*:\s*(.*)$/i);
    if (!match) continue;
    const field = match[1].toLowerCase();
    const value = match[2].trim();
    if (field === 'sitemap') { sitemaps.push(value); continue; }
    if (field === 'user-agent') {
      if (!lastWasAgent) { current = { agents: [], allow: [], disallow: [] }; groups.push(current); }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (!current) continue;
    if (field === 'allow') current.allow.push(value);
    if (field === 'disallow' && value) current.disallow.push(value);
  }
  return { groups, sitemaps };
}

// Googlebot follows its own group if there is one, otherwise the * group
function blocksWholeSite(groups) {
  const own = groups.filter(g => g.agents.includes('googlebot'));
  const effective = own.length ? own : groups.filter(g => g.agents.includes('*'));
  return effective.some(g => g.disallow.includes('/') && !g.allow.some(a => a === '/' || a === '/*'));
}

const results = [];
for (const domain of settings.domains) {
  const robotsUrl = `https://${domain}/robots.txt`;
  const robots = await fetchUrl(this.helpers, robotsUrl);
  await sleep(500);
  const text = robots.status === 200 ? robots.body : '';
  const { groups, sitemaps } = readRobots(text);

  let sitemap = { status: null, entries: null, isIndex: null };
  const sitemapUrl = sitemaps[0] || '';
  if (sitemapUrl) {
    const res = await fetchUrl(this.helpers, sitemapUrl);
    await sleep(500);
    sitemap = {
      status: res.status,
      entries: res.status === 200 ? (res.body.match(/<loc>/gi) || []).length : null,
      isIndex: res.status === 200 ? /<sitemapindex\b/i.test(res.body) : null,
      error: res.error || null,
    };
  }

  results.push({
    json: {
      domain,
      checkedAt,
      robotsStatus: robots.status,
      robotsError: robots.error || null,
      robotsText: text.slice(0, MAX_ROBOTS_CHARS),
      robotsHash: text ? fingerprint(text) : '',
      blocksAll: blocksWholeSite(groups),
      sitemapCount: sitemaps.length,
      sitemapUrl,
      sitemapStatus: sitemap.status,
      sitemapEntries: sitemap.entries,
      sitemapIsIndex: sitemap.isIndex,
      sitemapError: sitemap.error || null,
    },
  });
}
return results;
