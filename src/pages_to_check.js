// Pages to check — key pages plus a sample from the sitemap(s).
// Runs after either branch: child sitemaps (XML in the input) or a plain sitemap (URLs already read).
const settings = $('Settings').first().json;

function locsIn(xml) {
  return (xml.match(/<loc>\s*([^<]+?)\s*<\/loc>/gi) || [])
    .map(tag => tag.replace(/<\/?loc>/gi, '').trim().replace(/&amp;/g, '&'));
}

// Pick n items spread evenly across a list (same picks every run, no randomness)
function spread(list, n) {
  const count = Math.min(n, list.length);
  const picks = [];
  for (let i = 0; i < count; i++) picks.push(list[Math.floor(i * list.length / count)]);
  return picks;
}

// One group of URLs per sitemap, so every sitemap (= usually one template) gets its share
const groups = [];
for (const item of $input.all()) {
  const res = item.json;
  if (Array.isArray(res.pageUrls)) {
    groups.push(res.pageUrls);                     // plain sitemap branch
  } else {
    const xml = typeof res.body === 'string' ? res.body : (typeof res.data === 'string' ? res.data : '');
    groups.push(locsIn(xml));                      // one child sitemap
  }
}
const sorted = groups.map(g => [...new Set(g)].sort()).filter(g => g.length > 0);

// Share the sample size across the sitemaps, spreading any remainder over the first ones
const sample = [];
sorted.forEach((group, i) => {
  const share = Math.floor(settings.sampleSize / sorted.length) + (i < settings.sampleSize % sorted.length ? 1 : 0);
  sample.push(...spread(group, share));
});

const sitemapSize = new Set(sorted.flat()).size;
const urls = [...new Set([...settings.keyPages, ...sample])];
return urls.map(url => ({
  json: { url, source: settings.keyPages.includes(url) ? 'key page' : 'sitemap sample', sitemapSize },
}));
