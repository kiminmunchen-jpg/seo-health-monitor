// Usage: node tests/test_serp.js
const assert = require('assert');
const { createRunner } = require('./harness');

// A DataForSEO Live answer, shaped like the documented response: tasks[0].result[0].items[]
const page = (status, items) => ({ status_code: 20000, cost: 0.002, tasks: [{ status_code: status, status_message: status === 20000 ? 'Ok.' : 'Authentication failed', cost: 0.002,
  result: status === 20000 ? [{ keyword: 'x', items }] : null }] });
const org = (rank, domain, url) => ({ type: 'organic', rank_group: rank, domain, url: url || `https://${domain}/` });
const paid = domain => ({ type: 'paid', rank_group: 1, domain });
const aiOverview = domains => ({ type: 'ai_overview', items: [{ type: 'ai_overview_element', references: domains.map(d => ({ type: 'ai_overview_reference', domain: d, url: `https://${d}/x` })) }] });

const sheet = [
  { Keyword: 'Mietwagen München', Market: 'Germany (German)', Cluster: 'mietwagen münchen', 'Suggested page': 'https://www.sixt.de/mietwagen/deutschland/muenchen/' },
  { Keyword: 'transporter mieten', Market: '', Cluster: 'transporter mieten', 'Suggested page': 'https://www.sixt.de/lkw/' },
  { Keyword: 'mietwagen mallorca', Market: 'Germany (German)', Cluster: '', 'Suggested page': '' },
  { Keyword: 'car hire london', Market: 'United Kingdom (English)' },       // other market: skipped
  { Keyword: 'mietwagen münchen', Market: 'Germany (German)' },             // duplicate: skipped
  { Keyword: '', Market: 'Germany (German)' },
];

// secondAnswers: { keyword: answer } for the confirmation fetch; by default the same answer as the first fetch
async function runWeek(answers, history, secondAnswers = {}) {
  const { run, outputs } = createRunner();
  await run('serp/settings.js', 'Settings', [{ json: {} }]);
  const picked = await run('serp/pick_keywords.js', 'Pick keywords', sheet.map(json => ({ json })));
  await run('serp/read_results.js', 'Read results', answers.map(json => ({ json })));
  outputs['Load history'] = history.length ? history.map(json => ({ json })) : [{ json: {} }];
  const first = await run('serp/compare.js', 'Compare with last run', [{ json: {} }]);
  if (first[0].json.changes.length) {
    const requests = await run('serp/confirm_requests.js', 'Confirm requests', first);
    outputs['Confirm with second fetch'] = requests.map(r => ({ json: secondAnswers[r.json.keyword] ??
      answers[picked.findIndex(p => p.json.keyword === r.json.keyword)] }));
  }
  const cmp = await run('serp/apply_confirmations.js', 'Apply confirmations', first);
  const rows = (await run('serp/prepare_rows.js', 'Prepare rows', cmp)).map(r => r.json);
  const sheetRows = (await run('serp/rows_for_sheet.js', 'Rows for the sheet', cmp)).map(r => r.json);
  const summary = (await run('serp/summary.js', 'Summary', cmp))[0].json;
  const share = (await run('serp/share_rows.js', 'Share rows', [{ json: summary }])).map(r => r.json);
  return { share, picked: picked.map(p => p.json), cmp: cmp[0].json, rows, sheetRows, summary };
}

(async () => {
  // ---------- Week 1 ----------
  const week1 = [
    page(20000, [paid('www.sixt.de'), paid('www.check24.de'),
      aiOverview(['www.sixt.de', 'www.adac.de']),
      org(1, 'www.sixt.de', 'https://www.sixt.de/mietwagen/deutschland/muenchen/'), org(2, 'www.europcar.de'), org(3, 'www.check24.de'),
      org(4, 'www.sixt.com'), org(5, 'www.hertz.de')]),
    page(20000, [org(1, 'www.europcar.de'), org(2, 'www.sixt.de', 'https://www.sixt.de/lkw-mieten'), org(3, 'www.mysixtblog.de')]),
    page(40100, []),
  ];
  const w1 = await runWeek(week1, []);
  assert.deepStrictEqual(w1.picked.map(p => p.keyword), ['Mietwagen München', 'transporter mieten', 'mietwagen mallorca'], 'one market, no duplicates, no empty rows');
  assert.deepStrictEqual(w1.picked[0].body, [{ keyword: 'mietwagen münchen', location_coordinate: '48.1374,11.5755,200', language_name: 'German',
    se_domain: 'google.de', device: 'desktop', depth: 10, resolve_goto_urls: false }], 'city keyword searched from Munich');
  assert.deepStrictEqual(w1.picked[1].body[0].location_name, 'Germany', 'no city: whole country');
  assert.strictEqual(w1.picked[0].location, 'München');

  const [munich, van] = w1.cmp.results;
  assert.strictEqual(munich.ourPosition, 1, 'best of sixt.de #1 and sixt.com #4');
  assert.strictEqual(munich.rivalBrand, 'Europcar');
  assert.deepStrictEqual(munich.ads, ['SIXT', 'Check24']);
  assert.strictEqual(munich.aiOverview, true);
  assert.strictEqual(munich.oursCited, true);
  assert.strictEqual(munich.matchesSuggestion, 'yes');
  assert.strictEqual(van.ourPosition, 2);
  assert.strictEqual(van.positions.SIXT, 2, '"mysixtblog.de" is not SIXT');
  assert.strictEqual(van.matchesSuggestion, 'no', 'Google ranks /lkw-mieten, the sheet suggested /lkw/');
  assert.deepStrictEqual(w1.cmp.failed, [{ keyword: 'mietwagen mallorca', reason: 'Authentication failed' }]);
  assert.strictEqual(w1.cmp.cost, 0.006);

  assert.deepStrictEqual(Object.keys(w1.rows[0]), ['run_id', 'keyword', 'cluster', 'sixt_position', 'sixt_url', 'best_competitor',
    'competitor_position', 'top3', 'ads_by', 'ai_overview', 'sixt_in_ai_overview', 'ranking_page_matches',
    'sixt_in_carousel', 'sixt_in_map_pack', 'location']);
  assert.strictEqual(w1.sheetRows[0].Keyword, 'Mietwagen München', 'sheet spelling kept, to update the right row');
  assert.strictEqual(w1.sheetRows[0]['AI Overview'], 'yes, SIXT cited');
  assert.strictEqual(w1.sheetRows[1]['Best competitor'], 'Europcar #1');
  const vis = Object.fromEntries(w1.summary.visibility.map(b => [b.brand, b.visibility]));
  assert.ok(vis.Europcar > 0 && vis.SIXT > vis.Hertz, 'visibility from positions');
  assert.ok(w1.summary.message.includes('First run'));
  assert.ok(w1.summary.message.includes('⚠️ 1 keywords failed: Authentication failed'));
  assert.ok(w1.summary.message.includes('different SIXT page than suggested for <b>1</b>'));
  assert.strictEqual(w1.summary.notify, true);
  assert.deepStrictEqual(Object.keys(w1.share[0]), ['run_id', 'brand', 'kind', 'share', 'top3', 'top10', 'keywords']);
  assert.strictEqual(w1.share[0].keywords, 2);

  // ---------- Week 2: SIXT drops for Munich, Europcar overtakes, AI citation lost ----------
  const history = w1.rows.map(r => ({ ...r, run_id: '2026-12-07T06:30:00.000Z' }));
  const week2 = [
    page(20000, [aiOverview(['www.adac.de']), org(1, 'www.europcar.de'), org(2, 'www.check24.de'), org(3, 'www.hertz.de'), org(5, 'www.sixt.de')]),
    page(20000, [org(1, 'www.sixt.de'), org(2, 'www.europcar.de')]),
    page(20000, [org(1, 'www.sixt.de')]),
  ];
  const w2 = await runWeek(week2, history);
  const msgs = w2.cmp.changes.map(c => c.message);
  assert.deepStrictEqual(msgs, [
    'SIXT #1 → #5 for "Mietwagen München"',
    'Europcar (#1) now ranks above SIXT (#5) for "Mietwagen München"',
    'SIXT no longer cited in the AI Overview for "Mietwagen München"',
  ]);
  assert.ok(w2.summary.message.includes('🔴 SIXT #1 → #5'));
  assert.ok(w2.summary.message.includes('🟠 SIXT no longer cited'));
  assert.ok(w2.summary.visibility.reduce((s, b) => s + b.visibility, 0) <= 100, 'shares add up to at most 100%');
  assert.ok(!w2.summary.message.includes('failed'));
  // Real first run (6 Dec): a 403 with DataForSEO's JSON as the error text, and pages whose organic items have no rank_group
  {
    const raw = '403 - "{\\"version\\":\\"0.1.20261117\\",\\"status_code\\":40104,\\"status_message\\":\\"Please verify your account before using the API. You can complete verification in the user panel: https:\\\\/\\\\/app.dataforseo.com\\\\/ .\\",\\"tasks\\":null}"';
    const noRank = { status_code: 20000, tasks: [{ status_code: 20000, cost: 0.002, result: [{ items: [aiOverview(['www.sixt.de']),
      { type: 'organic', url: 'https://www.check24.de/mietwagen/' }, { type: 'organic', domain: 'www.sixt.de', url: 'https://www.sixt.de/m/' }] }] }] };
    const empty = { status_code: 20000, tasks: [{ status_code: 20000, cost: 0.002, result: [{ items: [aiOverview(['www.sixt.de'])] }] }] };
    const w3 = await runWeek([noRank, empty, { error: { message: raw } }], []);
    assert.strictEqual(w3.cmp.results[0].ourPosition, 2, 'position from page order when rank_group is missing');
    assert.strictEqual(w3.cmp.results[0].positions.Check24, 1, 'domain taken from the URL when missing');
    assert.ok(w3.summary.message.includes('⚠️ 1 results pages had no organic results'));
    assert.ok(w3.summary.message.includes('SIXT not in the top 10 for <b>0</b>'), 'an empty page is not "not ranking"');
    assert.ok(w3.summary.message.includes('failed: Please verify your account before using the API.'), 'short error text');
    assert.ok(w3.summary.report.includes('features: ai_overview:1, organic:2'));
  }
  // Real second run (6 Dec): every organic result was a google.com/goto redirect with domain "google.com"
  {
    const goto = (rank, site, path) => ({ type: 'organic', rank_group: rank, domain: 'google.com', url: `https://google.com/goto?url=CAES${rank}xyz`,
      breadcrumb: `https://${site} › ${path}` });
    const page4 = { status_code: 20000, tasks: [{ status_code: 20000, cost: 0.002, result: [{ items: [
      goto(1, 'www.check24.de', 'mietwagen'), goto(2, 'www.sixt.de', 'mietwagen › deutschland › muenchen'),
      { type: 'organic', rank_group: 3, domain: 'www.europcar.de', url: 'https://www.europcar.de/de-de/stations/germany/munich' }] }] }] };
    const w4 = await runWeek([page4], []);
    const r = w4.cmp.results[0];
    assert.deepStrictEqual(r.positions, { Check24: 1, SIXT: 2, Europcar: 3 }, 'site from the breadcrumb when Google hides the URL');
    assert.strictEqual(r.ourUrl, '', 'the real URL is unknown, not google.com/goto');
    assert.strictEqual(r.matchesSuggestion, '', 'no yes/no without the real URL');
    assert.ok(w4.summary.message.includes('2 results came as Google redirect links'));
  }
  // Real full run (6 Dec): app-store mirrors are not SIXT
  {
    const p5 = { status_code: 20000, tasks: [{ status_code: 20000, cost: 0.002, result: [{ check_url: 'https://www.google.de/search?q=sixt+app', items: [
      org(1, 'sixt.de.aptoide.com'), org(2, 'sixt.en.download.it'), org(3, 'car-rental.sixt.com'), org(4, 'www.sixt.co.uk'), org(5, 'mietwagen.check24.de')] }] }] };
    const w5 = await runWeek([p5], []);
    assert.deepStrictEqual(w5.cmp.results[0].positions, { SIXT: 3, Check24: 5 });
    assert.ok(w5.summary.report.includes('as fetched: https://www.google.de/search?q=sixt+app'));
  }
  // Spot checks: only some keywords, without goto resolution
  {
    const { run } = createRunner();
    const code = require('./harness').expand('serp/settings.js').replace('onlyKeywords: [],', "onlyKeywords: ['mietwagen münchen'],").replace('resolveGotoUrls: true,', 'resolveGotoUrls: false,');
    await run(null, 'Settings', [{ json: {} }], { code });
    const picked = await run('serp/pick_keywords.js', 'Pick keywords', sheet.map(json => ({ json })));
    assert.deepStrictEqual(picked.map(p => p.json.keyword), ['Mietwagen München']);
    assert.strictEqual(picked[0].json.body[0].resolve_goto_urls, false);
  }
  // Spot check (6 Dec): one directory filling the top 10 is a misread page, not a ranking
  {
    const gelbe = { status_code: 20000, tasks: [{ status_code: 20000, cost: 0.002, result: [{ items: [org(1, 'www.sixt.es'),
      ...[2, 3, 4, 5, 6].map(i => org(i, 'www.gelbeseiten.de'))] }] }] };
    const fine = page(20000, [org(1, 'www.europcar.at'), org(5, 'www.sixt.de')]);
    const w6 = await runWeek([fine, gelbe], []);
    assert.strictEqual(w6.cmp.results[1].suspicious, 'gelbeseiten.de 5 times in the top 10');
    assert.ok(w6.summary.message.includes('1</b> keywords not counted'));
    assert.ok(w6.summary.message.includes('2 keywords (+1 not counted)') === false && w6.summary.message.includes('1 keywords (+1 not counted)'));
    assert.strictEqual(w6.summary.visibility.find(b => b.brand === 'SIXT').top10, 1, 'the misread page is not counted');
    assert.strictEqual(w6.rows[1].sixt_position, -1, 'saved as not counted');
    assert.strictEqual(w6.sheetRows[1]['SIXT position'], 'not counted (page misread)');
    assert.strictEqual(w6.sheetRows[1]['AI Overview'], '');
    assert.strictEqual(w6.picked[0].body[0].resolve_goto_urls, false, 'breadcrumbs by default');
    const brandPage = { status_code: 20000, tasks: [{ status_code: 20000, cost: 0.002, result: [{ items: [1, 2, 3, 4, 5].map(i => org(i, 'www.sixt.de')) }] }] };
    const w7 = await runWeek([brandPage], []);
    assert.strictEqual(w7.cmp.results[0].suspicious, '', 'SIXT 5 times for a SIXT search is normal');
  }
  // Second fetch disagrees: the move is not reported (7 Dec: SIXT #1 → gone → back for "mietwagen hamburg")
  {
    const back = page(20000, [aiOverview(['www.sixt.de']), org(1, 'www.sixt.de', 'https://www.sixt.de/mietwagen/deutschland/muenchen/'), org(2, 'www.europcar.de')]);
    const w8 = await runWeek(week2, history, { 'Mietwagen München': back });
    assert.deepStrictEqual(w8.cmp.changes, [], 'not confirmed: nothing reported for Munich');
    assert.deepStrictEqual(w8.cmp.unstable, [{ keyword: 'Mietwagen München', first: 5, second: 1 }]);
    assert.strictEqual(w8.rows[0].sixt_position, 1, 'the second fetch is kept');
    assert.ok(w8.summary.message.includes('1 move was not confirmed by a second fetch'));
    assert.strictEqual(w8.cmp.cost, 0.008, 'the second fetch is counted');
  }
  // City searches: SIXT missing from the organic list but in Google's comparison carousel and map pack
  {
    const city = page(20000, [
      { type: 'compare_sites', rank_group: 1, items: [{ type: 'compare_sites_element', domain: 'www.check24.de' }, { type: 'compare_sites_element', url: 'https://www.sixt.de/m', domain: '' }] },
      { type: 'local_pack', rank_group: 1, title: 'SIXT Autovermietung München Hauptbahnhof', domain: '' },
      { type: 'local_pack', rank_group: 2, title: 'Europcar München', domain: 'www.europcar.de' },
      { type: 'local_pack', rank_group: 3, title: 'Sixtus Apotheke', domain: '' },
      org(1, 'www.yelp.com'), org(2, 'www.gelbeseiten.de')]);
    const w9 = await runWeek([city], []);
    const r = w9.cmp.results[0];
    assert.deepStrictEqual([r.ourPosition, r.carousel, r.mapPack], [0, ['Check24', 'SIXT'], ['SIXT', 'Europcar']], '"Sixtus" is not SIXT');
    assert.strictEqual(w9.rows[0].sixt_in_carousel, true);
    assert.strictEqual(w9.sheetRows[0]['In map pack'], 'SIXT, Europcar');
    assert.strictEqual(w9.sheetRows[0]['Searched from'], 'München');
    assert.ok(w9.summary.message.includes("but shown in Google's carousel or map pack for <b>1</b> of them"));
  }
  console.log(w2.summary.message);
  console.log('\n' + w2.summary.report);
  console.log('\nSERP watch: all tests passed.');
})().catch(e => { console.error(e); process.exit(1); });
