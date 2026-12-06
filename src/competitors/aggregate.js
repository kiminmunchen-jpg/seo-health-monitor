// Group by brand — one advertiser can appear under several legal names (e.g. "Sixt GmbH" and "Sixt SE"),
// so advertiser names are mapped to brands and added up per brand and country.
const settings = $('Settings').first().json;
const rows = $input.all().map(item => item.json).filter(r => r.advertiser && r.country);

const brandOf = name => {
  const lower = String(name).toLowerCase();
  const hit = settings.brands.find(b => new RegExp(b.pattern, 'i').test(lower));
  return hit ? hit.brand : null;
};

const groups = {};
const unmatched = new Set();
for (const r of rows) {
  const brand = brandOf(r.advertiser);
  if (!brand) { unmatched.add(r.advertiser); continue; }
  const key = `${brand}|${r.country}`;
  const g = groups[key] = groups[key] || { brand, country: r.country, active: 0, fresh: 0, formats: {}, advertisers: new Set() };
  const active = Number(r.active_ads) || 0;
  g.active += active;
  g.fresh += Number(r.new_ads) || 0;
  const format = String(r.format || 'OTHER').toUpperCase();
  g.formats[format] = (g.formats[format] || 0) + active;
  g.advertisers.add(r.advertiser);
}

const brands = Object.values(groups).map(g => ({
  brand: g.brand,
  country: g.country,
  activeAds: g.active,
  newAds: g.fresh,
  textAds: g.formats.TEXT || 0,
  imageAds: g.formats.IMAGE || 0,
  videoAds: g.formats.VIDEO || 0,
  advertisers: [...g.advertisers],
}));

return [{ json: { brands, rowsFromBigQuery: rows.length, unmatchedAdvertisers: [...unmatched] } }];
