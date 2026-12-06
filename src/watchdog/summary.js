// Summary — one line per market, changes first, and whether to send an alert.
const settings = $('Settings').first().json;
const markets = $('Compare with last run').all().map(item => item.json);
const icon = s => (s === 'critical' ? '🔴' : s === 'warning' ? '🟠' : '🔵');

const allChanges = markets.flatMap(m => m.changes.map(c => ({ ...c, domain: m.domain })));
const allState = markets.flatMap(m => m.state.map(c => ({ ...c, domain: m.domain })));
// Markets with at least one critical problem or change (a market is counted once)
const critical = new Set([...allChanges, ...allState].filter(c => c.severity === 'critical').map(c => c.domain)).size;
const firstRun = markets.every(m => m.firstCheck);

const marketLines = markets.map(m => {
  const worst = [...m.changes, ...m.state].map(c => c.severity);
  const mark = worst.includes('critical') ? '🔴' : worst.includes('warning') ? '🟠' : '🟢';
  const sitemap = m.sitemapUrl ? `sitemap ${m.sitemapStatus ?? '—'}, ${m.sitemapEntries ?? '?'} ${m.sitemapIsIndex ? 'sitemaps' : 'URLs'}` : 'no sitemap listed';
  return [`${mark} ${m.domain}: robots.txt ${m.robotsStatus ?? 'no response'}, ${sitemap}`,
    ...m.state.map(c => `    - ${c.severity.toUpperCase()}: ${c.message}`)].join('\n');
});

const changeLines = firstRun
  ? ['First check: baseline saved, changes will be reported from the next run.']
  : allChanges.length
    ? allChanges.map(c => `${icon(c.severity)} ${c.domain}: ${c.message}`)
    : ['No changes since the last check.'];

const report = [
  `Market watchdog – ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`,
  `${markets.length} markets checked, ${critical} with critical problems`,
  '', 'CHANGES', ...changeLines, '', 'MARKETS', ...marketLines,
].join('\n');

const notify = settings.notifyOn === 'always'
  || (settings.notifyOn === 'changes' && allChanges.length > 0)
  || critical > 0;

let alertText = [
  `${critical ? '🚨' : 'ℹ️'} Market watchdog: ${markets.length} markets, ${critical} with critical problems`, '',
  ...changeLines,
  // Ongoing critical problems, unless that market already has a critical change above
  ...allState.filter(c => c.severity === 'critical' && !allChanges.some(x => x.domain === c.domain && x.severity === 'critical'))
    .map(c => `🔴 ${c.domain}: ${c.message}`),
].join('\n');
if (alertText.length > 3900) alertText = alertText.slice(0, 3900) + '\n… (see the full report in n8n)';

return [{ json: { markets: markets.length, critical, changes: allChanges.length, notify, alertText, report } }];
