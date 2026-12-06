// Share rows — share of voice per brand for this run, for the dashboard and its trend (data table serp_share).
const settings = $('Settings').first().json;
const { visibility } = $input.first().json;
const keywords = $('Summary').first().json.counted;
return visibility.map(b => ({ json: {
  run_id: settings.runId, brand: b.brand, kind: b.kind, share: b.visibility, top3: b.top3, top10: b.top10, keywords,
} }));
