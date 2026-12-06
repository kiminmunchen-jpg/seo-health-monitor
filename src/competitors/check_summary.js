// Check AI summary — the analyst's text is checked against the measured facts before anyone sees it.
// A line is removed when it
//   - talks about changes or a stable market on the first run (there is nothing to compare with yet),
//   - contains a number that isn't in the facts (or within 5% of one, when the line says "about", "over", ...),
//   - puts figures on two or more brands at once ("SIXT and Europcar ... shown 48M–105M": that range is one brand's),
//   - names a surface for a brand that the brand doesn't use, or claims every brand uses it ("all competitors ... on Maps").
//   - gives a range whose low end is above its high end.
// What was removed is listed, so the check itself can be reviewed.
const summary = $('Summary').first().json;
const facts = summary.facts;
const text = String($input.first().json.output || '').trim();

// ---------- What the facts allow ----------
const brands = Object.values(facts.by_country).flat();
const brandNames = [...new Set(brands.map(b => b.brand))];
const numbersOf = b => [b.active, b.new, b.shown_range[0], b.shown_range[1], b.open_ended, b.text, b.image, b.video, ...Object.values(b.surfaces)];
const allowed = new Set([facts.period_days, ...brands.flatMap(numbersOf)].filter(n => typeof n === 'number'));
for (const m of facts.notable_changes.join(' ').match(/\d[\d,.]*/g) || []) allowed.add(Number(m.replace(/,/g, '')));
const SURFACES = ['Search', 'YouTube', 'Shopping', 'Maps', 'Google Play', 'Display'];

// "29,671,000" → 29671000, "1.2M" → 1200000, "450k" → 450000
function numbersIn(line) {
  const found = [];
  const re = /(\d{1,3}(?:[,.]\d{3})+|\d+(?:\.\d+)?)\s*(million|m|k|thousand|%)?(?![\w])/gi;
  let m;
  while ((m = re.exec(line))) {
    let n = Number(m[1].replace(/[,](?=\d{3})/g, '').replace(/\.(?=\d{3}(\D|$))/g, ''));
    const unit = (m[2] || '').toLowerCase();
    if (unit === 'm' || unit === 'million') n *= 1e6;
    if (unit === 'k' || unit === 'thousand') n *= 1e3;
    if (unit === '%') continue; // percentages come from the change messages; they are checked there
    found.push({ n, rounded: !Number.isInteger(Number(m[1])) || !!unit });
  }
  return found;
}
const close = (n, approx) => allowed.has(n) || [...allowed].some(f => f > 0 && Math.abs(f - n) / f <= (approx ? 0.05 : 0.0005));

// ---------- Check each line ----------
const lines = text.split(/\n+/).map(l => l.trim()).filter(Boolean);
const kept = [];
const removed = [];
for (const line of lines) {
  const lower = line.toLowerCase();
  const named = brandNames.filter(b => lower.includes(b.toLowerCase()));
  const nums = numbersIn(line);
  const approx = /\b(about|around|over|more than|nearly|almost|roughly|at least|~)\b/i.test(line);
  let why = '';
  if (!facts.previous_run && /\b(stable|no (notable )?changes?|since the last|compared (to|with) last|increase|decrease|grew|dropped|rose|fell)\b/i.test(line)) {
    why = 'first run: nothing to compare with yet';
  } else if (named.length >= 2 && nums.length) {
    why = 'figures for two or more brands in one line';
  } else if (nums.some(x => !close(x.n, approx || x.rounded))) {
    why = `number not in the data (${nums.filter(x => !close(x.n, approx || x.rounded)).map(x => x.n.toLocaleString('en')).join(', ')})`;
  } else if ((() => {
    // "between X and Y" or "X–Y": the low end must come first ("from 150 to 120" is a change, not a range)
    const m = line.match(/between\s+([\d.,]+\s*(?:m|k|million)?)\s+and\s+([\d.,]+\s*(?:m|k|million)?)/i)
      || line.match(/([\d.,]+\s*(?:m|k)?)\s*–\s*([\d.,]+\s*(?:m|k)?)/i);
    if (!m) return false;
    const [a, b] = [numbersIn(m[1])[0], numbersIn(m[2])[0]];
    return a && b && a.n > b.n;
  })()) {
    why = 'range is the wrong way round';
  } else if (named.length === 1 && SURFACES.some(s => lower.includes(s.toLowerCase()) && !brands.some(b => b.brand === named[0] && s in b.surfaces))) {
    why = `${named[0]} has no ads on ${SURFACES.filter(s => lower.includes(s.toLowerCase()) && !brands.some(b => b.brand === named[0] && s in b.surfaces)).join(', ')}`;
  } else if (/\ball (competitors|brands|advertisers)\b/i.test(line)) {
    const claimed = SURFACES.filter(s => lower.includes(s.toLowerCase()));
    const missing = claimed.filter(s => brands.some(b => !(s in b.surfaces)));
    if (missing.length) why = `not every brand runs ads on ${missing.join(', ')}`;
  }
  if (why) removed.push({ line, why }); else kept.push(line);
}

const output = kept.join('\n');
const note = removed.length ? `\n(${removed.length} AI ${removed.length === 1 ? 'line' : 'lines'} removed by the fact check)` : '';
return [{ json: { output: kept.length ? output + note : '', removed, checkedLines: lines.length } }];
