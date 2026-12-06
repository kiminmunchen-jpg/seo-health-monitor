// Find changes — compares this run with the last saved run in the seo_checks data table.
// Runs after the hreflang branch (or straight after it is skipped), so it reads "Check page" by name.
const settings = $('Settings').first().json;
const current = $('Check page').all().map(item => item.json);

// Add the hreflang return-tag problems to the key pages they belong to.
// "Check hreflang" doesn't run when there are no alternates to check, so this is optional.
let hreflangIssues = {};
try { hreflangIssues = $('Check hreflang').first().json.bySource || {}; } catch (e) { /* skipped this run */ }
for (const page of current) {
  const extra = hreflangIssues[page.url] || [];
  if (extra.length) {
    page.issues = [...page.issues, ...extra];
    page.issueCount = page.issues.filter(x => x.severity !== 'info').length;
  }
}

// History rows (Load history outputs one empty item when the table is empty)
const history = $('Load history').all()
  .map(item => item.json)
  .filter(row => row.url && row.run_id && row.run_id !== 'example' && row.run_id !== settings.runId);

// The last run = the highest run_id (run ids are ISO timestamps, so they sort by time)
const lastRunId = history.reduce((max, row) => (row.run_id > max ? row.run_id : max), '');
const previous = {};
for (const row of history.filter(r => r.run_id === lastRunId)) previous[row.url] = row;

// Fields we compare, how to label them, and how serious a change is
const fields = [
  ['status', 'Status'],
  ['redirect_to', 'Redirect target'],
  ['noindex', 'Noindex'],
  ['canonical', 'Canonical'],
  ['title', 'Title'],
  ['h1', 'H1'],
  ['hreflang_count', 'Hreflang links'],
];
const asText = v => (v === null || v === undefined ? '' : String(v));

function severityOf(field, before, after) {
  if (field === 'status' && Number(after) >= 400) return 'critical';
  if (field === 'status' && after === null) return 'critical';
  if (field === 'noindex' && after === true) return 'critical';
  if (field === 'canonical' || field === 'status' || field === 'redirect_to' || field === 'hreflang_count') return 'warning';
  return 'info';
}

return current.map(page => {
  // Same names as the data table columns, so this row can be saved as it is
  const row = {
    status: page.status,
    redirect_to: page.redirectTo || '',
    noindex: page.noindex,
    canonical: page.canonical || '',
    title: page.title || '',
    h1: page.h1 || '',
    hreflang_count: page.hreflangCount || 0,
  };

  const before = previous[page.url];
  const changes = [];
  if (!lastRunId) {
    // First run ever: nothing to compare with
  } else if (!before) {
    changes.push({ severity: 'info', message: 'New page in the check (no history yet)' });
  } else {
    for (const [field, label] of fields) {
      const a = asText(before[field]);
      const b = asText(row[field]);
      if (a !== b) {
        changes.push({
          severity: severityOf(field, before[field], row[field]),
          message: `${label} changed: "${a || '(empty)'}" → "${b || '(empty)'}"`,
        });
      }
    }
    // Problems that are new since the last run, and problems that were fixed
    const asList = text => String(text || '').split(' | ').filter(Boolean);
    const previousProblems = new Set(asList(before.issues));
    const now = page.issues.filter(i => i.severity !== 'info').map(i => `${i.severity}: ${i.message}`);
    const level = { critical: 'critical', error: 'warning', warning: 'info' };
    // Skip problems already explained by a field change above (e.g. noindex, status)
    const changed = new Set(changes.map(c => c.message.split(' changed')[0]));
    const explained = text =>
      (changed.has('Noindex') && /noindex/i.test(text)) ||
      (changed.has('Status') && /(not found|server error|client error|blocked|could not fetch)/i.test(text)) ||
      (changed.has('Canonical') && /canonical/i.test(text) && !/hreflang/i.test(text)) ||
      (changed.has('Title') && /<title>/.test(text)) ||
      (changed.has('H1') && /<h1>/.test(text));
    for (const text of now) {
      if (!previousProblems.has(text) && !explained(text)) changes.push({ severity: level[text.split(':')[0]] || 'info', message: `New problem – ${text}` });
    }
    for (const text of previousProblems) {
      if (!text.startsWith('info:') && !now.includes(text)) changes.push({ severity: 'info', message: `Fixed – ${text}` });
    }
  }

  return { json: { ...page, row, changes, previousRunId: lastRunId || null } };
});
