// Judge redirects — PASS, WARN or FAIL per row, with the reasons, and a readable report.
// @include lib/web.js
const { results, inputProblems } = $input.first().json;

const judged = results.map(r => {
  const fail = [];
  const warn = [];
  const redirects = r.hops.filter(h => typeof h.status === 'number' && h.status >= 300 && h.status < 400);
  const first = r.hops[0];
  const final = r.finalPage;

  if (r.loop) fail.push('Redirect loop');
  else if (r.tooManyHops) fail.push(`More than ${r.hops.length - 1} redirects without reaching a page`);
  else if (first.status === null) fail.push(`Old URL could not be fetched (${first.error})`);
  else if (redirects.length === 0 && normalise(r.old) !== normalise(r.expected)) {
    fail.push(`Old URL doesn't redirect: it returns ${first.status}`);
  }

  // When the old URL itself fails or doesn't redirect, that is the whole story: skip the follow-up checks
  const rootCauseFound = fail.length > 0;
  if (final && !rootCauseFound) {
    if (normalise(final.url) !== normalise(r.expected)) fail.push(`Ends at ${final.url}, expected ${r.expected}`);
    if (final.status === null) fail.push(`Final URL could not be fetched (${final.error})`);
    else if (final.status !== 200) fail.push(`Final page returns ${final.status}`);
    if (final.noindex) fail.push('Final page is noindex');
    if (final.canonical && normalise(final.canonical) !== normalise(final.url)) {
      warn.push(`Final page's canonical points to ${final.canonical}`);
    }
  }
  if (redirects.length > 1 && !r.loop) warn.push(`Redirect chain with ${redirects.length} hops (best is one)`);
  const temporary = [...new Set(redirects.map(h => h.status).filter(s => s === 302 || s === 303 || s === 307))];
  if (temporary.length) warn.push(`Temporary redirect (${temporary.join(', ')}); a permanent move should use 301 or 308`);

  const result = fail.length ? 'FAIL' : warn.length ? 'WARN' : 'PASS';
  return {
    line: r.line,
    old: r.old,
    expected: r.expected,
    final: final ? final.url : null,
    result,
    path: r.hops.map(h => h.status ?? 'error').join(' → '),
    hops: redirects.length,
    problems: [...fail, ...warn],
  };
});

const count = s => judged.filter(j => j.result === s).length;
const order = { FAIL: 0, WARN: 1, PASS: 2 };
const lines = [...judged].sort((a, b) => order[a.result] - order[b.result] || a.line - b.line).map(j =>
  `${j.result}  line ${j.line}: ${j.old}\n      path ${j.path}${j.problems.length ? '\n      - ' + j.problems.join('\n      - ') : ''}`);

const report = [
  `Redirect check: ${judged.length} redirects, ${count('PASS')} pass, ${count('WARN')} warn, ${count('FAIL')} fail`,
  ...(inputProblems.length ? ['', 'Input notes:', ...inputProblems.map(p => `- ${p}`)] : []),
  '',
  ...lines,
].join('\n');

return [{ json: { checked: judged.length, pass: count('PASS'), warn: count('WARN'), fail: count('FAIL'), report, rows: judged } }];
