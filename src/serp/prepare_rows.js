// Prepare rows — exactly the columns of the serp_positions data table, one row per keyword.
const settings = $('Settings').first().json;
const { results } = $input.first().json;
return results.map(r => ({ json: {
  run_id: settings.runId,
  keyword: r.normalised,
  cluster: r.cluster,
  sixt_position: r.suspicious ? -1 : r.ourPosition,          // 0 = not in the top 10, -1 = page misread, not counted
  sixt_url: r.ourUrl,
  best_competitor: r.rivalBrand,
  competitor_position: r.suspicious ? -1 : r.rivalPosition,  // 0 = no tracked competitor in the top 10
  top3: r.top3.join(' | '),
  ads_by: r.ads.join(' | '),
  ai_overview: r.aiOverview,
  sixt_in_ai_overview: r.oursCited,
  ranking_page_matches: r.matchesSuggestion,
  sixt_in_carousel: r.oursInCarousel,     // Google's comparison carousel ("compare_sites")
  sixt_in_map_pack: r.oursInMapPack,      // Google's map pack ("local_pack")
  location: r.location,
} }));
