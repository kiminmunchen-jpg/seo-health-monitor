// Usage: node tests/test_keywords.js
const assert = require('assert');
const { createRunner, fakeWeb } = require('./harness');

(async () => {
  const { run } = createRunner();
  const urlset = urls => `<urlset>${urls.map(u => `<url><loc>${u}</loc></url>`).join('')}</urlset>`;
  const web = fakeWeb({
    'https://www.sixt.de/robots.txt': { status: 200, body: 'User-agent: *\nSitemap: https://www.sixt.de/sitemap_index.xml' },
    'https://www.sixt.de/sitemap_index.xml': { status: 200, body: '<sitemapindex><sitemap><loc>https://www.sixt.de/s1.xml</loc></sitemap><sitemap><loc>https://www.sixt.de/s2.xml.gz</loc></sitemap></sitemapindex>' },
    'https://www.sixt.de/s1.xml': { status: 200, body: urlset([
      'https://www.sixt.de/cabrio-mieten/deutschland/muenchen/',
      'https://www.sixt.de/ride/flughafentransfer/muenchen/',
      'https://www.sixt.de/ride/hamburg/',
      'https://www.sixt.de/help-center/articles/wie-miete-ich-einen-transporter-oder-kleinbus-bei-sixt/',
      'https://www.sixt.de/mietwagen/deutschland/muenchen/',
      'https://www.sixt.de/mietwagen/deutschland/muenchen/flughafen-muenchen/',
      'https://www.sixt.de/mietwagen/deutschland/berlin/',
      'https://www.sixt.de/transporter-mieten/',
      'https://www.sixt.de/mietwagenleitfaden/acriss-code/',
      'https://www.sixt.de/app/',
    ]) },
  });

  const sample = await run('keywords/sample_input.js', 'Example keywords', [{ json: {} }]);
  // Use a small custom list, in the formats people paste (CSV with volume, duplicates, header)
  const input = [{ json: { ...sample[0].json, Keywords: 'keyword,volume\nMietwagen München,9900\nmietwagen  münchen,9900\nmietwagen münchen flughafen,4400\nmietwagen berlin,8100\nmietwagen hamburg,6600\ntransporter mieten,6600\nwas bedeutet acriss code,90\nmietwagen nizza flughafen,320\nsixt app,1300' } }];
  const chunks = await run('keywords/prepare.js', 'Prepare keywords', input, { helpers: web });
  const first = chunks[0].json;
  assert.deepStrictEqual(first.keywords, ['mietwagen münchen', 'mietwagen münchen flughafen', 'mietwagen berlin', 'mietwagen hamburg', 'transporter mieten',
    'was bedeutet acriss code', 'mietwagen nizza flughafen', 'sixt app'], 'cleaned, deduped, volume column ignored');
  assert.strictEqual(first.pages.length, 10, 'pages found via robots.txt → sitemap index → child (gz skipped)');
  assert.match(first.pagesSource, /via robots.txt/);

  // Fake AI answer: one invented keyword, one keyword missing, one duplicate, a bad intent, wrapped in a code fence
  const aiAnswer = { output: '```json\n' + JSON.stringify({ clusters: [
    { name: 'Car rental Munich', intent: 'transactional', keywords: ['mietwagen münchen'] },
    { name: 'car rental munich airport', intent: 'transactional', keywords: ['mietwagen münchen flughafen', 'mietwagen münchen'] },
    { name: 'car rental berlin', intent: 'transactional', keywords: ['mietwagen berlin', 'mietwagen berlin günstig'] },
    { name: 'car rental hamburg', intent: 'transactional', keywords: ['mietwagen hamburg'] },
    { name: 'van rental', intent: 'transactional', keywords: ['transporter mieten'] },
    { name: 'acriss codes explained', intent: 'Informational', keywords: ['was bedeutet acriss code'] },
    { name: 'car rental nice airport', intent: 'buy-now', keywords: ['mietwagen nizza flughafen'] },
  ] }) + '\n```' };
  const merged = (await run('keywords/merge_clusters.js', 'Check and merge clusters', [{ json: aiAnswer }]))[0].json;
  const byName = Object.fromEntries(merged.clusters.map(c => [c.name, c]));
  assert.ok(merged.problems.some(p => p.includes('mietwagen berlin günstig')), 'invented keyword dropped');
  assert.deepStrictEqual(byName['unclustered'].keywords, ['sixt app'], 'missing keyword kept as unclustered');
  assert.deepStrictEqual(byName['car rental munich airport'].keywords, ['mietwagen münchen flughafen'], 'duplicate removed');
  assert.strictEqual(byName['acriss codes explained'].intent, 'informational');
  assert.strictEqual(byName['car rental nice airport'].intent, 'unknown');

  const matched = (await run('keywords/match_pages.js', 'Match pages', [{ json: merged }]))[0].json;
  const m = Object.fromEntries(matched.clusters.map(c => [c.name, c]));
  assert.strictEqual(m['car rental munich'].suggestedPage, 'https://www.sixt.de/mietwagen/deutschland/muenchen/');
  assert.strictEqual(m['car rental munich airport'].suggestedPage, 'https://www.sixt.de/mietwagen/deutschland/muenchen/flughafen-muenchen/');
  assert.strictEqual(m['van rental'].suggestedPage, 'https://www.sixt.de/transporter-mieten/');
  assert.strictEqual(m['acriss codes explained'].suggestedPage, 'https://www.sixt.de/mietwagenleitfaden/acriss-code/');
  assert.strictEqual(m['car rental nice airport'].gap, true, 'no Nice page → content gap');
  assert.strictEqual(m['car rental hamburg'].suggestedPage, null, 'the Hamburg ride page is not a car-rental page');

  const rows = await run('keywords/rows.js', 'Rows for the table', [{ json: matched }]);
  assert.strictEqual(rows.length, 8, 'one row per keyword');
  assert.deepStrictEqual(Object.keys(rows[0].json).sort(), ['cluster', 'content_gap', 'intent', 'keyword', 'market', 'match_score', 'run_id', 'suggested_page']);
  const report = (await run('keywords/report.js', 'Write report', [{ json: matched }]))[0].json;
  assert.strictEqual(report.contentGaps, 2);
  console.log(report.report);

  // A failed AI chunk doesn't lose keywords
  const failed = (await run('keywords/merge_clusters.js', 'Check and merge clusters', [{ json: { error: { message: 'quota exceeded' } } }]))[0].json;
  assert.strictEqual(failed.clusters[0].name, 'unclustered');
  assert.strictEqual(failed.clusters[0].keywords.length, 8);

  // The sample input itself parses
  const sampleChunks = await run('keywords/prepare.js', 'Prepare keywords', sample, { helpers: web });
  assert.strictEqual(sampleChunks[0].json.totalKeywords, 40);

  // ---------- From the Google Sheet ----------
  const sheet = [
    { row_number: 2, Keyword: 'Mietwagen München', Market: 'Germany (German)', Cluster: '' },
    { row_number: 3, Keyword: 'mietwagen berlin', Market: '', Cluster: 'car rental berlin' },       // done already
    { row_number: 4, Keyword: 'mietwagen hamburg', Market: 'Germany (German)' },
    { row_number: 5, Keyword: 'car hire london', Market: 'United Kingdom (English)' },              // next run
    { row_number: 6, Keyword: '', Market: 'Germany (German)' },                                     // empty row
    { row_number: 7, Keyword: 'sixt app', Market: 'Germany (German)' },
  ];
  const picked = (await run('keywords/pick_from_sheet.js', 'Pick new keywords', sheet.map(json => ({ json }))))[0].json;
  assert.deepStrictEqual(picked.sheetRows.map(r => r.original), ['Mietwagen München', 'mietwagen hamburg', 'sixt app']);
  assert.strictEqual(picked['Site or pages'], 'https://www.sixt.de/');
  assert.deepStrictEqual(picked.otherMarkets, ['United Kingdom (English)']);
  const nothing = await run('keywords/pick_from_sheet.js', 'Pick new keywords', [{ json: { Keyword: 'x', Cluster: 'done' } }]);
  assert.deepStrictEqual(nothing, [], 'nothing new: the workflow stops');

  await run('keywords/pick_from_sheet.js', 'Pick new keywords', sheet.map(json => ({ json })));
  const sheetChunks = await run('keywords/prepare.js', 'Prepare keywords', [{ json: picked }], { helpers: web });
  assert.deepStrictEqual(sheetChunks[0].json.keywords, ['mietwagen münchen', 'mietwagen hamburg', 'sixt app']);
  const sheetAnswer = { output: JSON.stringify({ clusters: [
    { name: 'car rental munich', intent: 'transactional', reason: 'Wants to book a car in Munich now', keywords: ['mietwagen münchen'] },
    { name: 'car rental hamburg', intent: 'transactional', keywords: ['mietwagen hamburg'] },
  ] }) };
  const sheetMerged = await run('keywords/merge_clusters.js', 'Check and merge clusters', [{ json: sheetAnswer }]);
  const sheetMatched = await run('keywords/match_pages.js', 'Match pages', sheetMerged);
  const updates = (await run('keywords/rows_for_sheet.js', 'Rows for the sheet', sheetMatched)).map(r => r.json);
  assert.deepStrictEqual(updates.map(u => u.Keyword), ['Mietwagen München', 'mietwagen hamburg'], 'original spelling kept; unclustered "sixt app" left for next run');
  assert.strictEqual(updates[0]['Suggested page'], 'https://www.sixt.de/mietwagen/deutschland/muenchen/');
  assert.strictEqual(updates[1]['Content gap'], 'TRUE');
  assert.deepStrictEqual(Object.keys(updates[0]), ['Keyword', 'Cluster', 'Intent', 'Intent reason', 'Suggested page', 'Match score', 'Content gap', 'Page check', 'Clustered at (UTC)']);
  assert.strictEqual(updates[0]['Intent reason'], 'Wants to book a car in Munich now');
  assert.match(updates[1]['Page check'], /possible content gap/);

  // ---------- Real problems from the first sheet run (6 Dec) ----------
  {
  const { run } = createRunner();
  const S = 'https://www.sixt.de';
  const pages = ['/mietwagen/deutschland/muenchen/', '/mietwagen/deutschland/muenchen/muenchen-flughafen/', '/mietwagen/deutschland/berlin/',
    '/mietwagen/deutschland/berlin/berlin-hauptbahnhof/', '/cabrio-mieten/', '/cabrio-mieten/deutschland/berlin/', '/elektroauto-mieten/',
    '/lkw/', '/lkw-mieten', '/lkw/muenchen', '/lkw/transporter-mieten-wochenende', '/mietwagenservices/lkw/transporter-stundenweise-mieten/',
    '/flotte/lkw/citroen-mieten/', '/einwegmiete/', '/help-center/articles/wie-funktioniert-eine-einwegmiete-bei-sixt-in-deutschland/',
    '/help-center/articles/mietwagen-ohne-kreditkarte/', '/mietwagen/spanien/mallorca/', '/mietwagen/spanien/mallorca/privatflughafen-mallorca/',
    '/mietwagen/spanien/palma-de-mallorca/flughafen-palma-de-mallorca/', '/mietwagen/oesterreich/', '/mietwagen/schweiz/',
    '/mietwagenleitfaden/mietwagen-maut/europa/oesterreich/', '/mietwagenleitfaden/mietwagen-maut/europa/schweiz/',
    '/sportwagen-mieten/', '/luxusautos/', '/app/', '/ride/muenchen/', '/share/',
    // From the second real run
    '/mietwagen/estland/tallinn/', '/mietwagen/estland/tallinn/tallinn-delivery-service/', '/langzeitmiete/muenchen/',
    '/lkw/deutschland/muenchen/', '/mietwagen-ab-18-jahren/', '/help-center/articles/vollkasko/',
    '/help-center/app/articles/ohne-selbstbeteiligung/', '/help-center/articles/was-ist-der-unterschied-zwischen-einer-debit-und-kreditkartenkaution/',
    '/help-center/articles/mietwagen-ohne-kreditkarte/', '/mietwagenservices/einwegmiete/'].map(p => S + p);
  const clusters = [
    ['e-auto berlin', 'local', ['e auto mieten berlin']],
    ['van rental', 'transactional', ['transporter mieten', 'umzugswagen mieten']],
    ['van munich', 'transactional', ['transporter mieten münchen']],
    ['truck 7.5t', 'transactional', ['lkw mieten 7 5 t']],
    ['one way', 'transactional', ['einwegmiete auto']],
    ['payment', 'commercial', ['mietwagen ohne kreditkarte', 'mietwagen mit debitkarte']],
    ['mallorca airport', 'transactional', ['mietwagen mallorca flughafen']],
    ['tolls', 'informational', ['mietwagen maut österreich', 'vignette mietwagen schweiz']],
    ['app', 'navigational', ['sixt app']],
    ['luxury', 'transactional', ['luxusauto mieten']],
    ['sports cars', 'transactional', ['sportwagen mieten', 'porsche mieten']],
    ['munich branch', 'local', ['sixt öffnungszeiten münchen']],
    ['munich', 'transactional', ['mietwagen münchen', 'auto mieten münchen']],
    ['customer service', 'navigational', ['sixt kundenservice']],
    ['age', 'commercial', ['mietwagen ab 18', 'mietwagen fahrer unter 25']],
    ['insurance explained', 'informational', ['mietwagen versicherung erklärt']],
    ['full cover', 'commercial', ['vollkasko ohne selbstbeteiligung mietwagen']],
    ['vans mixed', 'transactional', ['umzugswagen mieten', 'transporter mieten münchen']],
  ].map(([name, intent, keywords]) => ({ name, intent, keywords }));
  await run(null, 'Prepare keywords', [{ json: { pages } }], { code: 'return $input.all();' });
  const out = (await run('keywords/match_pages.js', 'Match pages', [{ json: { clusters, problems: [] } }]))[0].json;
  const r = Object.fromEntries(out.clusters.map(c => [c.name, c]));
  const page = n => (r[n].suggestedPage || '').replace(S, '');
  assert.strictEqual(page('e-auto berlin'), '/elektroauto-mieten/', 'EV keyword never gets the cabrio page');
  assert.strictEqual(r['e-auto berlin'].pageCheck, 'Weak match – please review', 'no Berlin EV page: flagged, not hidden');
  assert.strictEqual(page('van rental'), '/lkw-mieten', 'transporter = umzugswagen = lkw: no false content gap');
  assert.strictEqual(page('van munich'), '/lkw/muenchen');
  assert.strictEqual(page('truck 7.5t'), '/lkw-mieten', 'the truck overview, not one model page');
  assert.strictEqual(page('one way'), '/einwegmiete/');
  assert.match(r['payment'].pageCheck, /Only a help or guide article/);
  assert.strictEqual(page('mallorca airport'), '/mietwagen/spanien/palma-de-mallorca/flughafen-palma-de-mallorca/', 'never the private airport');
  assert.strictEqual(page('tolls – österreich'), '/mietwagenleitfaden/mietwagen-maut/europa/oesterreich/');
  assert.strictEqual(page('tolls – schweiz'), '/mietwagenleitfaden/mietwagen-maut/europa/schweiz/', 'Switzerland gets the Swiss page');
  assert.ok(out.problems.some(p => p.includes('split')), 'the split is reported');
  assert.strictEqual(page('app'), '/app/', 'brand word ignored');
  assert.strictEqual(page('luxury'), '/luxusautos/');
  assert.strictEqual(page('sports cars'), '/sportwagen-mieten/');
  assert.strictEqual(page('munich branch'), '/mietwagen/deutschland/muenchen/', 'not the ride or truck page');
  assert.strictEqual(page('munich'), '/mietwagen/deutschland/muenchen/');
  assert.strictEqual(page('customer service'), '', 'never the Tallinn delivery-service page');
  assert.strictEqual(r['customer service'].gap, false, 'a brand search is never a content gap');
  assert.match(r['customer service'].pageCheck, /^Brand search/);
  assert.ok(!page('munich branch').includes('langzeitmiete'), 'opening hours are not long-term rental');
  assert.strictEqual(page('age'), '/mietwagen-ab-18-jahren/');
  assert.strictEqual(page('vans mixed'), '/lkw-mieten', 'general van keyword split from the Munich one: no Munich page for it');
  assert.strictEqual(page('vans mixed – münchen'), '/lkw/muenchen');
  assert.strictEqual(page('insurance explained'), '/help-center/articles/vollkasko/');
  assert.strictEqual(page('full cover'), '/help-center/app/articles/ohne-selbstbeteiligung/');
  assert.strictEqual(page('payment'), '/help-center/articles/mietwagen-ohne-kreditkarte/');
  assert.ok(out.clusters.filter(c => c.name !== 'customer service').every(c => !c.gap), 'none of the others is a content gap');
  }

  console.log('\nKeyword clustering: all tests passed.');
})().catch(e => { console.error(e); process.exit(1); });
