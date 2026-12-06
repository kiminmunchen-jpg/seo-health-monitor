// Prepare rows — exactly the columns of the seo_checks data table, nothing else.
const settings = $('Settings').first().json;

return $input.all().map(item => {
  const page = item.json;
  return {
    json: {
      run_id: settings.runId,
      checked_at: page.checkedAt,
      url: page.url,
      ...page.row,
      issues: page.issues.map(i => `${i.severity}: ${i.message}`).join(' | '),
      issue_count: page.issueCount,
    },
  };
});
