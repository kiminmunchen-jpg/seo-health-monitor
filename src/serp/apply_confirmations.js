// Apply confirmations — a change is only reported when the second fetch shows it too.
// Google's results for the same search can differ from one minute to the next (above all on city searches,
// where its own blocks move the brands around), so a single fetch is not enough to raise an alert.
// Keywords where the two fetches disagree are reported as "unstable" and keep the second result.
// @include lib/serp.js
const settings = $('Settings').first().json;
const rules = serpRules(settings);
const first = $('Compare with last run').first().json;
let { results, cost } = first;
const { failed, skipped, previousRun, previous } = first;
let changes = first.changes;
const unstable = [];

let confirmed = false;
try { confirmed = $('Confirm with second fetch').isExecuted; } catch (e) { confirmed = false; }
if (confirmed && changes.length) {
  const asked = $('Confirm requests').all().map(i => i.json);
  const answers = $('Confirm with second fetch').all().map(i => i.json);
  const second = {};
  asked.forEach((a, i) => { const p = rules.parse(a, answers[i]); cost += p.cost; if (p.result) second[a.keyword] = p.result; });
  const kept = [];
  for (const kw of [...new Set(changes.map(c => c.keyword))]) {
    const r2 = second[kw];
    const mine = changes.filter(c => c.keyword === kw);
    const again = r2 ? rules.changesFor(r2, previous[r2.normalised]).map(c => c.kind) : [];
    const ok = mine.filter(c => again.includes(c.kind));
    kept.push(...ok);
    if (ok.length < mine.length) {
      const r1 = results.find(r => r.keyword === kw);
      unstable.push({ keyword: kw, first: r1 ? r1.ourPosition : null, second: r2 ? r2.ourPosition : null });
      if (r2) results = results.map(r => (r.keyword === kw ? r2 : r));
    }
  }
  changes = kept;
}
return [{ json: { results, failed, skipped, previousRun, changes, unstable, cost: Math.round(cost * 10000) / 10000 } }];
