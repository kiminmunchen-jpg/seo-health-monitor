// Read sitemap — a sitemap is either a list of pages (<urlset>)
// or an index that points to more sitemaps (<sitemapindex>).
const settings = $('Settings').first().json;
const res = $input.first().json;
const xml = typeof res.body === 'string' ? res.body : (typeof res.data === 'string' ? res.data : '');

// Every <loc>...</loc> value in the file
const locs = (xml.match(/<loc>\s*([^<]+?)\s*<\/loc>/gi) || [])
  .map(tag => tag.replace(/<\/?loc>/gi, '').trim().replace(/&amp;/g, '&'));

// Pick n items spread evenly across a list (same picks every run, no randomness)
function spread(list, n) {
  const count = Math.min(n, list.length);
  const picks = [];
  for (let i = 0; i < count; i++) picks.push(list[Math.floor(i * list.length / count)]);
  return picks;
}

if (/<sitemapindex\b/i.test(xml)) {
  // Skip compressed (.gz) sitemaps: the Code node can't unzip them
  const usable = locs
    .filter(url => !url.endsWith('.gz'))
    .filter(url => url.includes(settings.sitemapFilter || ''));
  const children = spread(usable, settings.maxChildSitemaps);
  return [{ json: { isIndex: true, childSitemaps: children, pageUrls: [], sitemapsInIndex: locs.length } }];
}

return [{ json: { isIndex: false, childSitemaps: [], pageUrls: locs } }];
