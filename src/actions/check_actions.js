// Check actions — the agent's list is checked against the facts before it reaches the dashboard.
// An action is removed when it uses a number that is in neither the facts nor a page the agent fetched,
// mentions a URL outside the brand's domains and the facts, or misses a required field.
// Fields are normalised; anything worded as a likely cause is marked as a guess. Nothing valid = nothing saved,
// so the dashboard keeps last week's list.
const MAX_ACTIONS = 8;
const PRIORITIES = ['high', 'medium', 'low'];
const OWNERS = ['SEO', 'Dev', 'Content', 'SEO + Dev', 'SEO + Content'];
const AREAS = ['Rankings', 'Site health', 'Markets', 'Keywords', 'Competitor ads'];
const { facts } = $('Facts').first().json;
const out = $input.first().json;
const fetched = (out.intermediateSteps || []).length > 0;  // did the agent look at any page?
const OUTDATED = /\b(keyword density|meta keywords?|keyword stuffing)\b/i;
const BACKLINKS = /\bback-?links?\b|\blink building\b/i;
const CREATE_PAGE = /\b(create|build|launch|draft)\b[^.]{0,40}\b(new |dedicated |commercial )?(landing )?pages?\b/i;
const SPECULATIVE = /\b(structured data|schema markup|schema\.org|content length|word count)\b/i;
const MAX_HIGH = 2;

// Numbers the agent may use: everything in the facts and in the pages it fetched
const allowed = new Set();
const addNumbers = text => { for (const m of String(text).match(/\d[\d,.]*/g) || []) { const n = Number(m.replace(/,(?=\d{3})/g, '').replace(/\.$/, '')); if (!isNaN(n)) allowed.add(n); } };
const walk = v => { if (v === null || v === undefined) return; if (typeof v === 'number') allowed.add(v); else if (typeof v === 'string') addNumbers(v);
  else if (typeof v === 'object') for (const [k, x] of Object.entries(v)) { addNumbers(k); walk(x); } };
walk(facts);
for (let n = 0; n <= 10; n++) allowed.add(n); // positions and counts like "top 3", "#1" are always fine
const factText = JSON.stringify(facts).toLowerCase();
for (const step of out.intermediateSteps || []) addNumbers(JSON.stringify(step.observation ?? '').slice(0, 200000));

let parsed = null;
try {
  const text = String(out.output ?? out.text ?? '').replace(/^```(?:json)?\s*|\s*```$/g, '').trim();
  parsed = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
} catch (e) { parsed = null; }
const actions = Array.isArray(parsed?.actions) ? parsed.actions : [];

const close = (n, approx) => allowed.has(n) || [...allowed].some(f => f > 0 && Math.abs(f - n) / f <= (approx ? 0.05 : 0.0005));
const ownDomain = url => /^https?:\/\/(www\.)?([a-z-]+\.)*sixt\.[a-z.]+(\/|$)/i.test(url);
const kept = [];
const removed = [];
for (const a of actions) {
  const priority = String(a.priority || '').toLowerCase();
  const title = String(a.title || '').trim().slice(0, 120);
  const evidence = String(a.evidence || '').trim();
  const next = String(a.next_step || '').trim();
  const text = `${title} ${evidence} ${next}`;
  let why = '';
  if (!PRIORITIES.includes(priority) || !title || !evidence) why = 'missing priority, title or evidence';
  else {
    const approx = /\b(about|around|over|more than|nearly|almost|roughly|at least|~)\b/i.test(text);
    const nums = (text.match(/\d[\d,.]*/g) || []).map(m => Number(m.replace(/,(?=\d{3})/g, '').replace(/\.$/, ''))).filter(n => !isNaN(n));
    const unknown = nums.filter(n => !close(n, approx));
    const urls = (text.match(/https?:\/\/[^\s"')]+/g) || []).filter(u => !ownDomain(u) && !factText.includes(u.toLowerCase()));
    if (unknown.length) why = `numbers not in the data: ${unknown.join(', ')}`;
    else if (urls.length) why = `URL outside the brand's domains: ${urls[0]}`;
    else if (OUTDATED.test(text)) why = 'outdated tactic (keyword density, meta keywords)';
    else if (BACKLINKS.test(title) || BACKLINKS.test(next)) why = 'backlink work without any link data';
    else if (CREATE_PAGE.test(`${title} ${next}`) && !fetched) why = 'creates a page without checking for an existing one first';
  }
  if (why) { removed.push({ title, why }); continue; }
  const guessWords = /\b(likely|probably|may|might|could|possibly|suggests?)\b/i.test(`${evidence} ${next}`) || SPECULATIVE.test(`${title} ${next}`);
  kept.push({
    priority, title,
    owner: OWNERS.find(o => o.toLowerCase() === String(a.owner || '').toLowerCase()) || 'SEO',
    area: AREAS.find(x => x.toLowerCase() === String(a.area || '').toLowerCase()) || '',
    evidence, next_step: next, is_guess: a.guess === true || guessWords,
  });
}
// At most two high priorities: the rest become medium, in the agent's own order
let highs = 0;
for (const a of kept) if (a.priority === 'high' && ++highs > MAX_HIGH) a.priority = 'medium';
kept.sort((x, y) => PRIORITIES.indexOf(x.priority) - PRIORITIES.indexOf(y.priority));
const runId = new Date().toISOString();
const final = kept.slice(0, MAX_ACTIONS);
// Everything that happened is visible in this node's output: what was kept, and what was removed and why
// (by the reviewer in "Apply review" and by the rules here). "Rows to save" keeps only the table columns.
const review = out.review || { applied: false };
const summary = { kept: final.length, removed_by_rules: removed, removed_by_reviewer: review.dropped || [],
  downgraded_by_reviewer: review.downgraded || [], reviewer_ran: !!review.applied };
if (!final.length) return [{ json: { run_id: null, ...summary } }]; // nothing valid: nothing is saved, last week's list stays
return final.map((a, i) => ({ json: { run_id: runId, rank: i + 1, ...a, ...(i === 0 ? { check: summary } : {}) }, pairedItem: { item: 0 } }));
