// SERP rules shared by "Read results", "Compare with last run" and "Apply confirmations":
// how one Google results page from DataForSEO becomes facts per keyword, and what counts as a change.

// Brands are matched on the registrable domain only ("car-rental.sixt.com" → sixt.com), so app stores and
// download sites like "sixt.de.aptoide.com" or "sixt.en.download.it" don't count as SIXT
const TWO_PART = /\.(co|com|org|net|gov|ac)\.[a-z]{2}$/i;
const registrable = domain => {
  const parts = String(domain || '').toLowerCase().replace(/^https?:\/\//, '').split('/')[0].replace(/^www\./, '').split('.').filter(Boolean);
  return parts.slice(TWO_PART.test(parts.join('.')) ? -3 : -2).join('.');
};
// Since late 2026 Google links organic results through google.com/goto redirects. The real site is then only in
// the breadcrumb ("https://www.sixt.de › mietwagen › ..."); the page URL is unknown.
const isGoto = o => /google\.[a-z.]+\/goto/i.test(String(o.url || '')) || /^(www\.)?google\.[a-z.]+$/i.test(String(o.domain || ''));
const fromBreadcrumb = b => (String(b || '').match(/^\s*(?:https?:\/\/)?([a-z0-9.-]+\.[a-z]{2,})/i) || [])[1] || '';
function siteOf(o) {
  if (!isGoto(o)) return { domain: o.domain || String(o.url || '').replace(/^https?:\/\//i, '').split('/')[0], url: o.url || '', resolved: true };
  return { domain: fromBreadcrumb(o.breadcrumb) || o.website_name || o.domain || '', url: '', resolved: false };
}
const cleanUrl = url => String(url || '').replace(/^https?:\/\//i, '').replace(/[?#].*$/, '').replace(/\/+$/, '').toLowerCase();
const fold = s => String(s || '').toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss');

// Every cited source inside an AI Overview, wherever it sits (references of its elements)
function citedDomains(node, found = new Set()) {
  if (Array.isArray(node)) node.forEach(n => citedDomains(n, found));
  else if (node && typeof node === 'object') {
    if (node.type === 'ai_overview_reference' && node.domain) found.add(String(node.domain).toLowerCase());
    for (const v of Object.values(node)) if (v && typeof v === 'object') citedDomains(v, found);
  }
  return found;
}

function serpRules(settings) {
  const matchers = settings.brands.map(b => ({ ...b, re: new RegExp(b.domain, 'i'), name: fold(b.brand) }));
  const brandOf = domain => (matchers.find(m => m.re.test(registrable(domain))) || {}).brand || null;
  // A map-pack entry may have no website: then the business name counts ("SIXT Autovermietung München Hbf")
  const brandOfPlace = p => brandOf(p.domain || p.url) ||
    (matchers.find(m => new RegExp(`(^|[^a-z])${m.name.split(' ')[0]}([^a-z]|$)`).test(fold(p.title))) || {}).brand || null;

  // The city a keyword is about, so it can be searched from there (null = the whole country)
  function cityOf(keyword) {
    const k = ` ${fold(keyword).replace(/[^a-z0-9]+/g, ' ')} `;
    return (settings.cities || []).find(c => c.match.some(m => k.includes(` ${m} `))) || null;
  }

  function parse(asked, resp) {
    const task = (resp?.tasks || [])[0];
    const cost = Number(task?.cost ?? resp?.cost ?? 0) || 0;
    if (!task || task.status_code !== 20000) {
      return { cost, failed: { keyword: asked.keyword, reason: task?.status_message || resp?.status_message || resp?.error?.message || resp?.message || 'no answer' } };
    }
    const result = (task.result || [])[0] || {};
    const items = result.items || [];
    // Organic results in page order. The position is DataForSEO's rank_group; if that is missing, the order on the page.
    const organic = items.filter(x => x.type === 'organic')
      .map((o, i) => ({ ...o, pos: Number(o.rank_group) || i + 1, ...siteOf(o) }))
      .sort((x, y) => x.pos - y.pos);
    const best = {};
    for (const o of organic) { const b = brandOf(o.domain); if (b && !best[b]) best[b] = { position: o.pos, url: o.url }; }
    // On city searches Google shows the big rental brands in its own blocks: the comparison carousel
    // ("compare_sites") and the map pack ("local_pack"). Being there is visibility too, so it is recorded.
    const carousel = [...new Set(items.filter(x => x.type === 'compare_sites').flatMap(x => x.items || []).map(e => brandOf(e.domain || e.url)).filter(Boolean))];
    const mapPack = [...new Set(items.filter(x => x.type === 'local_pack').map(brandOfPlace).filter(Boolean))];
    // Data check: Google never fills its top 10 with one site, so 4+ results from one untracked domain means
    // the page wasn't read correctly. Tracked brands may repeat on their own searches ("sixt app").
    const perDomain = {};
    for (const o of organic) { if (brandOf(o.domain)) continue; const d = registrable(o.domain); perDomain[d] = (perDomain[d] || 0) + 1; }
    const [topDomain, topCount] = Object.entries(perDomain).sort((x, y) => y[1] - x[1])[0] || ['', 0];
    const types = {};
    for (const x of items) types[x.type] = (types[x.type] || 0) + 1;
    const us = settings.ourBrand;
    const ours = best[us] || null;
    const rivals = Object.entries(best).filter(([b]) => b !== us).sort((x, y) => x[1].position - y[1].position);
    const ai = items.find(x => x.type === 'ai_overview');
    const citedBrands = ai ? [...new Set([...citedDomains(ai)].map(brandOf).filter(Boolean))] : [];
    return { cost, result: {
      keyword: asked.keyword, normalised: asked.normalised, cluster: asked.cluster, location: asked.location || settings.locationName,
      ourPosition: ours ? ours.position : 0,           // 0 = not in the top 10
      ourUrl: ours ? ours.url : '',
      rivalBrand: rivals.length ? rivals[0][0] : '',
      rivalPosition: rivals.length ? rivals[0][1].position : 0,
      positions: Object.fromEntries(Object.entries(best).map(([b, v]) => [b, v.position])),
      top3: organic.slice(0, 3).map(o => String(o.domain || '').replace(/^www\./, '')),
      ads: [...new Set(items.filter(x => x.type === 'paid').map(x => brandOf(x.domain) || String(x.domain || '').replace(/^www\./, '')))],
      carousel, mapPack, oursInCarousel: carousel.includes(us), oursInMapPack: mapPack.includes(us),
      aiOverview: !!ai, oursCited: citedBrands.includes(us), citedBrands,
      // Does Google rank the page the keyword workflow suggested? Only when the real URL is known.
      matchesSuggestion: ours && ours.url && asked.suggestedPage ? (cleanUrl(ours.url) === cleanUrl(asked.suggestedPage) ? 'yes' : 'no') : '',
      unresolved: organic.filter(o => !o.resolved).length,
      organicCount: organic.length,
      suspicious: topCount >= 4 ? `${topDomain} ${topCount} times in the top 10` : '',
      checkUrl: result.check_url || '',
      features: Object.entries(types).map(([t, c]) => `${t}:${c}`).join(', '),
      topDomains: organic.slice(0, 10).map(o => `${o.pos}. ${String(o.domain).replace(/^www\./, '')}`).join(' | '),
    } };
  }

  // What moved since the previous run, by fixed thresholds
  const DROP = 3, GAIN = 3;
  const pos = p => (Number(p) > 0 ? `#${p}` : 'not in top 10');
  function changesFor(r, prev) {
    const out = [];
    if (!prev || r.suspicious || Number(prev.sixt_position) === -1) return out;
    const us = settings.ourBrand;
    const before = Number(prev.sixt_position) || 0;
    const now = r.ourPosition;
    const was = before || 11; // "not in top 10" counts as 11 for the arithmetic
    const is = now || 11;
    if (is - was >= DROP) out.push({ keyword: r.keyword, kind: 'drop', critical: true, message: `${us} ${pos(before)} → ${pos(now)} for "${r.keyword}"` });
    else if (was - is >= GAIN) out.push({ keyword: r.keyword, kind: 'gain', critical: false, message: `${us} ${pos(before)} → ${pos(now)} for "${r.keyword}"` });
    const prevRival = Number(prev.competitor_position) || 0;
    if (r.rivalPosition && r.rivalPosition < is && !(prevRival && prevRival < was) && before) {
      out.push({ keyword: r.keyword, kind: 'overtaken', critical: true, message: `${r.rivalBrand} (#${r.rivalPosition}) now ranks above ${us} (${pos(now)}) for "${r.keyword}"` });
    }
    if (String(prev.sixt_in_ai_overview) === 'true' && r.aiOverview && !r.oursCited) {
      out.push({ keyword: r.keyword, kind: 'ai citation lost', critical: false, message: `${us} no longer cited in the AI Overview for "${r.keyword}"` });
    }
    return out;
  }

  return { parse, changesFor, cityOf, brandOf };
}
