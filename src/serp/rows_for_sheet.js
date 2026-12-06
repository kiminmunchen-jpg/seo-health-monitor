// Rows for the sheet — the ranking columns of the Keywords tab, matched on "Keyword".
const settings = $('Settings').first().json;
const { results } = $input.first().json;
const checkedAt = new Date().toISOString().slice(0, 16).replace('T', ' ');
const us = settings.ourBrand;

return results.map(r => ({ json: r.suspicious ? {
  Keyword: r.keyword,
  [`${us} position`]: 'not counted (page misread)',
  [`${us} ranking page`]: '', 'Ranks suggested page?': '', 'Best competitor': '', 'Ads on page': '', 'AI Overview': '',
  'SERP checked (UTC)': checkedAt,
} : {
  Keyword: r.keyword,
  [`${us} position`]: r.ourPosition || 'not in top 10',
  [`${us} ranking page`]: r.ourUrl,
  'Ranks suggested page?': r.matchesSuggestion,
  'Best competitor': r.rivalBrand ? `${r.rivalBrand} #${r.rivalPosition}` : '',
  'Ads on page': r.ads.join(', '),
  'AI Overview': !r.aiOverview ? 'no' : r.oursCited ? `yes, ${us} cited` : `yes, ${us} not cited`,
  'SERP checked (UTC)': checkedAt,
} }));
