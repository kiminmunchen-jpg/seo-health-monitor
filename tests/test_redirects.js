// Usage: node tests/test_redirects.js
const assert = require('assert');
const { createRunner, fakeWeb } = require('./harness');

(async () => {
  const { run } = createRunner();
  const page = (head = '') => `<html><head>${head}</head><body>ok</body></html>`;
  const web = fakeWeb({
    // 1. clean: one 301 to the expected page
    'https://old.test/a': { status: 301, headers: { Location: 'https://new.test/a' } },
    'https://new.test/a': { status: 200, body: page('<link rel="canonical" href="https://new.test/a">') },
    // 2. chain of two + a 302 inside
    'http://old.test/b': { status: 301, headers: { location: 'https://old.test/b' } },
    'https://old.test/b': { status: 302, headers: { location: '/b-new' } },
    'https://old.test/b-new': { status: 200, body: page() },
    // 3. wrong target
    'https://old.test/c': { status: 301, headers: { location: 'https://new.test/' } },
    'https://new.test/': { status: 200, body: page() },
    // 4. loop
    'https://old.test/d': { status: 301, headers: { location: 'https://old.test/d2' } },
    'https://old.test/d2': { status: 301, headers: { location: 'https://old.test/d' } },
    // 5. no redirect at all (old page still 200)
    'https://old.test/e': { status: 200, body: page() },
    // 6. target is noindex
    'https://old.test/f': { status: 301, headers: { location: 'https://new.test/f' } },
    'https://new.test/f': { status: 200, body: page('<meta name="robots" content="noindex">') },
    // 7. network error
    'https://down.test/g': { throws: 'getaddrinfo ENOTFOUND down.test' },
    // 8. old URL is 404 (https://old.test/h not listed)
  });

  const map = `old, new
https://old.test/a, https://new.test/a
http://old.test/b -> https://old.test/b-new
https://old.test/c\thttps://new.test/c
https://old.test/d; https://new.test/d
https://old.test/e  https://new.test/e
https://old.test/f,https://new.test/f
https://down.test/g, https://new.test/g
https://old.test/h, https://new.test/h
https://old.test/a, https://new.test/duplicate
only-one-url https://old.test/x
# a comment`;

  const parsed = await run('redirects/parse_map.js', 'Read redirect map', [{ json: { 'Redirect map': map } }]);
  assert.strictEqual(parsed[0].json.rows.length, 8);
  assert.strictEqual(parsed[0].json.inputProblems.length, 2, 'duplicate and one-URL line reported');

  const followed = await run('redirects/follow_redirects.js', 'Follow redirects', parsed, { helpers: web });
  const judged = (await run('redirects/judge.js', 'Judge redirects', followed))[0].json;
  const row = n => judged.rows.find(r => r.line === n);
  const has = (n, re) => assert.ok(row(n).problems.some(p => re.test(p)), `line ${n}: ${re} not in ${row(n).problems}`);

  assert.strictEqual(row(2).result, 'PASS');
  assert.strictEqual(row(2).path, '301 → 200');
  assert.strictEqual(row(3).result, 'WARN');
  has(3, /chain with 2 hops/); has(3, /Temporary redirect \(302\)/);
  assert.strictEqual(row(4).result, 'FAIL'); has(4, /Ends at https:\/\/new.test\/, expected/);
  assert.strictEqual(row(5).result, 'FAIL'); has(5, /Redirect loop/);
  assert.strictEqual(row(6).result, 'FAIL'); has(6, /doesn't redirect: it returns 200/);
  assert.strictEqual(row(7).result, 'FAIL'); has(7, /noindex/);
  assert.strictEqual(row(8).result, 'FAIL'); has(8, /could not be fetched \(getaddrinfo/);
  assert.strictEqual(row(9).result, 'FAIL'); has(9, /returns 404/);
  assert.deepStrictEqual([judged.pass, judged.warn, judged.fail], [1, 1, 6]);
  console.log(judged.report);

  // Sample input parses
  const sample = await run('redirects/sample_map.js', 'Example redirects', [{ json: {} }]);
  const sampleParsed = await run('redirects/parse_map.js', 'Read redirect map', sample);
  assert.strictEqual(sampleParsed[0].json.rows.length, 4);
  console.log('\nRedirect checker: all tests passed.');
})().catch(e => { console.error(e); process.exit(1); });
