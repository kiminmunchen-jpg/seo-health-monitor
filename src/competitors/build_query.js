// Build query — the SQL for Google's public Ads Transparency dataset in BigQuery.
// Per advertiser, country and ad format: ads shown in the last N days, how many are new, and how often
// they were shown (a range). Extra rows break the same numbers down by surface (Search, YouTube, ...).
const settings = $('Settings').first().json;

// Column names in bigquery-public-data.google_ads_transparency_center.creative_stats
// (checked against its INFORMATION_SCHEMA; dates are stored as text, e.g. "2026-11-30")
const COL = {
  advertiser: 'advertiser_disclosed_name',
  creative: 'creative_id',
  format: 'ad_format_type',
  regions: 'region_stats',                       // one entry per country the ad ran in
  region: 'region_code',
  firstShown: 'first_shown',
  lastShown: 'last_shown',
  shownMin: 'times_shown_lower_bound',           // how often the ad was shown in that country: a range
  shownMax: 'times_shown_upper_bound',
  surfaces: 'surface_serving_stats.surface_serving_stats', // per surface: Search, YouTube, ...
  surface: 'surface',
};
// Text → date, safely: takes the first 10 characters (YYYY-MM-DD); unreadable values become NULL instead of failing
const asDate = expr => `SAFE_CAST(SUBSTR(CAST(${expr} AS STRING), 1, 10) AS DATE)`;

const pattern = settings.brands.map(b => `(${b.pattern})`).join('|');
if (!/^[a-z0-9 ()|\-.\\^$]+$/i.test(pattern) || pattern.includes("'")) throw new Error('Brand patterns may only use letters, digits, spaces and ( ) | - . \\ ^ $');
const countries = settings.countries.filter(c => /^[A-Z]{2}$/.test(c)).map(c => `'${c}'`).join(', ');
const days = Math.max(1, Math.min(90, Number(settings.lookbackDays) || 7));
const since = `DATE_SUB(CURRENT_DATE(), INTERVAL ${days} DAY)`;
// The most-shown ads have an open-ended range: their upper bound is a huge placeholder number, and adding those up
// overflows. They are counted separately (open_ended) and left out of shown_max; sums use FLOAT64 so they can't overflow.
const OPEN = '1e12';
const lower = expr => `SUM(CAST(${expr} AS FLOAT64))`;
const upper = expr => `SUM(IF(CAST(${expr} AS FLOAT64) >= ${OPEN}, 0, CAST(${expr} AS FLOAT64)))`;
const open = expr => `COUNTIF(CAST(${expr} AS FLOAT64) >= ${OPEN})`;

const sql = `
WITH active AS (
  SELECT
    ${COL.advertiser} AS advertiser,
    r.${COL.region} AS country,
    ${COL.format} AS format,
    ${COL.creative} AS creative,
    ${asDate(`r.${COL.firstShown}`)} >= ${since} AS is_new,
    r.${COL.shownMin} AS shown_min,
    r.${COL.shownMax} AS shown_max,
    r.${COL.surfaces} AS surfaces
  FROM \`bigquery-public-data.google_ads_transparency_center.creative_stats\`,
    UNNEST(${COL.regions}) AS r
  WHERE REGEXP_CONTAINS(LOWER(${COL.advertiser}), r'${pattern}')
    AND r.${COL.region} IN (${countries})
    AND ${asDate(`r.${COL.lastShown}`)} >= ${since}
)
SELECT advertiser, country, format, 'ALL' AS surface,
  COUNT(DISTINCT creative) AS active_ads,
  COUNT(DISTINCT IF(is_new, creative, NULL)) AS new_ads,
  ${lower('shown_min')} AS shown_min,
  ${upper('shown_max')} AS shown_max,
  ${open('shown_max')} AS open_ended
FROM active
GROUP BY 1, 2, 3
UNION ALL
SELECT advertiser, country, format, s.${COL.surface} AS surface,
  COUNT(DISTINCT creative) AS active_ads,
  COUNT(DISTINCT IF(is_new, creative, NULL)) AS new_ads,
  ${lower(`s.${COL.shownMin}`)} AS shown_min,
  ${upper(`s.${COL.shownMax}`)} AS shown_max,
  ${open(`s.${COL.shownMax}`)} AS open_ended
FROM active, UNNEST(surfaces) AS s
GROUP BY 1, 2, 3, 4
`.trim();

return [{ json: { sql, projectId: settings.projectId } }];
