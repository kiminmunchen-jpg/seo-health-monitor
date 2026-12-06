// Gather evidence — picks the critical changes the investigator should look at.
// Outputs one item per page to re-fetch, or one item with investigate=false when there is nothing critical
// (for example when notifyOn is 'always' and the run was quiet).
const MAX_PAGES = 3;
const pages = $('Find changes').all().map(item => item.json);

const critical = pages
  .filter(page => (page.changes || []).some(change => change.severity === 'critical'))
  .slice(0, MAX_PAGES);

if (critical.length === 0) return [{ json: { investigate: false } }];

return critical.map(page => ({ json: { investigate: true, url: page.url } }));
