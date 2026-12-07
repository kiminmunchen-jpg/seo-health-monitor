// Usage: node tests/test_dashboard.js   (writes the rendered page to /tmp/seo-dashboard.html for a visual check)
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { createRunner, expand } = require('./harness');

const template = fs.readFileSync(path.join(__dirname, '..', 'src', 'dashboard', 'template.html'), 'utf8');
const pageCode = expand('dashboard/build_page.js').replace('__TEMPLATE__', () => JSON.stringify(template)).replace('__REDIRECT_FORM_ID__', 'abc');

const NOW = new Date('2026-12-07T09:00:00Z');
const run1 = '2026-12-06T14:44:00.000Z', run2 = '2026-12-07T05:00:00.000Z';
const page = (run, url, status, issues, noindex = false) => ({ run_id: run, checked_at: run, url, status, noindex, canonical: url, issues: issues.join(' | '), issue_count: issues.length });
const tables = {
  'Load seo_checks': [
    { run_id: 'example', url: 'x' },
    page(run1, 'https://www.sixt.de/', 200, ['error: hreflang bg-BG → https://www.sixt.bg/ returns 301']),
    page(run1, 'https://www.sixt.de/test/', 200, []),
    page(run2, 'https://www.sixt.de/', 200, ['error: hreflang bg-BG → https://www.sixt.bg/ returns 301', 'info: Permanent redirect']),
    page(run2, 'https://www.sixt.co.uk/', 200, ['error: hreflang bg-BG → https://www.sixt.bg/ returns 301']),
    page(run2, 'https://www.sixt.de/test/', 404, ['critical: Page returns 404']),
  ],
  'Load market_watch': [
    { run_id: run2, domain: 'www.sixt.de', robots_status: 200, blocks_all: false, sitemap_status: 200, sitemap_entries: 34 },
    { run_id: run2, domain: 'www.sixt.fr', robots_status: 200, blocks_all: true, sitemap_status: 200, sitemap_entries: 30 },
  ],
  'Load competitor_ads': [
    { run_id: '2026-12-06T21:58:00Z', period_days: 7, brand: 'Avis Budget', country: 'DE', active_ads: 4988, new_ads: 12 },
    { run_id: '2026-12-06T21:58:00Z', period_days: 7, brand: 'SIXT', country: 'DE', active_ads: 3309, new_ads: 40 },
    { run_id: '2026-12-06T21:58:00Z', period_days: 7, brand: 'Hertz', country: 'FR', active_ads: 1444, new_ads: 5 },
  ],
  'Load serp_positions': [
    { run_id: '2026-12-06T22:48:00Z', keyword: 'mietwagen münchen', sixt_position: 10, best_competitor: '', competitor_position: 0, ai_overview: true, sixt_in_ai_overview: true },
    { run_id: '2026-12-06T22:48:00Z', keyword: 'mietwagen berlin hauptbahnhof', sixt_position: 6, best_competitor: 'Europcar', competitor_position: 1, ai_overview: true, sixt_in_ai_overview: false },
    { run_id: '2026-12-06T22:48:00Z', keyword: 'mietwagen berlin', sixt_position: 0, best_competitor: 'Check24', competitor_position: 4, ai_overview: true, sixt_in_ai_overview: true },
    { run_id: '2026-12-06T22:48:00Z', keyword: 'sixt kundenservice', sixt_position: -1, best_competitor: '', competitor_position: -1, ai_overview: false, sixt_in_ai_overview: false },
  ],
  'Load serp_share': [
    { run_id: '2026-12-06T22:48:00Z', brand: 'SIXT', kind: 'rental', share: 6.5, top3: 8, top10: 16, keywords: 36 },
    { run_id: '2026-12-06T22:48:00Z', brand: 'Europcar', kind: 'rental', share: 2.0, top3: 1, top10: 9, keywords: 36 },
    { run_id: '2026-12-06T22:48:00Z', brand: 'Check24', kind: 'aggregator', share: 1.6, top3: 3, top10: 5, keywords: 36 },
  ],
  'Load action_items': [{}],
  'Read keyword sheet': [
    { Keyword: 'mietwagen münchen', Cluster: 'mietwagen münchen', Intent: 'transactional', 'Content gap': 'FALSE', 'Page check': 'Good match', 'Clustered at (UTC)': '2026-12-06 21:42' },
    { Keyword: 'mietwagen berlin', Cluster: 'mietwagen berlin', Intent: 'transactional', 'Content gap': 'FALSE', 'Page check': 'Weak match – please review', 'Clustered at (UTC)': '2026-12-06 21:42' },
    { Keyword: 'sixt kundenservice', Cluster: 'sixt kundenservice', Intent: 'navigational', 'Content gap': 'TRUE', 'Page check': 'No fitting page', 'Clustered at (UTC)': '2026-12-06 21:42' },
    { Keyword: 'neues keyword', Cluster: '', Intent: '' },
  ],
  'DataForSEO credit': [{ status_code: 20000, tasks: [{ result: [{ money: { balance: 0.7364 } }] }] }],
};

(async () => {
  const RealDate = Date;
  global.Date = class extends RealDate { constructor(...a) { return a.length ? new RealDate(...a) : new RealDate(NOW); } static now() { return NOW.getTime(); } };

  const { run, outputs } = createRunner();
  for (const [name, rows] of Object.entries(tables)) outputs[name] = rows.map(json => ({ json }));
  const html = (await run(null, 'Build page', [{ json: {} }], { code: pageCode }))[0].json.html;
  const data = JSON.parse(html.match(/const D = (\{.*?\});\nconst RUN/s)[1]);

  // Health: latest run vs the one before
  assert.deepStrictEqual([data.health.pages, data.health.withProblems, data.health.critical, data.health.errors], [3, 3, 1, 2]);
  assert.deepStrictEqual(data.health.changeList, [{ url: 'https://www.sixt.de/test/', what: 'status 200 → 404', critical: true }]);
  assert.strictEqual(data.health.topIssue.pages, 2);
  // Markets
  assert.deepStrictEqual(data.markets.map(m => [m.domain, m.ok]), [['sixt.de', true], ['sixt.fr', false]]);
  // Rankings: the misread page (-1) is not counted
  assert.deepStrictEqual([data.rankings.keywords, data.rankings.notCounted, data.rankings.top10, data.rankings.aiCited], [3, 1, 2, 2]);
  assert.strictEqual(data.rankings.rows[1].rival, 'Europcar #1');
  // Headline and KPIs come from the numbers
  assert.strictEqual(data.headline.title, 'SIXT leads organic share of voice');
  assert.ok(data.headline.text.startsWith('SIXT holds 6.5% of estimated top-10 clicks, 3.3× Europcar (2%).'), data.headline.text);
  assert.ok(data.headline.text.includes('problems on 3 of 3 pages, with 1 critical change'));
  assert.deepStrictEqual(data.kpis.map(k => k.value), ['6.5%', '2 / 3', '2 / 3', '3 / 3']);
  // Keywords sheet
  assert.deepStrictEqual([data.keywords.total, data.keywords.groups, data.keywords.review, data.keywords.gaps.length, data.keywords.total - data.keywords.clustered], [4, 3, 1, 0, 1], 'the brand search is not a gap');
  // Status lights: health ran today, action list never
  assert.deepStrictEqual(data.status.map(s => [s.key, s.ok]), [['health', true], ['markets', true], ['keywords', true], ['ads', true], ['serp', true], ['actions', false]]);
  assert.strictEqual(data.status.find(s => s.key === 'actions').when, 'never');
  // Budgets
  assert.strictEqual(data.budgets.dataforseo.balance, 0.74);
  assert.strictEqual(data.redirectFormUrl, '/form/abc');
  // Data can't break out of the script tag
  outputs['Read keyword sheet'] = [{ json: { Keyword: '</script><b>x', Intent: 'transactional', 'Content gap': 'TRUE' } }];
  const html2 = (await run(null, 'Build page', [{ json: {} }], { code: pageCode }))[0].json.html;
  assert.ok(!html2.includes('</script><b>x') && html2.includes('\\u003c/script>'));
  fs.writeFileSync('/tmp/seo-dashboard.html', html);

  // ---------- Action list agent ----------
  const facts = (await run('actions/facts.js', 'Facts', [{ json: {} }]))[0].json;
  assert.ok(facts.prompt.includes('"competitor_ahead"'));
  assert.deepStrictEqual(facts.facts.rankings.competitor_ahead.map(r => r.keyword), ['mietwagen berlin hauptbahnhof', 'mietwagen berlin']);
  const agent = { output: '```json\n' + JSON.stringify({ actions: [
    { priority: 'low', title: 'Check city rankings from Berlin', owner: 'seo', area: 'rankings', evidence: 'mietwagen berlin: not in top 10, Check24 #4.', next_step: 'Run a Berlin-located check.', guess: false },
    { priority: 'high', title: 'Fix the bg-BG hreflang', owner: 'SEO + Dev', area: 'Site health', evidence: 'hreflang bg-BG → https://www.sixt.bg/ returns 301 on 2 pages.', next_step: 'Point it at the final URL.', guess: false },
    { priority: 'high', title: 'Win back 40% more clicks', owner: 'Content', area: 'Rankings', evidence: 'This would add 12,000 visits a month.', next_step: 'Rewrite pages.', guess: false },
    { priority: 'medium', title: 'Improve the Hauptbahnhof page', owner: 'Content', area: 'Rankings', evidence: 'Europcar #1, SIXT #6. The title is probably too generic.', next_step: 'See https://www.europcar.de/x', guess: false },
    { priority: 'medium', title: 'Improve the Hauptbahnhof page', owner: 'Content', area: 'Rankings', evidence: 'Europcar #1, SIXT #6. The title is probably too generic (63 characters).', next_step: 'Compare with the Europcar page.', guess: false },
  ] }) + '\n```', intermediateSteps: [{ action: { tool: 'fetch' }, observation: '<title>Mietwagen Berlin Hbf – 63 Zeichen</title>' }] };
  const checkedFull = (await run('actions/check_actions.js', 'Check actions', [{ json: agent }])).map(r => r.json);
  assert.deepStrictEqual(checkedFull[0].check.removed_by_rules.map(r => r.why), ['numbers not in the data: 12000', "URL outside the brand's domains: https://www.europcar.de/x"]);
  const checked = (await run('actions/rows_to_save.js', 'Rows to save', checkedFull.map(json => ({ json })))).map(r => r.json);
  assert.deepStrictEqual(checked.map(a => a.title), ['Fix the bg-BG hreflang', 'Improve the Hauptbahnhof page', 'Check city rankings from Berlin'],
    'invented numbers and outside URLs removed, high first');
  assert.strictEqual(checked[1].is_guess, true, '"probably" makes it a guess');
  assert.strictEqual(checked[2].owner, 'SEO');
  assert.strictEqual(checked[2].area, 'Rankings');
  assert.deepStrictEqual(Object.keys(checked[0]), ['run_id', 'rank', 'priority', 'title', 'owner', 'area', 'evidence', 'next_step', 'is_guess']);
  // Real list from 7 Dec: right numbers, but outdated or unchecked advice
  const real = { output: JSON.stringify({ actions: [
    { priority: 'high', title: 'Fix bg-BG hreflang tags', owner: 'Dev', area: 'Site health', evidence: 'hreflang bg-BG → sixt.bg returns 301 on 2 pages.', next_step: 'Use the final URL.', guess: false },
    { priority: 'high', title: 'Improve rankings for Berlin keywords', owner: 'SEO + Content', area: 'Rankings', evidence: 'mietwagen berlin: not in top 10, Check24 #4.', next_step: 'Audit the Berlin page for keyword density and internal links.', guess: false },
    { priority: 'high', title: 'Create a dedicated landing page for customer service', owner: 'Content', area: 'Keywords', evidence: 'sixt kundenservice is listed as a content gap.', next_step: 'Create a new page.', guess: false },
    { priority: 'medium', title: 'Improve visibility for Mallorca', owner: 'SEO', area: 'Rankings', evidence: 'mietwagen berlin: not in top 10.', next_step: 'Review the backlink profile.', guess: false },
    { priority: 'high', title: 'Win AI Overview citations', owner: 'Content', area: 'Rankings', evidence: 'Cited in 2 of 3 AI Overviews.', next_step: 'Add structured data to the pages.', guess: false },
    { priority: 'high', title: 'Check city rankings from Berlin', owner: 'SEO', area: 'Rankings', evidence: 'mietwagen berlin: not in top 10.', next_step: 'Search from Berlin.', guess: false },
  ] }), intermediateSteps: [] };
  const q = (await run('actions/check_actions.js', 'Check actions', [{ json: real }])).map(r => r.json);
  assert.strictEqual(q[0].check.removed_by_rules.length, 3);
  assert.deepStrictEqual(q.map(a => [a.title, a.priority]), [
    ['Fix bg-BG hreflang tags', 'high'], ['Win AI Overview citations', 'high'], ['Check city rankings from Berlin', 'medium'],
  ], 'keyword density, unchecked new page and backlinks removed; only 2 high');
  assert.strictEqual(q[1].is_guess, true, 'structured data for AI Overviews is a guess');
  const withFetch = (await run('actions/check_actions.js', 'Check actions', [{ json: { ...real, intermediateSteps: [{ observation: '<title>Kontakt</title>' }] } }])).map(r => r.json);
  assert.ok(withFetch.some(a => a.title.startsWith('Create a dedicated')), 'after looking at a page, a new-page action is allowed');
  assert.ok(!facts.facts.keywords.content_gaps.includes('sixt kundenservice'), 'brand searches are never content gaps');
  // The reviewer sees the pages the agent fetched
  const rin = (await run('actions/review_input.js', 'Review input', [{ json: { output: '{"actions":[]}', intermediateSteps: [
    { action: { tool: 'Fetch page (read-only)', toolInput: { url: 'https://www.sixt.de/mietwagenleitfaden/' } }, observation: 'Mietwagen ab 18 <a href="/mietservice/mietwagen-ab-18-jahren/">' }] } }]))[0].json;
  assert.ok(rin.reviewPrompt.includes('PAGE 1: https://www.sixt.de/mietwagenleitfaden/\nMietwagen ab 18 <a href="/mietservice/mietwagen-ab-18-jahren/">'));
  assert.ok(rin.reviewPrompt.startsWith('FACTS:') && rin.reviewPrompt.endsWith('ACTIONS:\n{"actions":[]}'));
  // Second opinion: the reviewer can only keep, downgrade or drop
  outputs['SEO agent'] = [{ json: real }];
  const reviewed = (await run('actions/apply_review.js', 'Apply review', [{ json: { output: JSON.stringify({ reviews: [
    { action: 1, verdict: 'keep', reason: 'Concrete' }, { action: 2, verdict: 'drop', reason: 'Generic' },
    { action: 5, verdict: 'downgrade', reason: 'Speculative' }, { action: 6, verdict: 'add', reason: 'ignored' } ] }) } }]))[0].json;
  const after = JSON.parse(reviewed.output).actions;
  assert.deepStrictEqual(after.map(a => [a.title.slice(0, 12), a.priority]), [['Fix bg-BG hr', 'high'], ['Create a ded', 'high'], ['Improve visi', 'medium'],
    ['Win AI Overv', 'medium'], ['Check city r', 'high']], 'dropped one, lowered one, unknown verdicts keep');
  assert.deepStrictEqual(reviewed.review.dropped, [{ title: 'Improve rankings for Berlin keywords', reason: 'Generic' }]);
  assert.deepStrictEqual(reviewed.intermediateSteps, [], 'the agent\'s page fetches are passed on to the check');
  const noReview = (await run('actions/apply_review.js', 'Apply review', [{ json: { error: 'quota' } }]))[0].json;
  assert.strictEqual(noReview.output, real.output, 'no review: list unchanged');
  assert.strictEqual(noReview.review.applied, false);
  const nothing = await run('actions/check_actions.js', 'Check actions', [{ json: { output: 'sorry' } }]);
  assert.deepStrictEqual(await run('actions/rows_to_save.js', 'Rows to save', nothing), [], 'nothing valid: nothing saved, last list stays');

  // The saved actions show up on the dashboard
  outputs['Read keyword sheet'] = tables['Read keyword sheet'].map(json => ({ json }));
  outputs['Load action_items'] = checked.map(json => ({ json }));
  const html3 = (await run(null, 'Build page', [{ json: {} }], { code: pageCode }))[0].json.html;
  const d3 = JSON.parse(html3.match(/const D = (\{.*?\});\nconst RUN/s)[1]);
  assert.strictEqual(d3.actions.items[0].title, 'Fix the bg-BG hreflang');
  assert.strictEqual(d3.status.find(s => s.key === 'actions').ok, true);
  fs.writeFileSync('/tmp/seo-dashboard.html', html3);

  global.Date = RealDate;
  console.log('Dashboard and action list: all tests passed.');
})().catch(e => { console.error(e); process.exit(1); });
