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

// BigQuery rows: one 'ALL' row per advertiser/country/format, plus one row per surface
const total = (advertiser, country, format, active, fresh, min, max) =>
  ({ advertiser, country, format, surface: 'ALL', active_ads: String(active), new_ads: String(fresh), shown_min: min === null ? null : String(min), shown_max: max === null ? null : String(max) });
const per = (advertiser, country, format, surface, active, min, max) =>
  ({ advertiser, country, format, surface, active_ads: active, new_ads: 0, shown_min: min, shown_max: max });

(async () => {
  const week1 = [
    total('Sixt GmbH & Co Autovermietung KG', 'DE', 'TEXT', 120, 8, 400000, 900000),
    per('Sixt GmbH & Co Autovermietung KG', 'DE', 'TEXT', 'SEARCH', 120, 400000, 900000),
    total('Sixt SE', 'DE', 'IMAGE', 30, 2, 50000, 100000),
    per('Sixt SE', 'DE', 'IMAGE', 'YOUTUBE', 20, 30000, 60000),
    per('Sixt SE', 'DE', 'IMAGE', 'SEARCH', 15, 20000, 40000),
    total('EUROPCAR International SASU', 'DE', 'TEXT', 80, 5, 100000, 200000),
    per('EUROPCAR International SASU', 'DE', 'TEXT', 'SEARCH', 80, 100000, 200000),
    total('Europcar Nederland B.V.', 'FR', 'VIDEO', 12, 1, null, null),
    { ...total('Hertz Autovermietung GmbH', 'DE', 'TEXT', 40, 3, 60000, 120000), open_ended: '2' },
    total('Sixty Something Ltd', 'DE', 'TEXT', 5, 0, 10, 20),
    total('UNIVERSAL RENT A CAR ESTABLISHMENT (europcar franchisee)', 'DE', 'TEXT', 27, 0, 10, 20),
  ];
  const w1 = await runWeek(week1, []);
  // Query: dates converted safely, totals plus a per-surface breakdown
  assert.match(w1.query.sql, /SAFE_CAST\(SUBSTR\(CAST\(r\.first_shown AS STRING\), 1, 10\) AS DATE\)/);
  assert.match(w1.query.sql, /r\.surface_serving_stats\.surface_serving_stats AS surfaces/);
  assert.match(w1.query.sql, /UNION ALL[\s\S]*UNNEST\(surfaces\) AS s/);
  assert.match(w1.query.sql, /r'\(\\bsixt\\b\)\|\(\^europcar\)/);
  // No integer overflow: sums in FLOAT64, open-ended upper bounds counted, not added
  assert.match(w1.query.sql, /SUM\(CAST\(shown_min AS FLOAT64\)\)/);
  assert.match(w1.query.sql, /COUNTIF\(CAST\(shown_max AS FLOAT64\) >= 1e12\) AS open_ended/);
  assert.ok(!/SUM\(shown_max\)/.test(w1.query.sql));
  // Grouping: legal names added up, surfaces kept apart from totals
  const sixtDE = w1.agg.brands.find(b => b.brand === 'SIXT' && b.country === 'DE');
  assert.deepStrictEqual([sixtDE.activeAds, sixtDE.newAds, sixtDE.textAds, sixtDE.imageAds, sixtDE.shownMin, sixtDE.shownMax],
    [150, 10, 120, 30, 450000, 1000000]);
  assert.deepStrictEqual(sixtDE.surfaces.map(s => [s.name, s.ads]), [['Search', 135], ['YouTube', 20]]);
  assert.deepStrictEqual(w1.agg.unmatchedAdvertisers, ['Sixty Something Ltd', 'UNIVERSAL RENT A CAR ESTABLISHMENT (europcar franchisee)']);
  assert.ok(w1.summary.report.includes('First run'));
  assert.ok(w1.summary.report.includes('shown 450k–1.0M'));
  assert.ok(w1.summary.report.includes('where: Search 135, YouTube 20'));
  assert.ok(w1.summary.report.includes('shown: no data'), 'missing ranges shown honestly');
  assert.ok(w1.summary.report.includes('shown 60k+ (2 ads have no upper bound)'), 'open-ended ranges shown as "+"');
  assert.deepStrictEqual(Object.keys(w1.rows[0]).sort(), ['active_ads', 'brand', 'country', 'image_ads', 'new_ads', 'period_days',
    'run_id', 'shown_max', 'shown_min', 'surfaces', 'text_ads', 'video_ads']);
  assert.strictEqual(w1.rows.find(r => r.brand === 'SIXT').surfaces, 'Search:135|YouTube:20');
  console.log(w1.summary.report);

  // ---------- Week 2 ----------
  const week2 = [
    total('Sixt SE', 'DE', 'TEXT', 140, 6, 500000, 1100000),
    per('Sixt SE', 'DE', 'TEXT', 'SEARCH', 140, 500000, 1100000),          // SIXT drops YouTube (had 20)
    total('EUROPCAR International SASU', 'DE', 'TEXT', 95, 25, 250000, 500000),
    total('EUROPCAR International SASU', 'DE', 'VIDEO', 30, 20, 150000, 300000),
    per('EUROPCAR International SASU', 'DE', 'TEXT', 'SEARCH', 95, 250000, 500000),
    per('EUROPCAR International SASU', 'DE', 'VIDEO', 'YOUTUBE', 30, 150000, 300000), // Europcar starts on YouTube
    total('Europcar Nederland B.V.', 'FR', 'VIDEO', 12, 0, null, null),
    total('Avis Budget EMEA Ltd', 'IT', 'IMAGE', 18, 18, 20000, 40000),
  ];
  const history = [{ run_id: 'example', brand: 'SIXT', country: 'DE', active_ads: 1 }, ...w1.rows.map(r => ({ ...r, run_id: '2026-01-01T00:00:00Z' }))];
  const w2 = await runWeek(week2, history);
  const kinds = w2.cmp.changes.map(c => `${c.brand}/${c.country}/${c.kind}`).sort();
  assert.deepStrictEqual(kinds, ['Avis Budget/IT/started', 'Europcar/DE/new surface', 'Europcar/DE/new-ads spike',
    'Europcar/DE/reach up', 'Europcar/DE/up', 'Hertz/DE/stopped', 'SIXT/DE/surface stopped']);
  assert.ok(w2.cmp.changes.some(c => c.message === 'Europcar in DE: started on YouTube (30 ads)'));
  assert.ok(w2.cmp.changes.some(c => c.message === 'Europcar in DE: ads shown at least 400,000 times (was 100,000)'));
  assert.ok(w2.summary.prompt.includes('"shown_range"'));
  assert.strictEqual(w2.summary.notify, true);
  console.log('\n' + w2.summary.report);
  console.log('\nCompetitor ads: all tests passed.');
})().catch(e => { console.error(e); process.exit(1); });
