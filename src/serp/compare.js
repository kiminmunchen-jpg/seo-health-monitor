// Compare with last run — what moved since the previous check, decided by fixed thresholds.
const DROP = 3; // SIXT lost at least this many positions (or left the top 10): critical
const GAIN = 3; // SIXT gained at least this many positions (or entered the top 10): good news
const settings = $('Settings').first().json;
const us = settings.ourBrand;
const { results, failed, cost, skipped } = $('Read results').first().json;
const history = $('Load history').all().map(item => item.json)
  .filter(r => r.keyword && r.run_id && r.run_id !== 'example' && r.run_id !== settings.runId);

const lastRun = history.reduce((max, r) => (r.run_id > max ? r.run_id : max), '');
const previous = {};
for (const r of history.filter(r => r.run_id === lastRun)) previous[String(r.keyword).toLowerCase()] = r;

const pos = p => (Number(p) > 0 ? `#${p}` : 'not in top 10');
const changes = [];
if (lastRun) {
  for (const r of results) {
    const prev = previous[r.normalised];
    if (!prev || r.suspicious) continue;
    const before = Number(prev.sixt_position) || 0;
    const now = r.ourPosition;
    const was = before || 11; // "not in top 10" counts as 11 for the arithmetic
    const is = now || 11;
    if (is - was >= DROP) {
      changes.push({ keyword: r.keyword, kind: 'drop', critical: true, message: `${us} ${pos(before)} → ${pos(now)} for "${r.keyword}"` });
    } else if (was - is >= GAIN) {
      changes.push({ keyword: r.keyword, kind: 'gain', critical: false, message: `${us} ${pos(before)} → ${pos(now)} for "${r.keyword}"` });
    }
    // A competitor that was behind SIXT is now ahead of it
    const prevRival = Number(prev.competitor_position) || 0;
    const rivalAhead = r.rivalPosition && r.rivalPosition < is;
    const wasAhead = prevRival && prevRival < was;
    if (rivalAhead && !wasAhead && before) {
      changes.push({ keyword: r.keyword, kind: 'overtaken', critical: true,
        message: `${r.rivalBrand} (#${r.rivalPosition}) now ranks above ${us} (${pos(now)}) for "${r.keyword}"` });
    }
    const citedBefore = String(prev.sixt_in_ai_overview) === 'true';
    if (citedBefore && r.aiOverview && !r.oursCited) {
      changes.push({ keyword: r.keyword, kind: 'ai citation lost', critical: false, message: `${us} no longer cited in the AI Overview for "${r.keyword}"` });
    }
  }
}

return [{ json: { results, failed, cost, skipped, changes, previousRun: lastRun || null } }];
