// Hreflang targets — the alternate-language URLs listed on the key pages.
// Each one is fetched next, to check that it links back (a "return tag").
const settings = $('Settings').first().json;
const keyPages = new Set(settings.keyPages);
const pages = $('Check page').all().map(item => item.json);

if (!settings.checkHreflangReturnTags) return [{ json: { skip: true } }];

const targets = {}; // alternate URL -> pages that point to it
for (const page of pages) {
  if (!keyPages.has(page.url) || page.status !== 200) continue;
  for (const alt of page.hreflang || []) {
    if (alt.href.split('#')[0].replace(/\/$/, '') === page.url.replace(/\/$/, '')) continue; // the page itself
    targets[alt.href] = targets[alt.href] || [];
    targets[alt.href].push({ source: page.url, lang: alt.lang });
  }
}

const limited = Object.keys(targets).slice(0, settings.maxHreflangAlternates);
if (limited.length === 0) return [{ json: { skip: true } }];

return limited.map(url => ({ json: { url, referencedBy: targets[url], skip: false } }));
