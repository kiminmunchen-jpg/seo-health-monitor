// Read robots.txt — finds the "Sitemap:" lines and picks the sitemap to read.
// If Settings has a sitemapUrl, that one is used and robots.txt is only informational.
const settings = $('Settings').first().json;
if (settings.sitemapUrl) {
  return [{ json: { sitemapUrl: settings.sitemapUrl, allSitemaps: [settings.sitemapUrl] } }];
}

const res = $input.first().json;
const text = typeof res.body === 'string' ? res.body : (typeof res.data === 'string' ? res.data : '');

const sitemaps = text
  .split(/\r?\n/)
  .map(line => line.match(/^\s*sitemap\s*:\s*(\S+)/i))
  .filter(Boolean)
  .map(match => match[1]);

const candidates = sitemaps.filter(url => url.includes(settings.sitemapFilter || ''));
if (candidates.length === 0) {
  throw new Error(`No sitemap found in ${settings.robotsUrl} (status ${res.statusCode}). ` +
    `Found: ${sitemaps.join(', ') || 'none'}`);
}

return [{ json: { sitemapUrl: candidates[0], allSitemaps: sitemaps } }];
