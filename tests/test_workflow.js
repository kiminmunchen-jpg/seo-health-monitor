// Runs the workflow's Code-node scripts outside n8n, chained like the workflow, with fake responses.
// The n8n Code sandbox has no URL class, so URL is passed in as undefined: a script that uses it fails here too.
// Usage: node tests/test_workflow.js
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const SRC = path.join(__dirname, '..', 'src');
const outputs = {}; // node name -> items, like $('Node name') in n8n

function source(file, settings) {
  let code = fs.readFileSync(path.join(SRC, file), 'utf8');
  if (file === 'settings.js') {
    code = code
      .replace("'__SITEMAP_URL__'", JSON.stringify(settings.sitemapUrl))
      .replace("'__ROBOTS_URL__'", JSON.stringify(settings.robotsUrl))
      .replace('__KEY_PAGES__', JSON.stringify(settings.keyPages));
  }
  return code;
}

function run(file, nodeName, inputItems, settings) {
  const $input = { all: () => inputItems, first: () => inputItems[0] };
  const $ = name => {
    if (!outputs[name]) throw new Error(`Node "${name}" hasn't been executed`);
    return { all: () => outputs[name], first: () => outputs[name][0] };
  };
  const result = new Function('$input', '$', 'URL', source(file, settings))($input, $, undefined);
  outputs[nodeName] = result;
  return result;
}

const http = (statusCode, body, headers = {}) => ({ json: { statusCode, headers, body } });
const page = (head, h1 = '<h1>Car rental</h1>') => `<html><head><title>Test page</title>${head}</head><body>${h1}</body></html>`;
const urlset = locs => `<urlset>${locs.map(l => `<url><loc>${l}</loc></url>`).join('')}</urlset>`;
const alt = (lang, href) => `<link rel="alternate" hreflang="${lang}" href="${href}">`;
const canon = href => `<link rel="canonical" href="${href}">`;

const DE = 'https://example.de/';
const UK = 'https://example.co.uk/';
const FR = 'https://example.fr/';
const IT = 'https://example.it/';
const ES = 'https://example.es/';

// Five child sitemaps, each its own "template"
const children = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map(x => `https://example.de/sitemap-${x}.xml`);
const index = `<sitemapindex>${children.map(c => `<sitemap><loc>${c}</loc></sitemap>`).join('')}` +
  `<sitemap><loc>https://example.de/old.xml.gz</loc></sitemap></sitemapindex>`;

function fullRun({ history, responses = {}, settings }) {
  for (const k of Object.keys(outputs)) delete outputs[k];
  run('settings.js', 'Settings', [{ json: {} }], settings);
  outputs['Settings'][0].json.sampleSize = settings.sampleSize ?? 10;
  if (settings.notifyOn) outputs['Settings'][0].json.notifyOn = settings.notifyOn;
  outputs['Load history'] = history.length ? history.map(json => ({ json })) : [{ json: {} }];

  run('read_robots.js', 'Read robots.txt', [http(200, `User-agent: *\nSitemap: https://example.de/sitemap.xml\n`)]);
  const read = run('read_sitemap.js', 'Read sitemap', [http(200, index)]);
  const childItems = run('split_child_sitemaps.js', 'Split child sitemaps', read);
  const pages = run('pages_to_check.js', 'Pages to check', childItems.map(c =>
    http(200, urlset([1, 2, 3, 4].map(n => `${c.json.url.replace('.xml', '')}/page-${n}/`)))));
  const urls = pages.map(p => p.json.url);

  const fetchPage = u => responses[u] || http(200, page(canon(u)));
  run('check_pages.js', 'Check page', urls.map(fetchPage));
  const targets = run('hreflang_targets.js', 'Hreflang targets', outputs['Check page']);
  if (!targets[0].json.skip) {
    run('check_hreflang.js', 'Check hreflang', targets.map(t => fetchPage(t.json.url)));
  }
  const changes = run('find_changes.js', 'Find changes', targets);
  const rows = run('prepare_rows.js', 'Prepare rows', changes);
  outputs['Save results'] = rows;
  const summary = run('summary.js', 'Summary', rows)[0].json;
  return { urls, read: read[0].json, rows: rows.map(r => r.json), summary, changes: changes.map(c => c.json) };
}

const settings = { sitemapUrl: '', robotsUrl: 'https://example.de/robots.txt', keyPages: [DE], sampleSize: 10 };

// Key page DE lists four alternates: UK is fine, FR has no return tag, IT is a 404, ES canonicalises away.
// It also uses the common mistake "en-UK".
const keyResponses = {
  [DE]: http(200, page(canon(DE) + alt('de-DE', DE) + alt('en-GB', UK) + alt('fr-FR', FR) + alt('it-IT', IT) +
    alt('es-ES', ES) + alt('en-UK', UK) + alt('bg-BG', 'https://example.bg/'))),
  [UK]: http(200, page(canon(UK) + alt('de-DE', DE) + alt('en-GB', UK))),
  [FR]: http(200, page(canon(FR) + alt('fr-FR', FR))),
  [IT]: http(404, 'Not found'),
  'https://example.bg/': http(301, '', { Location: 'https://example.com/?market=169' }),
  [ES]: http(200, page(canon('https://example.com/es/') + alt('de-DE', DE) + alt('es-ES', ES))),
};

// ---------- Run 1 ----------
const run1 = fullRun({ history: [], responses: keyResponses, settings });
assert.strictEqual(run1.read.childSitemaps.length, 5, 'opens maxChildSitemaps children');
assert.deepStrictEqual(run1.read.childSitemaps,
  ['a', 'b', 'd', 'e', 'g'].map(x => `https://example.de/sitemap-${x}.xml`), 'children spread across the index, .gz skipped');
const sampled = run1.urls.filter(u => u !== DE);
assert.strictEqual(sampled.length, 10, 'sample size respected');
for (const x of ['a', 'b', 'd', 'e', 'g']) {
  assert.strictEqual(sampled.filter(u => u.includes(`sitemap-${x}/`)).length, 2, `two pages from sitemap ${x}`);
}
const de = run1.changes.find(c => c.url === DE);
const msgs = de.issues.map(i => `${i.severity}: ${i.message}`);
assert.ok(msgs.some(m => m.startsWith('error: Invalid hreflang region "en-UK"')), 'en-UK flagged');
assert.ok(msgs.some(m => m.includes('hreflang fr-FR') && m.includes('no return tag')), 'missing return tag flagged');
assert.ok(msgs.some(m => m.includes('hreflang it-IT') && m.includes('returns 404')), 'broken alternate flagged');
assert.ok(msgs.some(m => m.includes('hreflang es-ES') && m.includes('canonical to another URL')), 'canonical conflict flagged');
assert.ok(!msgs.some(m => m.includes('hreflang en-GB →')), 'healthy alternate not flagged');
assert.ok(msgs.some(m => m.includes('hreflang bg-BG') && m.includes('returns 301 → https://example.com/?market=169')), 'redirect target shown');
assert.ok(run1.summary.report.includes('First run'));
assert.strictEqual(run1.summary.notify, false, 'first run does not alert');
assert.deepStrictEqual(Object.keys(run1.rows[0]).sort(), ['canonical', 'checked_at', 'h1', 'hreflang_count', 'issue_count',
  'issues', 'noindex', 'redirect_to', 'run_id', 'status', 'title', 'url'].sort(), 'rows match the seo_checks columns');
console.log('--- RUN 1 ---\n' + run1.summary.report);

// ---------- Run 2: FR fixed, one sampled page turns noindex ----------
const broken = sampled[3];
const run2 = fullRun({
  history: [{ run_id: 'example', url: DE, status: 500 }, ...run1.rows.map(r => ({ ...r, run_id: '2026-01-01T00:00:00.000Z' }))],
  responses: {
    ...keyResponses,
    [FR]: http(200, page(canon(FR) + alt('fr-FR', FR) + alt('de-DE', DE))),
    [broken]: http(200, page('<meta name="robots" content="noindex">' + canon(broken))),
  },
  settings,
});
assert.deepStrictEqual(run2.urls, run1.urls, 'same pages every run');
const changeText = run2.changes.flatMap(c => c.changes.map(x => `${x.severity} ${c.url} ${x.message}`));
assert.ok(changeText.some(t => t.startsWith('critical') && t.includes(broken) && t.includes('Noindex changed')));
assert.ok(changeText.some(t => t.startsWith('info') && t.includes('Fixed') && t.includes('fr-FR')), 'fixed return tag reported');
assert.strictEqual(changeText.filter(t => t.includes(broken)).length, 1, 'noindex reported once, not twice');
assert.strictEqual(run2.summary.criticalChanges, 1);
assert.strictEqual(run2.summary.notify, true, 'critical change triggers an alert');
assert.ok(run2.summary.alertText.length < 4096);
assert.ok(!run2.summary.report.includes('500'), 'example row ignored');
console.log('\n--- RUN 2 ---\n' + run2.summary.report);

// Investigator input: evidence for the critical change only
const gathered = run('gather_evidence.js', 'Gather evidence', outputs['Summary']);
assert.deepStrictEqual(gathered.map(g => g.json.url), [broken], 'only the critical page is investigated');
const caseFile = run('build_case.js', 'Build case file', [
  http(200, page('<meta name="robots" content="noindex">' + canon(broken)), { 'x-cache': 'HIT' }),
])[0].json.prompt;
const brief = JSON.parse(caseFile.slice(caseFile.indexOf('{')));
const c = brief.cases[0];
assert.strictEqual(c.recheck.noindex_in_html, true, 're-check confirms noindex');
assert.strictEqual(c.template.name, 'example.de/sitemap-b');
assert.strictEqual(c.template.pages_checked_this_run, 2);
assert.strictEqual(c.template.with_same_problem, 1, 'only this page of the template');
assert.strictEqual(c.history[0].noindex, false, 'history shows it was indexable before');
assert.deepStrictEqual(c.recheck.cache.x_cache, 'HIT');
console.log('\n--- CASE FILE FOR THE INVESTIGATOR ---\n' + caseFile);

// A quiet run with notifyOn 'always' sends the plain alert without investigating
outputs['Find changes'] = run1.changes.map(json => ({ json }));
assert.strictEqual(run('gather_evidence.js', 'Gather evidence', [{ json: {} }])[0].json.investigate, false);
console.log('\n--- TELEGRAM ALERT ---\n' + run2.summary.alertText);

// ---------- Sitemap URL in Settings skips robots.txt; hreflang check can be switched off ----------
const direct = fullRun({ history: [], responses: keyResponses, settings: { ...settings, sitemapUrl: 'https://example.de/direct.xml' } });
assert.strictEqual(outputs['Read robots.txt'][0].json.sitemapUrl, 'https://example.de/direct.xml');
assert.ok(direct.urls.length > 1);

// ---------- Single-page checks ----------
for (const k of Object.keys(outputs)) delete outputs[k];
const urls = ['https://example.com/x/', 'http://example.com/', 'https://example.com/a/b/page', 'https://example.com/down/',
  'https://example.com/h/', 'https://example.com/empty/'];
outputs['Pages to check'] = urls.map(url => ({ json: { url } }));
const res = run('check_pages.js', 'Check page', [
  http(200, page('<META content="NOINDEX, follow" name="robots"><link rel="canonical" href="/x/">')),
  http(301, '', { Location: 'https://example.com/' }),
  http(302, '', { location: '../c/next?x=1#top' }),
  { json: { error: { message: 'getaddrinfo ENOTFOUND' } } },
  http(200, page(canon('https://example.com/other/')), { 'X-Robots-Tag': 'noindex' }),
  http(200, '<html><head></head><body>empty</body></html>'),
]).map(r => r.json);
assert.ok(res[0].noindex && res[0].canonical === 'https://example.com/x/', 'meta noindex in any case/order, relative canonical');
assert.strictEqual(res[1].redirectTo, 'https://example.com/');
assert.strictEqual(res[2].redirectTo, 'https://example.com/a/b/../c/next?x=1', 'relative redirect resolved');
assert.strictEqual(res[3].status, null, 'network error recorded');
assert.match(res[4].issues[0].message, /X-Robots-Tag/);
assert.strictEqual(res[5].issues.length, 3, 'no canonical, no title, no h1');

console.log('\nAll tests passed.');
