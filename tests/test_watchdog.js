// Usage: node tests/test_watchdog.js
const assert = require('assert');
const { createRunner, fakeWeb, expand } = require('./harness');

const settingsCode = expand('watchdog/settings.js').replace('__DOMAINS__', JSON.stringify(['a.test', 'b.test', 'c.test', 'd.test']));
const urlset = n => `<urlset>${'<url><loc>https://x/</loc></url>'.repeat(n)}</urlset>`;

(async () => {
  // ---------- Run 1: baseline ----------
  const day1 = {
    'https://a.test/robots.txt': { status: 200, body: 'User-agent: *\nDisallow: /checkout/\nSitemap: https://a.test/sitemap.xml\n' },
    'https://a.test/sitemap.xml': { status: 200, body: '<sitemapindex><sitemap><loc>x</loc></sitemap><sitemap><loc>y</loc></sitemap></sitemapindex>' },
    'https://b.test/robots.txt': { status: 200, body: 'User-agent: *\nAllow: /\nSitemap: https://b.test/s.xml' },
    'https://b.test/s.xml': { status: 200, body: urlset(100) },
    'https://c.test/robots.txt': { status: 503, body: 'down' },
    // d.test: no robots.txt (404)
  };
  const r1 = createRunner();
  await r1.run(null, 'Settings', [{ json: {} }], { code: settingsCode });
  r1.outputs['Load history'] = [{ json: {} }];
  const markets1 = await r1.run('watchdog/check_markets.js', 'Check markets', [{ json: {} }], { helpers: fakeWeb(day1) });
  const m = d => markets1.find(x => x.json.domain === d).json;
  assert.strictEqual(m('a.test').sitemapEntries, 2);
  assert.strictEqual(m('a.test').sitemapIsIndex, true);
  assert.strictEqual(m('b.test').sitemapEntries, 100);
  assert.strictEqual(m('a.test').blocksAll, false);
  const cmp1 = await r1.run('watchdog/compare.js', 'Compare with last run', markets1);
  const rows1 = await r1.run('watchdog/prepare_rows.js', 'Prepare rows', cmp1);
  const sum1 = (await r1.run('watchdog/summary.js', 'Summary', rows1))[0].json;
  assert.ok(sum1.report.includes('First check'));
  assert.strictEqual(sum1.critical, 1, 'c.test 503 is critical even on the first run');
assert.ok(sum1.alertText.includes('c.test: robots.txt returns 503'), 'ongoing critical problem in the alert');
  assert.ok(sum1.report.includes('d.test: robots.txt 404'));
  console.log(sum1.report);

  // ---------- Run 2: a.test blocks Googlebot, b.test sitemap shrinks, c.test recovers ----------
  const day2 = {
    ...day1,
    'https://a.test/robots.txt': { status: 200, body: 'User-agent: *\nDisallow: /checkout/\n\nUser-agent: Googlebot\nDisallow: /\nSitemap: https://a.test/sitemap.xml\n' },
    'https://b.test/s.xml': { status: 200, body: urlset(30) },
    'https://c.test/robots.txt': { status: 200, body: 'User-agent: *\nDisallow:\n' },
  };
  const r2 = createRunner();
  await r2.run(null, 'Settings', [{ json: {} }], { code: settingsCode });
  r2.outputs['Load history'] = [{ json: { run_id: 'example', domain: 'a.test' } }, ...rows1.map(r => ({ json: { ...r.json, run_id: '2026-01-01T00:00:00Z' } }))];
  const markets2 = await r2.run('watchdog/check_markets.js', 'Check markets', [{ json: {} }], { helpers: fakeWeb(day2) });
  const cmp2 = (await r2.run('watchdog/compare.js', 'Compare with last run', markets2)).map(x => x.json);
  const c = d => cmp2.find(x => x.domain === d);
  assert.ok(c('a.test').blocksAll, 'Googlebot group with Disallow: / blocks the site');
  assert.ok(c('a.test').changes.some(x => x.severity === 'critical' && /now blocks Googlebot/.test(x.message)));
  assert.ok(c('a.test').changes.some(x => /\+ Disallow: \//.test(x.message)), 'diff shows the added rule');
  assert.ok(c('b.test').changes.some(x => x.severity === 'critical' && /fell from 100 to 30/.test(x.message)));
  assert.ok(c('c.test').changes.some(x => x.severity === 'info' && /503 → 200 \(recovered\)/.test(x.message)));
  assert.strictEqual(c('d.test').changes.length, 0);
  const rows2 = await r2.run('watchdog/prepare_rows.js', 'Prepare rows', cmp2.map(json => ({ json })));
  const sum2 = (await r2.run('watchdog/summary.js', 'Summary', rows2))[0].json;
  assert.strictEqual(sum2.notify, true);
assert.strictEqual(sum2.critical, 2, 'a.test and b.test, each counted once');
assert.strictEqual((sum2.alertText.match(/a\.test.*blocks Googlebot/g) || []).length, 1, 'no duplicate line for a.test');
  assert.ok(sum2.alertText.length < 4096);
  console.log('\n' + sum2.report + '\n\n--- TELEGRAM ---\n' + sum2.alertText);

  // Allow: / next to Disallow: / is not a full block
  const r3 = createRunner();
  await r3.run(null, 'Settings', [{ json: {} }], { code: settingsCode.replace(/\[.*?\]/, '["e.test"]') });
  const m3 = await r3.run('watchdog/check_markets.js', 'Check markets', [{ json: {} }], { helpers: fakeWeb({
    'https://e.test/robots.txt': { status: 200, body: 'User-agent: *\nDisallow: /\nAllow: /\n' } }) });
  assert.strictEqual(m3[0].json.blocksAll, false);

  console.log('\nMarket watchdog: all tests passed.');
})().catch(e => { console.error(e); process.exit(1); });
