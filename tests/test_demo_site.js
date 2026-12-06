// Runs the whole workflow against the demo site in docs/demo, reading the files from disk
// instead of the network, and checks that every planted problem is found.
// Usage: node tests/test_demo_site.js
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const ROOT = path.join(__dirname, '..');
const BASE = 'https://kiminmunchen-jpg.github.io/seo-health-monitor/demo/';
const outputs = {};

// Settings come from the built workflow, so this tests exactly what users import
const workflow = JSON.parse(fs.readFileSync(path.join(ROOT, 'workflows', 'seo-health-monitor.json'), 'utf8'));
const nodeCode = name => workflow.nodes.find(n => n.name === name).parameters.jsCode;

function run(nodeName, inputItems) {
  const $input = { all: () => inputItems, first: () => inputItems[0] };
  const $ = name => {
    if (!outputs[name]) throw new Error(`Node "${name}" hasn't been executed`);
    return { all: () => outputs[name], first: () => outputs[name][0] };
  };
  outputs[nodeName] = new Function('$input', '$', 'URL', nodeCode(nodeName))($input, $, undefined);
  return outputs[nodeName];
}

// Behaves like GitHub Pages: http redirects to https, folders serve index.html, anything else is 404
function fetch(url) {
  if (url.startsWith('http://')) return { json: { statusCode: 301, headers: { location: url.replace('http://', 'https://') }, body: '' } };
  if (!url.startsWith(BASE)) return { json: { statusCode: 404, headers: {}, body: 'Not found' } };
  let file = path.join(ROOT, 'docs', 'demo', url.slice(BASE.length));
  if (url.endsWith('/')) file = path.join(file, 'index.html');
  if (!fs.existsSync(file)) return { json: { statusCode: 404, headers: {}, body: 'Not found' } };
  return { json: { statusCode: 200, headers: {}, body: fs.readFileSync(file, 'utf8') } };
}

const settings = run('Settings', [{ json: {} }])[0].json;
outputs['Load history'] = [{ json: {} }];
run('Read robots.txt', [fetch(settings.robotsUrl || settings.sitemapUrl)]);
const read = run('Read sitemap', [fetch(outputs['Read robots.txt'][0].json.sitemapUrl)]);
assert.ok(read[0].json.isIndex, 'demo sitemap is an index');
const children = run('Split child sitemaps', read);
const pages = run('Pages to check', children.map(c => fetch(c.json.url)));
run('Check page', pages.map(p => fetch(p.json.url)));
const targets = run('Hreflang targets', outputs['Check page']);
if (!targets[0].json.skip) run('Check hreflang', targets.map(t => fetch(t.json.url)));
const changes = run('Find changes', targets);
const rows = run('Prepare rows', changes);
outputs['Save results'] = rows;
const summary = run('Summary', rows)[0].json;
console.log(summary.report);

const issues = url => (changes.find(c => c.json.url === url)?.json.issues || []).map(i => `${i.severity}: ${i.message}`);
const has = (url, pattern) => assert.ok(issues(url).some(m => pattern.test(m)), `${url} should report ${pattern}\n  got: ${issues(url).join(' | ')}`);
const clean = url => assert.deepStrictEqual(issues(url).filter(m => !m.startsWith('info')), [], `${url} should be clean`);

clean(`${BASE}locations/munich/`);
clean(`${BASE}locations/cologne/`);
has(`${BASE}locations/berlin/`, /^critical: Page is set to noindex/);
has(`${BASE}locations/hamburg/`, /No canonical/);
has(`${BASE}locations/hamburg/`, /Missing <title>/);
has(`${BASE}locations/hamburg/`, /Missing <h1>/);
has(`${BASE}locations/frankfurt/`, /^warning: Listed in the sitemap, but the canonical points to another URL/);
has(`${BASE}locations/leipzig/`, /Invalid hreflang region "en-UK"/);
has(`${BASE}locations/stuttgart/`, /Page not found \(404\)/);
has(`${BASE}missing-page/`, /Page not found \(404\)/);
has(BASE.replace('https://', 'http://'), /Permanent redirect \(301\)/);
has(BASE, /hreflang fr-FR .* no return tag/);
has(`${BASE}de/`, /hreflang fr-FR .* no return tag/);
assert.ok(!issues(BASE).some(m => /hreflang de-DE/.test(m)), 'English ↔ German return tags are correct');

console.log('\nDemo site: every planted problem found, healthy pages clean.');
