// Facts — the same numbers the dashboard shows, in a compact form for the SEO agent.
// @include lib/dashboard_data.js
const rows = name => { try { return $(name).all().map(i => i.json); } catch (e) { return []; } };
const sheet = rows('Read keyword sheet').filter(r => String(r.Keyword || '').trim());
const d = buildDashboardData({
  seo: rows('Load seo_checks'), markets: rows('Load market_watch'), ads: rows('Load competitor_ads'),
  serp: rows('Load serp_positions'), share: rows('Load serp_share'), actions: rows('Load action_items'),
  keywords: sheet, settings: { brand: 'SIXT', site: 'sixt.de' },
});
const us = d.brand;
const R = d.rankings;
const facts = {
  week: d.week,
  brand: us,
  site_health: d.health && { pages_checked: d.health.pages, pages_with_problems: d.health.withProblems, critical: d.health.critical,
    errors: d.health.errors, warnings: d.health.warnings, changes_since_last_run: d.health.changes,
    most_common_problem: d.health.topIssue, latest_changes: d.health.changeList },
  markets: { domains_checked: d.markets.length, problems: d.markets.filter(m => !m.ok).map(m => ({ domain: m.domain, problems: m.problems })) },
  rankings: R && { keywords_counted: R.keywords, not_counted_misread: R.notCounted, in_top_10: R.top10, in_top_3: R.top3,
    ai_overview_present: R.aiPresent, cited_in_ai_overview: R.aiCited,
    // City keywords are searched from that city; "only in Google's blocks" = not in the classic top 10 but shown
    // in the comparison carousel or map pack
    not_in_top_10: R.rows.filter(r => r.position === 0 && !r.blocks.length).map(r => r.keyword),
    only_in_google_blocks: R.rows.filter(r => r.position === 0 && r.blocks.length).map(r => ({ keyword: r.keyword, shown_in: r.blocks.join(' + ') })),
    not_cited_in_ai_overview: R.rows.filter(r => r.ai === 1).map(r => r.keyword),
    competitor_ahead: R.rows.filter(r => r.rival && (r.position === 0 || Number((r.rival.match(/#(\d+)/) || [])[1]) < r.position))
      .map(r => ({ keyword: r.keyword, [us]: r.position || 'not in top 10', best_competitor: r.rival })) },
  share_of_voice: d.sov && d.sov.brands.slice(0, 8).map(b => ({ brand: b.brand, share_percent: b.share, top3: b.top3, top10: b.top10 })),
  // Brand searches are never content gaps (older sheet rows may still say so)
  keywords: { total: d.keywords.total, groups: d.keywords.groups,
    content_gaps: sheet.filter(r => String(r['Content gap']).toLowerCase() === 'true' && r.Intent !== 'navigational').map(r => r.Keyword),
    known_limits: 'Keywords are matched to pages from the XML sitemaps only. Real landing pages can exist outside them (for example under /mietservice/), so a "content gap" or "only a help article" can also mean "page exists but is missing from the sitemap".',
    rows_to_review: sheet.filter(r => /review/i.test(r['Page check'] || '')).map(r => ({ keyword: r.Keyword, suggested_page: r['Suggested page'], check: r['Page check'] })),
    only_help_articles: [...new Set(sheet.filter(r => /help or guide article/i.test(r['Page check'] || '')).map(r => r.Cluster))] },
  competitor_ads: d.ads && d.ads.countries.slice(0, 3).map(c => ({ country: c.name, brands: c.rows.map(r => ({ brand: r.brand, active_ads: r.active, new_ads: r.fresh })) })),
  previous_actions: d.actions ? d.actions.items.map(a => a.title) : [],
};
return [{ json: { facts, prompt: `Write this week's SEO action list from these facts.\n\n${JSON.stringify(facts, null, 1)}` } }];
