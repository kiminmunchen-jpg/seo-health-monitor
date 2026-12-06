// Prepare rows — exactly the columns of the market_watch data table.
const settings = $('Settings').first().json;
return $input.all().map(({ json: m }) => ({
  json: {
    run_id: settings.runId,
    checked_at: m.checkedAt,
    domain: m.domain,
    robots_status: m.robotsStatus,
    robots_hash: m.robotsHash,
    robots_text: m.robotsText,
    blocks_all: m.blocksAll,
    sitemap_url: m.sitemapUrl,
    sitemap_status: m.sitemapStatus,
    sitemap_entries: m.sitemapEntries,
    sitemap_is_index: m.sitemapIsIndex,
  },
}));
