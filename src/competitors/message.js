// Build message — the Telegram message, laid out for a phone: changes first, then one small table per country
// (sorted by total ads), then the AI's notes that passed the fact check. Sent with parse mode HTML.
const settings = $('Settings').first().json;
const summary = $('Summary').first().json;
const { brands, changes, previousRun } = $('Compare with last week').first().json;
const checked = $input.first().json;

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const num = n => Number(n || 0).toLocaleString('en');
// 1234567 → "1.2M", 950000 → "950k"
const unit = n => n >= 1e9 ? ['B', 1e9] : n >= 1e6 ? ['M', 1e6] : n >= 1e3 ? ['k', 1e3] : ['', 1];
const short = n => { const [u, d] = unit(n); return (d === 1 ? String(n) : (n / d).toFixed(d === 1e3 ? 0 : 1)) + u; };
// "29.7–39.2M" when both ends share a unit, "950k–1.2M" when not, "104.8M+" without an upper bound
function range(b) {
  if (b.openEnded) return `${short(b.shownMin)}+`;
  if (!b.shownMax) return '–';
  const [u1, d1] = unit(b.shownMin);
  const [u2] = unit(b.shownMax);
  if (u1 === u2 && d1 > 1) return `${(b.shownMin / d1).toFixed(d1 === 1e3 ? 0 : 1)}–${short(b.shownMax)}`;
  return `${short(b.shownMin)}–${short(b.shownMax)}`;
}
const NAMES = { DE: 'Germany', FR: 'France', IT: 'Italy', ES: 'Spain', NL: 'Netherlands', AT: 'Austria', BE: 'Belgium',
  CH: 'Switzerland', PT: 'Portugal', PL: 'Poland', SE: 'Sweden', DK: 'Denmark', TR: 'Turkey', IE: 'Ireland' };
const flag = cc => /^[A-Z]{2}$/.test(cc) ? String.fromCodePoint(...[...cc].map(c => 0x1F1E6 + c.charCodeAt(0) - 65)) : '';
let today;
try { today = new Date().toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/Berlin' }); }
catch (e) { today = new Date().toISOString().slice(0, 10); }

// ---------- Changes ----------
const MAX_CHANGES = 8;
const changeLines = !previousRun
  ? ['First run: this week is the baseline. Changes are reported from the next run.']
  : changes.length
    ? [...changes.slice(0, MAX_CHANGES).map(c => `• ${esc(c.message)}`), ...(changes.length > MAX_CHANGES ? [`• … and ${changes.length - MAX_CHANGES} more in n8n`] : [])]
    : [`No notable changes since ${previousRun.slice(0, 10)}.`];

// ---------- One table per country, biggest market first ----------
const W = { brand: 11, ads: 6, fresh: 4 };
const countries = [...new Set(brands.map(b => b.country))]
  .map(c => ({ c, total: brands.filter(b => b.country === c).reduce((s, b) => s + b.activeAds, 0) }))
  .sort((a, b) => b.total - a.total).map(x => x.c);
const tables = countries.map(cc => {
  const rows = brands.filter(b => b.country === cc).sort((a, b) => b.activeAds - a.activeAds);
  const head = `${'Brand'.padEnd(W.brand)} ${'Ads'.padStart(W.ads)} ${'New'.padStart(W.fresh)}  Shown`;
  const body = rows.map(b => `${b.brand.slice(0, W.brand).padEnd(W.brand)} ${num(b.activeAds).padStart(W.ads)} ${num(b.newAds).padStart(W.fresh)}  ${range(b)}`);
  return `${flag(cc)} <b>${esc(NAMES[cc] || cc)}</b>\n<pre>${esc([head, ...body].join('\n'))}</pre>`;
});

// ---------- AI notes, only what passed the fact check ----------
const notes = String(checked.output || '').split('\n').filter(l => l && !/^\(\d+ AI lines? removed/.test(l));
const removed = (checked.removed || []).length;
const aiBlock = notes.length
  ? ['<b>🧠 AI notes</b> <i>(checked against the data – still check before acting)</i>', ...notes.map(l => `• ${esc(l)}`),
     ...(removed ? [`<i>${removed} ${removed === 1 ? 'line' : 'lines'} removed by the fact check</i>`] : [])]
  : removed ? [`<i>🧠 AI notes: all ${removed} lines failed the fact check and were left out</i>`] : [];

const parts = [
  `📊 <b>Competitor ads</b> · last ${settings.lookbackDays} days`,
  `<i>${esc(today)} · Google Ads Transparency · "Shown" = times shown so far (Google gives a range)</i>`,
  '', '<b>Changes</b>', ...changeLines,
  '', ...tables.flatMap(t => [t, '']),
  ...(aiBlock.length ? [...aiBlock, ''] : []),
  '<i>Formats, surfaces and full numbers: n8n → SEO – Competitor ads → Summary</i>',
];
let message = parts.join('\n');
// Telegram's limit is 4096 characters: drop the smallest countries first, never cut inside a tag
while (message.length > 4000 && tables.length > 1) {
  tables.pop();
  message = [...parts.slice(0, 5 + changeLines.length), ...tables.flatMap(t => [t, '']), '<i>More countries in n8n.</i>', '',
    ...(aiBlock.length ? [...aiBlock, ''] : []), parts[parts.length - 1]].join('\n');
}
return [{ json: { message, report: summary.report } }];
