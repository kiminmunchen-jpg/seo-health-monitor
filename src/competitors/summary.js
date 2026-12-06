// Summary — a table per country, the notable changes, and the facts for the AI analyst.
const settings = $('Settings').first().json;
const { brands, changes, previousRun, rowsFromBigQuery, unmatchedAdvertisers } = $('Compare with last week').first().json;

const countries = [...new Set(brands.map(b => b.country))].sort();
// 1234567 -> "1.2M"
const short = n => n >= 1e9 ? (n / 1e9).toFixed(1) + 'B' : n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(0) + 'k' : String(n);
// With open-ended ads there is no upper bound: "shown 1.2M+"
const shown = b => b.openEnded ? `shown ${short(b.shownMin)}+ (${b.openEnded} ${b.openEnded === 1 ? 'ad has' : 'ads have'} no upper bound)`
  : b.shownMax ? `shown ${short(b.shownMin)}–${short(b.shownMax)}` : 'shown: no data';
const where = b => b.surfaces.slice(0, 3).map(x => `${x.name} ${x.ads}`).join(', ') || 'surface: no data';
const tables = countries.map(country => {
  const rows = brands.filter(b => b.country === country).sort((a, b) => b.activeAds - a.activeAds);
  return [`${country}:`, ...rows.map(b => `  ${b.brand.padEnd(12)} ${String(b.activeAds).padStart(5)} active, ${String(b.newAds).padStart(4)} new, ${shown(b)}` +
    `\n               formats: text ${b.textAds}, image ${b.imageAds}, video ${b.videoAds}; where: ${where(b)}`)].join('\n');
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
    .map(b => ({ brand: b.brand, active: b.activeAds, new: b.newAds,
      // With open-ended ads only the lower bound is real; the upper sum would leave those ads out
      shown_range: b.openEnded ? [b.shownMin, null] : [b.shownMin, b.shownMax],
      shown: shown(b).replace(/^shown /, ''),
      open_ended: b.openEnded || 0,
      text: b.textAds, image: b.imageAds, video: b.videoAds,
      surfaces: Object.fromEntries(b.surfaces.map(x => [x.name, x.ads])) }))])),
  notes: 'shown = the range to quote, already formatted (copy it as it is). shown_range = the same in plain numbers; null = no upper bound. ' +
    'shown_range = how often the active ads have been shown so far in that country (Google gives a range, not an exact number). ' +
    'An ad can run on several surfaces, so surface counts can add up to more than the active ads.',
};

return [{ json: {
  notify,
  changes: changes.length,
  report,
  headline: `📊 Competitor ads, last ${settings.lookbackDays} days: ${changes.length} notable ${changes.length === 1 ? 'change' : 'changes'}`,
  changeText: changeLines.join('\n'),
  facts, // the next node checks the AI's text against these
  prompt: 'Write the weekly competitor ad summary from these facts.\n\n' + JSON.stringify(facts, null, 2),
} }];
