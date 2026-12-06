// Pick keywords — the keywords of one market from the Keywords sheet, one item per keyword with the
// DataForSEO request body. Capped by maxKeywords in Settings, because every keyword is one paid request.
const settings = $('Settings').first().json;
const normalise = k => String(k).trim().toLowerCase().replace(/\s+/g, ' ').replace(/^"|"$/g, '');

const rows = $input.all().map(item => item.json).filter(r => String(r.Keyword || '').trim());
const seen = new Set();
const picked = [];
const only = (settings.onlyKeywords || []).map(normalise);
for (const r of rows) {
  if (only.length && !only.includes(normalise(r.Keyword))) continue;
  const market = String(r.Market || '').trim() || settings.market;
  const k = normalise(r.Keyword);
  if (market !== settings.market || seen.has(k)) continue;
  seen.add(k);
  picked.push(r);
}
if (picked.length === 0) return []; // no keywords for this market: the workflow stops here

return picked.slice(0, settings.maxKeywords).map(r => ({ json: {
  keyword: r.Keyword,                       // as written in the sheet, to update the right row
  normalised: normalise(r.Keyword),
  cluster: r.Cluster || '',
  suggestedPage: r['Suggested page'] || '',
  // Live mode takes one task per request
  body: [{ keyword: normalise(r.Keyword), location_name: settings.locationName, language_name: settings.languageName,
           device: settings.device, depth: 10,
           // Google now links organic results through google.com/goto redirects; DataForSEO can resolve them to the real URL
           resolve_goto_urls: settings.resolveGotoUrls !== false }],
  skipped: Math.max(0, picked.length - settings.maxKeywords),
} }));
