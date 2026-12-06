// Compare with last run — what changed per market since the last saved check, plus problems that
// matter even without a change (a site blocked for Googlebot is critical every day until fixed).
const settings = $('Settings').first().json;
const current = $input.all().map(item => item.json);
const history = $('Load history').all().map(item => item.json)
  .filter(r => r.domain && r.run_id && r.run_id !== 'example' && r.run_id !== settings.runId);

// Last saved row per domain
const last = {};
for (const row of history) {
  if (!last[row.domain] || row.run_id > last[row.domain].run_id) last[row.domain] = row;
}

const lines = text => new Set(String(text || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean));

return current.map(now => {
  const before = last[now.domain];
  const changes = [];
  const state = [];
  const add = (list, severity, message) => list.push({ severity, message });

  // Problems right now
  if (now.robotsStatus === null) add(state, 'critical', `robots.txt could not be fetched (${now.robotsError})`);
  else if (now.robotsStatus >= 500 || now.robotsStatus === 429) add(state, 'critical', `robots.txt returns ${now.robotsStatus}: Google treats the whole site as blocked until it recovers`);
  else if (now.robotsStatus >= 400) add(state, 'warning', `robots.txt returns ${now.robotsStatus}: Google treats this as "crawl everything"`);
  if (now.blocksAll) add(state, 'critical', 'robots.txt blocks Googlebot from the whole site (Disallow: /)');
  if (now.robotsStatus === 200 && now.sitemapCount === 0) add(state, 'info', 'robots.txt lists no sitemap');
  if (now.sitemapUrl && now.sitemapStatus !== 200) add(state, 'warning', `Sitemap ${now.sitemapUrl} returns ${now.sitemapStatus ?? 'no response'}`);

  // Changes since the last check
  if (before) {
    if (Number(before.robots_status) !== now.robotsStatus) {
      const severity = now.robotsStatus === 200 ? 'info'
        : now.robotsStatus >= 500 || now.robotsStatus === null ? 'critical' : 'warning';
      add(changes, severity, `robots.txt status changed: ${before.robots_status} → ${now.robotsStatus ?? 'no response'}` +
        (now.robotsStatus === 200 ? ' (recovered)' : ''));
    }
    if (String(before.blocks_all) !== String(now.blocksAll) && now.blocksAll) {
      add(changes, 'critical', 'robots.txt now blocks Googlebot from the whole site');
    }
    if (before.robots_hash && now.robotsHash && before.robots_hash !== now.robotsHash) {
      const old = lines(before.robots_text);
      const fresh = lines(now.robotsText);
      const added = [...fresh].filter(l => !old.has(l));
      const removed = [...old].filter(l => !fresh.has(l));
      const touchesRules = [...added, ...removed].some(l => /^(dis)?allow\s*:/i.test(l));
      const shown = [...added.map(l => `+ ${l}`), ...removed.map(l => `- ${l}`)];
      add(changes, touchesRules ? 'warning' : 'info',
        `robots.txt changed (${added.length} lines added, ${removed.length} removed)` +
        (shown.length ? ':\n      ' + shown.slice(0, 8).join('\n      ') + (shown.length > 8 ? `\n      … ${shown.length - 8} more` : '') : ''));
    }
    if ((before.sitemap_url || '') !== now.sitemapUrl) {
      add(changes, 'warning', `Sitemap in robots.txt changed: ${before.sitemap_url || '(none)'} → ${now.sitemapUrl || '(none)'}`);
    }
    if (Number(before.sitemap_status) === 200 && now.sitemapUrl && now.sitemapStatus !== 200) {
      add(changes, 'critical', `Sitemap stopped working: now returns ${now.sitemapStatus ?? 'no response'}`);
    }
    const prev = Number(before.sitemap_entries);
    if (prev > 0 && now.sitemapEntries !== null && now.sitemapUrl === before.sitemap_url) {
      const drop = (prev - now.sitemapEntries) / prev;
      if (drop > 0.5) add(changes, 'critical', `Sitemap entries fell from ${prev} to ${now.sitemapEntries}`);
      else if (drop > 0.2) add(changes, 'warning', `Sitemap entries fell from ${prev} to ${now.sitemapEntries}`);
      else if (drop < -0.5) add(changes, 'info', `Sitemap entries rose from ${prev} to ${now.sitemapEntries}`);
    }
  }

  return { json: { ...now, firstCheck: !before, previousCheck: before ? before.run_id : null, changes, state } };
});
