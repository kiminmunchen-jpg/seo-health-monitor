// Apply review — a second model (a different Gemini model) judged every action as keep, downgrade or drop.
// It can only remove or lower actions, never add or rewrite them. If the review is missing or can't be read,
// the list goes on unchanged; the code checks after this node still apply either way.
const agentOut = $('SEO agent').first().json;
const reviewText = String($input.first().json.output ?? '');
const parse = text => { try { const t = String(text).replace(/^```(?:json)?\s*|\s*```$/g, '').trim(); return JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1)); } catch (e) { return null; } };
const actions = parse(agentOut.output)?.actions;
const reviews = parse(reviewText)?.reviews;
if (!Array.isArray(actions) || !Array.isArray(reviews)) {
  return [{ json: { ...agentOut, review: { applied: false, why: 'no readable review: list unchanged' } } }];
}
const LOWER = { high: 'medium', medium: 'low', low: 'low' };
const verdictOf = i => reviews.find(r => Number(r.action) === i + 1) || { verdict: 'keep', reason: 'not reviewed' };
const kept = [], dropped = [], downgraded = [];
actions.forEach((a, i) => {
  const r = verdictOf(i);
  const verdict = String(r.verdict || 'keep').toLowerCase();
  if (verdict === 'drop') { dropped.push({ title: a.title, reason: r.reason }); return; }
  if (verdict === 'downgrade') { downgraded.push({ title: a.title, reason: r.reason }); a = { ...a, priority: LOWER[String(a.priority).toLowerCase()] || a.priority }; }
  kept.push(a);
});
return [{ json: { ...agentOut, output: JSON.stringify({ actions: kept }), review: { applied: true, dropped, downgraded } } }];
