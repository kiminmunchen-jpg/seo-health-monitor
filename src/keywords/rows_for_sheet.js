// Rows for the sheet — the results for each keyword, with the sheet's column names, matched on "Keyword".
// Keywords the AI couldn't place stay empty, so the next run tries them again.
const { sheetRows } = $('Pick new keywords').first().json;
const { clusters } = $input.first().json;
const clusteredAt = new Date().toISOString().slice(0, 16).replace('T', ' ');

const byKeyword = {};
for (const c of clusters) for (const k of c.keywords) byKeyword[k] = c;

return sheetRows
  .filter(r => byKeyword[r.normalised] && byKeyword[r.normalised].name !== 'unclustered')
  .map(r => {
    const c = byKeyword[r.normalised];
    return { json: {
      Keyword: r.original,
      Cluster: c.name,
      Intent: c.intent,
      'Intent reason': c.reason || '',
      'Suggested page': c.suggestedPage || '',
      'Match score': c.matchScore,
      'Content gap': c.gap ? 'TRUE' : 'FALSE',
      'Page check': c.pageCheck || '',
      'Clustered at (UTC)': clusteredAt,
    } };
  });
