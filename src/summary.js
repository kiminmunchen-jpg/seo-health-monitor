// Summary — runs once for all items.
// Counts pages and problems, lists what changed since the last run, then every page.
const SOURCE = 'Find changes';
const pages = $(SOURCE).all().map(item => item.json);
const counts = { critical: 0, error: 0, warning: 0, info: 0 };
const pageLines = [];
const changeLines = [];

for (const page of pages) {
  for (const issue of page.issues) counts[issue.severity] = (counts[issue.severity] || 0) + 1;

  const label = page.status === null ? 'FAILED' : page.status;
  const problems = page.issues.filter(i => i.severity !== 'info');
  const icon = problems.some(i => i.severity === 'critical') ? '🔴' : problems.length > 0 ? '🟠' : '🟢';
  pageLines.push(`${icon} [${label}] ${page.url}`);
  for (const issue of page.issues) pageLines.push(`    - ${issue.severity.toUpperCase()}: ${issue.message}`);

  for (const change of page.changes || []) {
    if (change.message.startsWith('New page')) continue;
    changeLines.push(`${change.severity === 'critical' ? '🔴' : change.severity === 'warning' ? '🟠' : '🔵'} ${page.url}: ${change.message}`);
  }
}

const previousRunId = pages[0]?.previousRunId;
const pagesWithProblems = pages.filter(p => p.issueCount > 0).length;
const criticalChanges = pages.flatMap(p => p.changes || []).filter(c => c.severity === 'critical').length;

const changeSection = !previousRunId
  ? ['First run: history saved, changes will be reported from the next run.']
  : changeLines.length === 0
    ? [`No changes since ${previousRunId.slice(0, 16).replace('T', ' ')} UTC.`]
    : [`${changeLines.length} change(s) since ${previousRunId.slice(0, 16).replace('T', ' ')} UTC:`, ...changeLines];

const report = [
  `SEO health check – ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`,
  `${pages.length} pages checked, ${pagesWithProblems} with problems ` +
    `(critical ${counts.critical}, error ${counts.error}, warning ${counts.warning}, info ${counts.info})`,
  '',
  'CHANGES',
  ...changeSection,
  '',
  'ALL PAGES',
  ...pageLines,
].join('\n');

// Should this run send a Telegram message? (see notifyOn in Settings)
const settings = $('Settings').first().json;
const notify = settings.notifyOn === 'always'
  || (settings.notifyOn === 'changes' && changeLines.length > 0)
  || criticalChanges > 0;

// Telegram allows 4096 characters, so the alert holds the headline and the changes only
// (and leaves room for the investigator's diagnosis)
const alertLines = [
  `${criticalChanges > 0 ? '🚨' : 'ℹ️'} SEO monitor: ${pages.length} pages checked, ${pagesWithProblems} with problems`,
  `Critical changes: ${criticalChanges}`,
  '',
  ...changeSection,
];
let alertText = alertLines.join('\n');
if (alertText.length > 2500) alertText = alertText.slice(0, 2500) + '\n… (see the full report in n8n)';

return [{
  json: {
    pagesChecked: pages.length,
    pagesWithProblems,
    changes: changeLines.length,
    criticalChanges,
    notify,
    alertText,
    counts,
    report,
  },
}];
