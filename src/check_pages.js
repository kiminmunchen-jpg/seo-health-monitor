// Check page — runs once for all items.
// Input: one item per URL from the "Fetch page" HTTP Request node
// (full response: statusCode, headers, body), in the same order as "Pages to check".
// Output: one item per URL with the SEO checks and a list of issues.

const responses = $input.all();
const sources = $('Pages to check').all().map(item => item.json);
const urls = sources.map(item => item.url);
const checkedAt = new Date().toISOString();

// Read all attributes of one HTML tag into an object, e.g. <meta name="robots" content="noindex">
function attributes(tag) {
  const attrs = {};
  const pattern = /([a-zA-Z:-]+)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/g;
  let match;
  while ((match = pattern.exec(tag)) !== null) {
    attrs[match[1].toLowerCase()] = (match[3] ?? match[4] ?? match[5] ?? '').trim();
  }
  return attrs;
}

// All tags of one type, e.g. every <meta ...> or <link ...> in the page
function tags(html, name) {
  return (html.match(new RegExp(`<${name}\\b[^>]*>`, 'gi')) || []).map(attributes);
}

function textOf(html, name) {
  const match = html.match(new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`, 'i'));
  if (!match) return null;
  return match[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

// The n8n Code sandbox has no URL class, so we resolve and compare URLs ourselves.
// origin("https://www.sixt.de/a/b?x=1") -> "https://www.sixt.de"
function origin(url) {
  const match = String(url).match(/^(https?:\/\/[^\/?#]+)/i);
  return match ? match[1].toLowerCase() : '';
}

// Turn a link from the page (absolute, //host, /path or relative) into a full URL
function resolve(href, base) {
  href = String(href).trim().split('#')[0];
  if (/^https?:\/\//i.test(href)) return href;
  if (href.startsWith('//')) return base.split(':')[0] + ':' + href;
  if (href.startsWith('/')) return origin(base) + href;
  const folder = base.split('#')[0].split('?')[0].replace(/[^\/]*$/, '');
  return folder + href;
}

// Make URLs comparable: lowercase scheme and host, no #fragment, no trailing slash difference
function normalise(url) {
  const full = String(url).split('#')[0];
  const host = origin(full);
  const rest = host ? full.slice(host.length) : full;
  return (host + rest).replace(/\/$/, '');
}

const results = responses.map((response, i) => {
  const url = urls[i];
  const res = response.json;
  const issues = [];
  const add = (severity, message) => issues.push({ severity, message });

  // Network errors (DNS, timeout) arrive as an error object instead of a response
  if (res.error || res.statusCode === undefined) {
    add('critical', `Could not fetch page: ${res.error?.message || res.error || 'no response'}`);
    return { json: { url, checkedAt, status: null, issues, issueCount: issues.length } };
  }

  const status = Number(res.statusCode);
  const headers = Object.fromEntries(
    Object.entries(res.headers || {}).map(([k, v]) => [k.toLowerCase(), String(v)])
  );
  const html = typeof res.body === 'string' ? res.body : (typeof res.data === 'string' ? res.data : '');

  // 1. Status code
  let redirectTo = null;
  if (status >= 500) add('critical', `Server error ${status}`);
  else if (status === 404 || status === 410) add('error', `Page not found (${status})`);
  else if (status === 403 || status === 429) add('warning', `Blocked or rate-limited (${status}) – bot protection may be stopping the check`);
  else if (status >= 400) add('error', `Client error ${status}`);
  else if (status >= 300) {
    redirectTo = headers['location'] ? resolve(headers['location'], url) : null;
    const permanent = status === 301 || status === 308;
    add('info', `${permanent ? 'Permanent' : 'Temporary'} redirect (${status}) to ${redirectTo || 'unknown location'}`);
  }

  // The remaining checks only make sense for a page that loaded
  let noindex = false;
  let noindexSource = null;
  let canonical = null;
  let title = null;
  let h1 = null;
  let hreflang = [];

  if (status === 200) {
    // 2. noindex: meta robots tag or X-Robots-Tag header
    const robotsMeta = tags(html, 'meta')
      .filter(m => ['robots', 'googlebot'].includes((m.name || '').toLowerCase()))
      .map(m => (m.content || '').toLowerCase());
    const robotsHeader = (headers['x-robots-tag'] || '').toLowerCase();
    if (robotsMeta.some(c => c.includes('noindex'))) { noindex = true; noindexSource = 'meta robots'; }
    if (robotsHeader.includes('noindex')) { noindex = true; noindexSource = noindexSource ? 'meta robots + X-Robots-Tag' : 'X-Robots-Tag header'; }
    if (noindex) add('critical', `Page is set to noindex (${noindexSource})`);

    // 3. Canonical
    const links = tags(html, 'link');
    const canonicals = links.filter(l => (l.rel || '').toLowerCase() === 'canonical' && l.href);
    if (canonicals.length === 0) add('warning', 'No canonical tag');
    else {
      canonical = resolve(canonicals[0].href, url);
      if (canonicals.length > 1) add('warning', `${canonicals.length} canonical tags (should be one)`);
      if (normalise(canonical) !== normalise(url)) {
        // A sitemap should only list canonical URLs, so for sitemap pages this is a conflicting signal
        if (sources[i]?.source === 'sitemap sample') add('warning', `Listed in the sitemap, but the canonical points to another URL: ${canonical}`);
        else add('info', `Canonical points to another URL: ${canonical}`);
      }
    }

    // 4. Title and H1
    title = textOf(html, 'title');
    h1 = textOf(html, 'h1');
    if (!title) add('warning', 'Missing <title>');
    if (!h1) add('warning', 'Missing <h1> in the HTML (it may be added later by JavaScript)');

    // 5. Hreflang alternates (validated across pages in the next step)
    hreflang = links
      .filter(l => (l.rel || '').toLowerCase() === 'alternate' && l.hreflang && l.href)
      .map(l => ({ lang: l.hreflang, href: resolve(l.href, url) }));
    if (hreflang.length > 0 && !hreflang.some(h => normalise(h.href) === normalise(canonical || url))) {
      add('warning', 'Hreflang set does not include this page itself (missing self-reference)');
    }
    // Codes: language (ISO 639-1), optional script, optional region (ISO 3166-1), or x-default
    const validCode = /^(x-default|[a-z]{2,3}(-[a-z]{4})?(-([a-z]{2}|\d{3}))?)$/i;
    for (const h of hreflang) {
      if (!validCode.test(h.lang)) add('error', `Invalid hreflang code "${h.lang}"`);
      else if (/-uk$/i.test(h.lang)) add('error', `Invalid hreflang region "${h.lang}" (the UK is GB, e.g. en-GB)`);
    }
    const seen = {};
    for (const h of hreflang) {
      const code = h.lang.toLowerCase();
      if (seen[code] && normalise(seen[code]) !== normalise(h.href)) add('warning', `Hreflang "${h.lang}" points to two different URLs`);
      seen[code] = h.href;
    }
  }

  return {
    json: {
      url,
      checkedAt,
      status,
      redirectTo,
      noindex,
      canonical,
      title,
      h1,
      hreflangCount: hreflang.length,
      hreflang,
      issues,
      issueCount: issues.filter(x => x.severity !== 'info').length,
    },
  };
});

return results;
