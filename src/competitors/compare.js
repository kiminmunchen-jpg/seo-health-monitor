// Compare with last week — notable moves per brand and country, decided by fixed thresholds
// (so the AI summary only explains changes; it doesn't decide what counts as one).
const SPIKE_MIN_NEW = 10;   // at least this many new ads ...
const SPIKE_FACTOR = 2;     // ... and twice as many as last week
const SHIFT_MIN_ADS = 10;   // active ads changed by at least this many ...
const SHIFT_SHARE = 0.3;    // ... and by at least 30%
const REACH_MIN = 100000;   // times shown (lower bound) changed by at least this many ...
const REACH_FACTOR = 2;     // ... and doubled or halved
const SURFACE_MIN_ADS = 5;  // a surface counts as "used" from this many ads
const settings = $('Settings').first().json;
const { brands, rowsFromBigQuery, unmatchedAdvertisers } = $input.first().json;
const history = $('Load history').all().map(item => item.json)
  .filter(r => r.brand && r.run_id && r.run_id !== 'example' && r.run_id !== settings.runId);

const lastRun = history.reduce((max, r) => (r.run_id > max ? r.run_id : max), '');
const previous = {};
for (const r of history.filter(r => r.run_id === lastRun)) previous[`${r.brand}|${r.country}`] = r;

const now = {};
for (const b of brands) now[`${b.brand}|${b.country}`] = b;

// Surfaces are saved as text: "Search:120|YouTube:30"
const surfaceMap = list => Object.fromEntries((list || []).map(x => [x.name, x.ads]));
const parseSurfaces = text => Object.fromEntries(String(text || '').split('|').filter(Boolean)
  .map(part => { const [name, ads] = part.split(':'); return [name, Number(ads) || 0]; }));

const changes = [];
for (const key of new Set([...Object.keys(now), ...Object.keys(previous)])) {
  const [brand, country] = key.split('|');
  const cur = now[key];
  const prev = previous[key];
  const curActive = cur ? cur.activeAds : 0;
  const prevActive = prev ? Number(prev.active_ads) : 0;
  if (!lastRun) continue;
  if (!prev && curActive > 0) changes.push({ brand, country, kind: 'started', message: `${brand} started advertising in ${country} (${curActive} active ads)` });
  else if (prev && prevActive > 0 && curActive === 0) changes.push({ brand, country, kind: 'stopped', message: `${brand} stopped advertising in ${country} (had ${prevActive} active ads)` });
  else if (prev) {
    const diff = curActive - prevActive;
    if (Math.abs(diff) >= SHIFT_MIN_ADS && Math.abs(diff) / Math.max(1, prevActive) >= SHIFT_SHARE) {
      changes.push({ brand, country, kind: diff > 0 ? 'up' : 'down',
        message: `${brand} in ${country}: active ads ${diff > 0 ? 'up' : 'down'} from ${prevActive} to ${curActive}` });
    }
    // Reach: how often the active ads were shown (lower bound of Google's range)
    const prevShown = Number(prev.shown_min) || 0;
    const curShown = cur ? cur.shownMin : 0;
    if (Math.abs(curShown - prevShown) >= REACH_MIN && (curShown >= REACH_FACTOR * prevShown || curShown * REACH_FACTOR <= prevShown)) {
      changes.push({ brand, country, kind: curShown > prevShown ? 'reach up' : 'reach down',
        message: `${brand} in ${country}: ads shown at least ${curShown.toLocaleString('en')} times (was ${prevShown.toLocaleString('en')})` });
    }
    // Surfaces: started or stopped using Search, YouTube, Shopping, ...
    const before = parseSurfaces(prev.surfaces);
    const after = surfaceMap(cur && cur.surfaces);
    for (const name of new Set([...Object.keys(before), ...Object.keys(after)])) {
      const a = before[name] || 0;
      const b = after[name] || 0;
      if (a < SURFACE_MIN_ADS && b >= SURFACE_MIN_ADS) changes.push({ brand, country, kind: 'new surface', message: `${brand} in ${country}: started on ${name} (${b} ads)` });
      if (a >= SURFACE_MIN_ADS && b === 0) changes.push({ brand, country, kind: 'surface stopped', message: `${brand} in ${country}: no longer on ${name} (had ${a} ads)` });
    }
    const prevNew = Number(prev.new_ads) || 0;
    if (cur && cur.newAds >= SPIKE_MIN_NEW && cur.newAds >= SPIKE_FACTOR * Math.max(1, prevNew)) {
      changes.push({ brand, country, kind: 'new-ads spike', message: `${brand} in ${country}: ${cur.newAds} new ads this period (last period ${prevNew})` });
    }
  }
}

return [{ json: { brands, changes, previousRun: lastRun || null, rowsFromBigQuery, unmatchedAdvertisers } }];
