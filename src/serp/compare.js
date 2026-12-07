// Compare with last run — what moved since the previous check, decided by fixed thresholds (lib/serp.js).
// Every keyword with a change is fetched once more before anything is reported (see "Apply confirmations").
// @include lib/serp.js
const settings = $('Settings').first().json;
const rules = serpRules(settings);
const { results, failed, cost, skipped } = $('Read results').first().json;
const history = $('Load history').all().map(item => item.json)
  .filter(r => r.keyword && r.run_id && r.run_id !== 'example' && r.run_id !== settings.runId);
const lastRun = history.reduce((max, r) => (r.run_id > max ? r.run_id : max), '');
const previous = {};
for (const r of history.filter(r => r.run_id === lastRun)) previous[String(r.keyword).toLowerCase()] = r;

const changes = lastRun ? results.flatMap(r => rules.changesFor(r, previous[r.normalised])) : [];
return [{ json: { results, failed, cost, skipped, changes, previousRun: lastRun || null, previous } }];
