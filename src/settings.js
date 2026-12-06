// Settings — the only node you normally edit.
const settings = {
  // Where to find pages. If sitemapUrl is empty, the sitemap is found through robots.txt,
  // like a search engine does.
  sitemapUrl: '__SITEMAP_URL__',
  robotsUrl: '__ROBOTS_URL__',
  // Only use child sitemaps whose URL contains this text ('' = any)
  sitemapFilter: '',
  // Child sitemaps to open when the sitemap is an index. They are spread evenly across
  // the index, so different templates (cities, airports, car types...) are all covered.
  maxChildSitemaps: 5,
  // Pages to sample in total, spread evenly across those sitemaps
  sampleSize: 15,
  // Pages that are always checked, whatever the sitemap says
  keyPages: __KEY_PAGES__,
  // Fetch the hreflang alternates of the key pages and check that they link back
  checkHreflangReturnTags: true,
  maxHreflangAlternates: 20,
  // When to send a Telegram message: 'critical' (only critical changes), 'changes' (any change)
  // or 'always' (every run)
  notifyOn: 'critical',
};

// One id per run, so every row saved in this run can be grouped together
return [{ json: { ...settings, runId: new Date().toISOString() } }];
