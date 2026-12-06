// Group by brand — one advertiser can appear under several legal names (e.g. "Sixt GmbH" and "Sixt SE"),
// so advertiser names are mapped to brands and added up per brand and country.
// Rows with surface 'ALL' are the totals; the other rows split the same ads by surface (Search, YouTube, ...).
const settings = $('Settings').first().json;
const rows = $input.all().map(item => item.json).filter(r => r.advertiser && r.country);

const brandOf = name => {
  const lower = String(name).toLowerCase();
  const hit = settings.brands.find(b => new RegExp(b.pattern, 'i').test(lower));
  return hit ? hit.brand : null;
};
const num = v => Number(v) || 0;
const NAMES = { SEARCH: 'Search', YOUTUBE: 'YouTube', SHOPPING: 'Shopping', MAPS: 'Maps', PLAY: 'Google Play', GMAIL: 'Gmail', DISPLAY: 'Display' };
const nice = s => NAMES[String(s).toUpperCase()] || String(s || 'other').toLowerCase().replace(/_/g, ' ').replace(/^\w/, c => c.toUpperCase());

const groups = {};
const unmatched = new Set();
for (const r of rows) {
  const brand = brandOf(r.advertiser);
  if (!brand) { unmatched.add(r.advertiser); continue; }
  const key = `${brand}|${r.country}`;
  const g = groups[key] = groups[key] || { brand, country: r.country, active: 0, fresh: 0, shownMin: 0, shownMax: 0, openEnded: 0,
    formats: {}, surfaces: {}, advertisers: new Set() };
  g.advertisers.add(r.advertiser);
  if (String(r.surface).toUpperCase() === 'ALL') {
    g.active += num(r.active_ads);
    g.fresh += num(r.new_ads);
    g.shownMin += num(r.shown_min);
    g.shownMax += num(r.shown_max);
    g.openEnded += num(r.open_ended); // ads shown so often that Google gives no upper bound
    const format = String(r.format || 'OTHER').toUpperCase();
    g.formats[format] = (g.formats[format] || 0) + num(r.active_ads);
  } else {
    const s = g.surfaces[nice(r.surface)] = g.surfaces[nice(r.surface)] || { ads: 0, shownMin: 0, shownMax: 0 };
    s.ads += num(r.active_ads);
    s.shownMin += num(r.shown_min);
    s.shownMax += num(r.shown_max);
  }
}

const brands = Object.values(groups).map(g => ({
  brand: g.brand,
  country: g.country,
  activeAds: g.active,
  newAds: g.fresh,
  shownMin: g.shownMin,
  shownMax: g.shownMax,
  openEnded: g.openEnded,
  textAds: g.formats.TEXT || 0,
  imageAds: g.formats.IMAGE || 0,
  videoAds: g.formats.VIDEO || 0,
  // Surfaces by number of ads, biggest first. An ad can run on several surfaces, so these can add up to more than activeAds.
  surfaces: Object.entries(g.surfaces).sort((a, b) => b[1].ads - a[1].ads).map(([name, s]) => ({ name, ...s })),
  advertisers: [...g.advertisers],
}));

return [{ json: { brands, rowsFromBigQuery: rows.length, unmatchedAdvertisers: [...unmatched] } }];
