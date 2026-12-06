// Rows for the table — one row per keyword, exactly the columns of the keyword_clusters data table.
const first = $('Prepare keywords').first().json;
const { clusters } = $input.first().json;
const runId = new Date().toISOString();

return clusters.flatMap(c => c.keywords.map(k => ({ json: {
  run_id: runId,
  market: first.market,
  cluster: c.name,
  intent: c.intent,
  keyword: k,
  suggested_page: c.suggestedPage || '',
  match_score: c.matchScore,
  content_gap: c.gap,
} })));
