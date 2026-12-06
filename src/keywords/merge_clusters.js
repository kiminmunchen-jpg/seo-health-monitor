// Check and merge clusters — the AI's answer is checked against the input, never trusted blindly:
// unknown keywords are dropped, duplicates removed, missing keywords go to "unclustered",
// and groups with the same name from different chunks are merged.
const INTENTS = ['transactional', 'commercial', 'informational', 'navigational', 'local'];
const chunks = $('Prepare keywords').all().map(item => item.json);
const answers = $input.all().map(item => item.json);

const clusters = {}; // name -> { name, intents: {}, reason, keywords: [] }
const problems = [];
const used = new Set();

answers.forEach((answer, i) => {
  const chunk = chunks[i] || { keywords: [] };
  const allowed = new Set(chunk.keywords);
  let parsed = null;
  try {
    const text = String(answer.output ?? answer.text ?? '').replace(/^```(?:json)?\s*|\s*```$/g, '').trim();
    parsed = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
  } catch (e) {
    problems.push(`Chunk ${i + 1}: the AI answer wasn't valid JSON (${answer.error?.message || e.message}); its keywords are unclustered`);
  }
  for (const c of parsed?.clusters || []) {
    const name = String(c.name || 'unnamed').trim().toLowerCase().replace(/\s+/g, ' ');
    const intent = INTENTS.includes(String(c.intent).toLowerCase()) ? String(c.intent).toLowerCase() : 'unknown';
    clusters[name] = clusters[name] || { name, intents: {}, reason: '', keywords: [] };
    // The AI's short reason for the intent, kept so a person can check and disagree
    if (!clusters[name].reason && c.reason) clusters[name].reason = String(c.reason).replace(/\s+/g, ' ').trim().slice(0, 160);
    for (const raw of c.keywords || []) {
      const k = String(raw).trim().toLowerCase().replace(/\s+/g, ' ');
      if (!allowed.has(k)) { problems.push(`The AI returned "${k}", which wasn't in the list; ignored`); continue; }
      if (used.has(k)) continue;
      used.add(k);
      clusters[name].keywords.push(k);
      clusters[name].intents[intent] = (clusters[name].intents[intent] || 0) + 1;
    }
  }
});

// Keywords the AI left out
const missing = chunks.flatMap(c => c.keywords).filter(k => !used.has(k));
if (missing.length) {
  clusters['unclustered'] = { name: 'unclustered', intents: { unknown: missing.length }, reason: '', keywords: missing };
  problems.push(`${missing.length} ${missing.length === 1 ? 'keyword wasn\'t' : 'keywords weren\'t'} assigned by the AI and ${missing.length === 1 ? 'is' : 'are'} listed as "unclustered"`);
}

// Majority intent per merged group
const result = Object.values(clusters)
  .filter(c => c.keywords.length > 0)
  .map(c => ({
    name: c.name,
    intent: Object.entries(c.intents).sort((a, b) => b[1] - a[1])[0][0],
    reason: c.reason,
    keywords: c.keywords,
  }))
  .sort((a, b) => b.keywords.length - a.keywords.length);

return [{ json: { clusters: result, problems } }];
