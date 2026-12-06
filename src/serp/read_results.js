// Read results — turns each Google results page from DataForSEO into a few facts per keyword:
// SIXT's organic position and URL, the best competitor, the top 3 domains, who has ads on the page,
// and whether there is an AI Overview and whether SIXT is cited in it.
const settings = $('Settings').first().json;
const asked = $('Pick keywords').all().map(item => item.json);
const responses = $input.all().map(item => item.json);

const matchers = settings.brands.map(b => ({ ...b, re: new RegExp(b.domain, 'i') }));
// Brands are matched on the registrable domain only ("car-rental.sixt.com" → sixt.com), so app stores and
// download sites like "sixt.de.aptoide.com" or "sixt.en.download.it" don't count as SIXT
const TWO_PART = /\.(co|com|org|net|gov|ac)\.[a-z]{2}$/i;
const registrable = domain => {
  const parts = String(domain || '').toLowerCase().replace(/^www\./, '').split('.').filter(Boolean);
  return parts.slice(TWO_PART.test(parts.join('.')) ? -3 : -2).join('.');
};
const brandOf = domain => (matchers.find(m => m.re.test(registrable(domain))) || {}).brand || null;
// Since late 2026 Google links organic results through google.com/goto redirects. DataForSEO resolves most of them
// (resolve_goto_urls), but not always: then "domain" is google.com and the real site is only in the breadcrumb
// ("https://www.sixt.de › mietwagen › ..."). Use that, and treat the URL as unknown.
const isGoto = o => /google\.[a-z.]+\/goto/i.test(String(o.url || '')) || /^(www\.)?google\.[a-z.]+$/i.test(String(o.domain || ''));
const fromBreadcrumb = b => (String(b || '').match(/^\s*(?:https?:\/\/)?([a-z0-9.-]+\.[a-z]{2,})/i) || [])[1] || '';
function siteOf(o) {
  if (!isGoto(o)) return { domain: o.domain || String(o.url || '').replace(/^https?:\/\//i, '').split('/')[0], url: o.url || '', resolved: true };
  return { domain: fromBreadcrumb(o.breadcrumb) || o.website_name || o.domain || '', url: '', resolved: false };
}
const clean = url => String(url || '').replace(/^https?:\/\//i, '').replace(/[?#].*$/, '').replace(/\/+$/, '').toLowerCase();

// Every cited source inside an AI Overview, wherever it sits (references of its elements)
function citedDomains(node, found = new Set()) {
  if (Array.isArray(node)) node.forEach(n => citedDomains(n, found));
  else if (node && typeof node === 'object') {
    if (node.type === 'ai_overview_reference' && node.domain) found.add(String(node.domain).toLowerCase());
    for (const v of Object.values(node)) if (v && typeof v === 'object') citedDomains(v, found);
  }
  return found;
}

const results = [];
const failed = [];
let cost = 0;
asked.forEach((a, i) => {
  const resp = responses[i] || {};
  const task = (resp.tasks || [])[0];
  cost += Number(task?.cost ?? resp.cost ?? 0) || 0;
  if (!task || task.status_code !== 20000) {
    failed.push({ keyword: a.keyword, reason: task?.status_message || resp.status_message || resp.error?.message || resp.message || 'no answer' });
    return;
  }
  const items = (task.result || [])[0]?.items || [];
  // DataForSEO's link to the results page exactly as it was fetched, to compare with your own Google search
  const checkUrl = (task.result || [])[0]?.check_url || '';
  // Organic results in page order. The position is DataForSEO's rank_group; if that is missing, the order on the page.
  const organic = items.filter(x => x.type === 'organic')
    .map((o, i) => ({ ...o, pos: Number(o.rank_group) || i + 1, ...siteOf(o) }))
    .sort((x, y) => x.pos - y.pos);
  // Best organic position per brand
  const best = {};
  for (const o of organic) {
    const b = brandOf(o.domain);
    if (b && !best[b]) best[b] = { position: o.pos, url: o.url };
  }
  // Which SERP features were on the page, for checking the data ("organic:8, paid:4, ai_overview:1, ...")
  // Data check: Google never fills its top 10 with one site, so 4+ results from one domain means the page wasn't
  // read correctly (seen on 6 Dec: gelbeseiten.de 9 times for "sixt kundenservice"). Such keywords are flagged and
  // left out of share of voice, "not in top 10" and changes.
  const perDomain = {};
  // Tracked brands are left out: Google can show a brand's own site several times for its own searches ("sixt app")
  for (const o of organic) { if (brandOf(o.domain)) continue; const d = registrable(o.domain); perDomain[d] = (perDomain[d] || 0) + 1; }
  const [topDomain, topCount] = Object.entries(perDomain).sort((x, y) => y[1] - x[1])[0] || ['', 0];
  const suspicious = topCount >= 4 ? `${topDomain} ${topCount} times in the top 10` : '';
  const types = {};
  for (const x of items) types[x.type] = (types[x.type] || 0) + 1;
  const ours = best[settings.ourBrand] || null;
  const rivals = Object.entries(best).filter(([b]) => b !== settings.ourBrand).sort((x, y) => x[1].position - y[1].position);
  const ads = [...new Set(items.filter(x => x.type === 'paid').map(x => brandOf(x.domain) || String(x.domain || '').replace(/^www\./, '')))];
  const ai = items.find(x => x.type === 'ai_overview');
  const cited = ai ? [...citedDomains(ai)] : [];
  const citedBrands = [...new Set(cited.map(brandOf).filter(Boolean))];
  results.push({
    keyword: a.keyword,
    normalised: a.normalised,
    cluster: a.cluster,
    ourPosition: ours ? ours.position : 0,           // 0 = not in the top 10
    ourUrl: ours ? ours.url : '',
    rivalBrand: rivals.length ? rivals[0][0] : '',
    rivalPosition: rivals.length ? rivals[0][1].position : 0,
    positions: Object.fromEntries(Object.entries(best).map(([b, v]) => [b, v.position])),
    top3: organic.slice(0, 3).map(o => String(o.domain || '').replace(/^www\./, '')),
    ads,
    aiOverview: !!ai,
    oursCited: citedBrands.includes(settings.ourBrand),
    citedBrands,
    // Does Google rank the page the keyword workflow suggested?
    // Only when the real URL is known (an unresolved goto link hides it)
    matchesSuggestion: ours && ours.url && a.suggestedPage ? (clean(ours.url) === clean(a.suggestedPage) ? 'yes' : 'no') : '',
    unresolved: organic.filter(o => !o.resolved).length,
    organicCount: organic.length,
    suspicious,
    checkUrl,
    features: Object.entries(types).map(([t, c]) => `${t}:${c}`).join(', '),
    topDomains: organic.slice(0, 10).map(o => `${o.pos}. ${String(o.domain).replace(/^www\./, '')}`).join(' | '),
  });
});

return [{ json: { results, failed, cost: Math.round(cost * 10000) / 10000, skipped: asked[0]?.skipped || 0 } }];
