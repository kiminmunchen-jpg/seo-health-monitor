// Usage: node tests/test_competitors.js
const assert = require('assert');
const { createRunner, expand } = require('./harness');

const settingsCode = expand('competitors/settings.js').replace("'__PROJECT_ID__'", "'demo-project'");

async function runWeek(bigQueryRows, history) {
  const { run, outputs } = createRunner();
  await run(null, 'Settings', [{ json: {} }], { code: settingsCode });
  outputs['Load history'] = history.length ? history.map(json => ({ json })) : [{ json: {} }];
  const query = (await run('competitors/build_query.js', 'Build query', [{ json: {} }]))[0].json;
  const agg = await run('competitors/aggregate.js', 'Group by brand', bigQueryRows.map(json => ({ json })));
  const cmp = await run('competitors/compare.js', 'Compare with last week', agg);
  const rows = (await run('competitors/prepare_rows.js', 'Prepare rows', cmp)).map(r => r.json);
  const summary = (await run('competitors/summary.js', 'Summary', rows.map(json => ({ json }))))[0].json;
  return { query, agg: agg[0].json, cmp: cmp[0].json, rows, summary };
}

(async () => {
  const week1 = [
    { advertiser: 'Sixt GmbH & Co Autovermietung KG', country: 'DE', format: 'TEXT', active_ads: '120', new_ads: '8' },
    { advertiser: 'Sixt SE', country: 'DE', format: 'IMAGE', active_ads: '30', new_ads: '2' },
    { advertiser: 'Europcar International', country: 'DE', format: 'TEXT', active_ads: '80', new_ads: '5' },
    { advertiser: 'Europcar International', country: 'FR', format: 'VIDEO', active_ads: '12', new_ads: '1' },
    { advertiser: 'Hertz Autovermietung GmbH', country: 'DE', format: 'TEXT', active_ads: '40', new_ads: '3' },
    { advertiser: 'Sixty Something Ltd', country: 'DE', format: 'TEXT', active_ads: '5', new_ads: '0' },
    { advertiser: 'UNIVERSAL RENT A CAR ESTABLISHMENT (europcar franchisee)', country: 'DE', format: 'TEXT', active_ads: '27', new_ads: '0' },
  ];
  const w1 = await runWeek(week1, []);
  // Query
  assert.match(w1.query.sql, /UNNEST\(region_stats\) AS r/);
  assert.match(w1.query.sql, /r\.region_code IN \('DE', 'FR', 'IT', 'ES', 'NL', 'AT'\)/);
  assert.match(w1.query.sql, /r'\(\\bsixt\\b\)\|\(\^europcar\)/, 'brand regex passed to BigQuery as a raw string');
assert.match(w1.query.sql, /SAFE_CAST\(SUBSTR\(CAST\(r\.first_shown AS STRING\), 1, 10\) AS DATE\)/, 'text dates converted safely');
  // Grouping
  const sixtDE = w1.agg.brands.find(b => b.brand === 'SIXT' && b.country === 'DE');
  assert.deepStrictEqual([sixtDE.activeAds, sixtDE.newAds, sixtDE.textAds, sixtDE.imageAds], [150, 10, 120, 30], 'two legal names added up');
  assert.deepStrictEqual(w1.agg.unmatchedAdvertisers, ['Sixty Something Ltd', 'UNIVERSAL RENT A CAR ESTABLISHMENT (europcar franchisee)'], "'sixt' does not match 'sixty'; Europcar only when the name starts with it");
  assert.ok(w1.summary.report.includes('First run'));
  assert.deepStrictEqual(Object.keys(w1.rows[0]).sort(), ['active_ads', 'brand', 'country', 'image_ads', 'new_ads', 'period_days', 'run_id', 'text_ads', 'video_ads']);
  console.log(w1.summary.report);

  // ---------- Week 2: Europcar ramps up in DE, Hertz stops in DE, Avis starts in IT ----------
  const week2 = [
    { advertiser: 'Sixt SE', country: 'DE', format: 'TEXT', active_ads: 140, new_ads: 6 },
    { advertiser: 'Europcar International', country: 'DE', format: 'TEXT', active_ads: 95, new_ads: 25 },
    { advertiser: 'Europcar International', country: 'DE', format: 'VIDEO', active_ads: 30, new_ads: 20 },
    { advertiser: 'Europcar International', country: 'FR', format: 'VIDEO', active_ads: 12, new_ads: 0 },
    { advertiser: 'Avis Budget EMEA Ltd', country: 'IT', format: 'IMAGE', active_ads: 18, new_ads: 18 },
  ];
  const history = [{ run_id: 'example', brand: 'SIXT', country: 'DE', active_ads: 1 }, ...w1.rows.map(r => ({ ...r, run_id: '2026-01-01T00:00:00Z' }))];
  const w2 = await runWeek(week2, history);
  const kinds = w2.cmp.changes.map(c => `${c.brand}/${c.country}/${c.kind}`).sort();
  assert.deepStrictEqual(kinds, ['Avis Budget/IT/started', 'Europcar/DE/new-ads spike', 'Europcar/DE/up', 'Hertz/DE/stopped']);
  assert.strictEqual(w2.summary.notify, true);
  assert.ok(w2.summary.prompt.includes('"notable_changes"'));
  console.log('\n' + w2.summary.report);
  console.log('\nCompetitor ads: all tests passed.');
})().catch(e => { console.error(e); process.exit(1); });
