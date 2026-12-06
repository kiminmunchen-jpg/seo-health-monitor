// Summary — a table per country, the notable changes, and the facts for the AI analyst.
const settings = $('Settings').first().json;
const { brands, changes, previousRun, rowsFromBigQuery, unmatchedAdvertisers } = $('Compare with last week').first().json;

const countries = [...new Set(brands.map(b => b.country))].sort();
const tables = countries.map(country => {
  const rows = brands.filter(b => b.country === country).sort((a, b) => b.activeAds - a.activeAds);
  return [`${country}:`, ...rows.map(b => `  ${b.brand.padEnd(12)} ${String(b.activeAds).padStart(5)} active, ${String(b.newAds).padStart(4)} new` +
    `  (text ${b.textAds}, image ${b.imageAds}, video ${b.videoAds})`)].join('\n');
});

const changeLines = !previousRun
  ? ['First run: baseline saved, changes will be reported from the next run.']
  : changes.length ? changes.map(c => `• ${c.message}`) : [`No notable changes since ${previousRun.slice(0, 10)}.`];

const report = [
  `Competitor ads – last ${settings.lookbackDays} days, Google Ads Transparency (EEA + Turkey)`,
  `${brands.length} brand/country combinations from ${rowsFromBigQuery} rows`,
  '', 'CHANGES', ...changeLines, '', 'BY COUNTRY', ...tables,
  ...(unmatchedAdvertisers.length ? ['', `Advertiser names that matched the search but no brand: ${unmatchedAdvertisers.slice(0, 10).join(', ')}`] : []),
].join('\n');

const notify = settings.notifyOn === 'always' || (settings.notifyOn === 'changes' && changes.length > 0);

// Facts for the AI: only numbers the workflow measured
const facts = {
  period_days: settings.lookbackDays,
  previous_run: previousRun,
  notable_changes: changes.map(c => c.message),
  by_country: Object.fromEntries(countries.map(c => [c, brands.filter(b => b.country === c)
    .map(b => ({ brand: b.brand, active: b.activeAds, new: b.newAds, text: b.textAds, image: b.imageAds, video: b.videoAds }))])),
};

return [{ json: {
  notify,
  changes: changes.length,
  report,
  headline: `📊 Competitor ads, last ${settings.lookbackDays} days: ${changes.length} notable ${changes.length === 1 ? 'change' : 'changes'}`,
  changeText: changeLines.join('\n'),
  prompt: 'Write the weekly competitor ad summary from these facts.\n\n' + JSON.stringify(facts, null, 2),
} }];
