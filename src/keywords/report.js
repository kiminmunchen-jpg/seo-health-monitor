// Write report — a readable summary, shown on the form's last page and in n8n.
const first = $('Prepare keywords').first().json;
const { clusters, problems, pagesChecked } = $('Match pages').first().json;

const byIntent = {};
for (const c of clusters) byIntent[c.intent] = (byIntent[c.intent] || 0) + c.keywords.length;
const gaps = clusters.filter(c => c.gap);

const lines = clusters.map(c =>
  `• ${c.name} (${c.intent}, ${c.keywords.length} ${c.keywords.length === 1 ? 'keyword' : 'keywords'})` +
  (c.reason ? `\n    why ${c.intent}: ${c.reason}` : '') +
  `\n    ${c.keywords.slice(0, 6).join(', ')}${c.keywords.length > 6 ? ', …' : ''}` +
  (c.name === 'unclustered' ? '' : `\n    → ${c.suggestedPage ? `${c.suggestedPage} (match ${c.matchScore}) – ` : ''}${c.pageCheck}`));
const review = clusters.filter(c => /Weak|Only a help/.test(c.pageCheck || ''));

const report = [
  `Keyword clustering – market: ${first.market}`,
  `${first.totalKeywords} keywords in ${clusters.length} groups${first.dropped ? ` (${first.dropped} more were over the limit and skipped)` : ''}`,
  `Intent: ${Object.entries(byIntent).map(([k, v]) => `${k} ${v}`).join(', ')}`,
  `Pages compared: ${pagesChecked} from ${first.pagesSource}`,
  `Possible content gaps: ${gaps.length}${gaps.length ? ' – ' + gaps.map(g => g.name).join('; ') : ''}`,
  `To review: ${review.length}${review.length ? ' – ' + review.map(g => g.name).join('; ') : ''}`,
  ...(problems.length ? ['', 'Notes:', ...problems.slice(0, 10).map(p => `- ${p}`)] : []),
  '', ...lines,
].join('\n');

return [{ json: { report, groups: clusters.length, contentGaps: gaps.length } }];
