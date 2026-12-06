// Build query — the SQL for Google's public Ads Transparency dataset in BigQuery.
// Counts, per advertiser, country and ad format: ads shown in the last N days, and how many of them are new.
const settings = $('Settings').first().json;

// Column names in bigquery-public-data.google_ads_transparency_center.creative_stats
const COL = {
  advertiser: 'advertiser_disclosed_name',
  creative: 'creative_id',
  format: 'ad_format_type',
  regions: 'region_stats',      // one entry per country the ad ran in
  region: 'region_code',
  firstShown: 'first_shown',  // stored as text, e.g. "2026-11-30": converted with SAFE_CAST below
  lastShown: 'last_shown',
};
// Text → date, safely: takes the first 10 characters (YYYY-MM-DD); unreadable values become NULL instead of failing
const asDate = column => `SAFE_CAST(SUBSTR(CAST(r.${column} AS STRING), 1, 10) AS DATE)`;

const pattern = settings.brands.map(b => `(${b.pattern})`).join('|');
if (!/^[a-z0-9 ()|\-.\\^$]+$/i.test(pattern) || pattern.includes("'")) throw new Error('Brand patterns may only use letters, digits, spaces and ( ) | - . \\ ^ $');
const countries = settings.countries.filter(c => /^[A-Z]{2}$/.test(c)).map(c => `'${c}'`).join(', ');
const days = Math.max(1, Math.min(90, Number(settings.lookbackDays) || 7));

const sql = `
SELECT
  ${COL.advertiser} AS advertiser,
  r.${COL.region} AS country,
  ${COL.format} AS format,
  COUNT(DISTINCT ${COL.creative}) AS active_ads,
  COUNT(DISTINCT IF(${asDate(COL.firstShown)} >= DATE_SUB(CURRENT_DATE(), INTERVAL ${days} DAY), ${COL.creative}, NULL)) AS new_ads
FROM \`bigquery-public-data.google_ads_transparency_center.creative_stats\`,
  UNNEST(${COL.regions}) AS r
WHERE REGEXP_CONTAINS(LOWER(${COL.advertiser}), r'${pattern}')
  AND r.${COL.region} IN (${countries})
  AND ${asDate(COL.lastShown)} >= DATE_SUB(CURRENT_DATE(), INTERVAL ${days} DAY)
GROUP BY 1, 2, 3
`.trim();

return [{ json: { sql, projectId: settings.projectId } }];
