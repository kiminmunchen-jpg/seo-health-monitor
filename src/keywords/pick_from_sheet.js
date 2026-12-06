// Pick new keywords — rows in the Keywords sheet that have a keyword but no cluster yet.
// One market per run (the market of the first new row); other markets follow in the next runs.
const MAX_KEYWORDS = 300;
const DEFAULT_MARKET = 'Germany (German)';
// Which site's pages to match against, per market
const SITES = {
  'Germany (German)': 'https://www.sixt.de/',
  'United Kingdom (English)': 'https://www.sixt.co.uk/',
  'France (French)': 'https://www.sixt.fr/',
  'Italy (Italian)': 'https://www.sixt.it/',
  'Spain (Spanish)': 'https://www.sixt.es/',
  'Netherlands (Dutch)': 'https://www.sixt.nl/',
  'Austria (German)': 'https://www.sixt.at/',
  'Switzerland (German)': 'https://www.sixt.ch/',
  'International (English)': 'https://www.sixt.com/',
};
// Same clean-up as "Prepare keywords", so results can be written back to the right row
const normalise = k => String(k).trim().toLowerCase().replace(/\s+/g, ' ').replace(/^"|"$/g, '');

const rows = $input.all().map(item => item.json);
const pending = rows.filter(r => String(r.Keyword || '').trim() && !String(r.Cluster || '').trim());
if (pending.length === 0) return []; // nothing new: the workflow stops here

const market = String(pending[0].Market || '').trim() || DEFAULT_MARKET;
const batch = pending.filter(r => (String(r.Market || '').trim() || DEFAULT_MARKET) === market).slice(0, MAX_KEYWORDS);
const otherMarkets = [...new Set(pending.map(r => String(r.Market || '').trim() || DEFAULT_MARKET))].filter(m => m !== market);

return [{ json: {
  Keywords: batch.map(r => r.Keyword).join('\n'),
  Market: market,
  'Site or pages': SITES[market] || SITES[DEFAULT_MARKET],
  sheetRows: batch.map(r => ({ original: r.Keyword, normalised: normalise(r.Keyword) })),
  waiting: pending.length - batch.length,
  otherMarkets,
} }];
