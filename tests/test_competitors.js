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

  // ---------- The AI text is checked against the facts ----------
  {
    const { run, outputs } = createRunner();
    // Facts shaped like the real first run (6 Dec): no previous run
    const facts = { period_days: 7, previous_run: null, notable_changes: [], by_country: {
      DE: [
        { brand: 'Avis Budget', active: 4988, new: 12, shown_range: [29671000, 39186000], text: 4100, image: 800, video: 88, surfaces: { Search: 4500, YouTube: 300 } },
        { brand: 'SIXT', active: 3342, new: 40, shown_range: [48029000, 104772000], text: 3000, image: 300, video: 42, surfaces: { Search: 3100, YouTube: 200, Maps: 20 } },
        { brand: 'Europcar', active: 3310, new: 10, shown_range: [20000000, 30000000], text: 3000, image: 300, video: 10, surfaces: { Search: 3200 } },
      ],
      FR: [{ brand: 'Hertz', active: 1444, new: 5, shown_range: [109815000, 164055000], text: 200, image: 1200, video: 44, surfaces: { Search: 1000, YouTube: 400 } }],
    } };
    outputs['Summary'] = [{ json: { facts } }];
    const aiText = [
      'The market was stable with no notable changes since the last run.',
      'Avis Budget is most active in Germany with 4,988 ads, shown between 29,671,000 and 39,186,000 times, primarily using text.',
      'SIXT and Europcar are most active in Germany with over 3,300 ads each, shown between 48,029,000 and 104,772,000 times, also favoring text.',
      'Hertz is most active in France with 1,444 ads, shown between 109,815,000 and 164,055,000 times, with a focus on image formats.',
      'Hertz ran 2,000 video ads in France.',
      'All competitors are running ads across Search, YouTube, Shopping, Maps, and Google Play surfaces.',
    ].join('\n');
    const checked = (await run('competitors/check_summary.js', 'Check AI summary', [{ json: { output: aiText } }]))[0].json;
    assert.deepStrictEqual(checked.removed.map(r => r.why), [
      'first run: nothing to compare with yet',
      'figures for two or more brands in one line',
      'number not in the data (2,000)',
      'not every brand runs ads on YouTube, Shopping, Maps, Google Play',
    ]);
    assert.ok(checked.output.startsWith('Avis Budget is most active'));
    assert.ok(checked.output.includes('Hertz is most active in France'));
    assert.ok(checked.output.endsWith('(4 AI lines removed by the fact check)'));
    // Rounded numbers are fine when the line says so
    const ok = (await run('competitors/check_summary.js', 'Check AI summary', [{ json: { output: 'SIXT ran about 3,300 ads in Germany, shown at least 48M times.' } }]))[0].json;
    assert.deepStrictEqual(ok.removed, []);
    // Second real run (6 Dec): a reversed range and every surface listed for every brand
    const second = (await run('competitors/check_summary.js', 'Check AI summary', [{ json: { output: [
      'SIXT is most active in DE with 3342 ads shown between 104772000 and 48029000 times.',
      'Europcar maintains 3310 active ads in DE, mostly on Search and Maps.',
      'SIXT runs 3,342 ads in Germany, mostly on Search and YouTube.',
      'SIXT in DE: new ads down from 40 to 12.',
    ].join('\n') } }]))[0].json;
    assert.deepStrictEqual(second.removed.map(r => r.why), ['range is the wrong way round', 'Europcar has no ads on Maps']);
    assert.ok(second.output.startsWith('SIXT runs 3,342 ads'));
    const empty = (await run('competitors/check_summary.js', 'Check AI summary', [{ json: { output: 'All brands grew by 9,999 ads.' } }]))[0].json;
    assert.strictEqual(empty.output, '', 'nothing left: no AI section in the message');
  }

  // ---------- The Telegram message ----------
  {
    const { run, outputs } = createRunner();
    await run(null, 'Settings', [{ json: {} }], { code: settingsCode });
    const b = (brand, country, activeAds, newAds, shownMin, shownMax, openEnded = 0) => ({ brand, country, activeAds, newAds, shownMin, shownMax, openEnded, surfaces: [] });
    outputs['Summary'] = [{ json: { report: 'full report' } }];
    outputs['Compare with last week'] = [{ json: { previousRun: '2026-12-06T21:50:00Z', changes: [
      { message: 'Hertz in FR: active ads up from 1100 to 1444' }, { message: 'Enterprise in FR: started on YouTube (12 ads) <b>' }],
      brands: [b('Avis Budget', 'DE', 4988, 12, 29671000, 39186000), b('SIXT', 'DE', 3309, 40, 104772000, 99539000, 3),
        b('Europcar', 'DE', 3514, 10, 48029000, 49351000), b('Hertz', 'FR', 1444, 5, 109815000, 164055000),
        b('Enterprise', 'FR', 1042, 34, 14551000, 17643000), b('SIXT', 'AT', 120, 2, 950000, 1200000)] } }];
    const msg = (await run('competitors/message.js', 'Build message', [{ json: { output: 'SIXT runs 3,309 ads in Germany, mostly on Search.\n(1 AI line removed by the fact check)', removed: [{}] } }]))[0].json.message;
    console.log('\n--- Telegram message ---\n' + msg + '\n---');
    assert.ok(msg.indexOf('Germany') < msg.indexOf('France') && msg.indexOf('France') < msg.indexOf('Austria'), 'biggest market first');
    assert.ok(msg.includes('104.8M+'), 'open-ended range');
    assert.ok(msg.includes('29.7–39.2M') && msg.includes('950k–1.2M'));
    assert.ok(msg.includes('started on YouTube (12 ads) &lt;b&gt;'), 'text from data is escaped for HTML');
    assert.ok(msg.includes('1 line removed by the fact check') && !msg.includes('(1 AI line'));
    assert.ok(msg.length < 4000);
  }
  console.log('\nCompetitor ads: all tests passed.');
})().catch(e => { console.error(e); process.exit(1); });
