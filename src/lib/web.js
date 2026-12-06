// ---- Shared helpers (copied into each Code node at build time; n8n Code nodes can't import files) ----
// The n8n Code sandbox has no URL class, so URLs are handled with small string helpers.

const USER_AGENT = 'SEO-Health-Monitor/0.5 (+https://github.com/kiminmunchen-jpg/seo-health-monitor)';

// origin("https://www.sixt.de/a/b?x=1") -> "https://www.sixt.de"
function origin(url) {
  const match = String(url).match(/^(https?:\/\/[^\/?#]+)/i);
  return match ? match[1].toLowerCase() : '';
}

// Turn a link (absolute, //host, /path or relative) into a full URL
function resolve(href, base) {
  href = String(href).trim().split('#')[0];
  if (/^https?:\/\//i.test(href)) return href;
  if (href.startsWith('//')) return base.split(':')[0] + ':' + href;
  if (href.startsWith('/')) return origin(base) + href;
  return base.split('#')[0].split('?')[0].replace(/[^\/]*$/, '') + href;
}

// Comparable form: lowercase scheme and host, no #fragment, no trailing slash difference
function normalise(url) {
  const full = String(url).trim().split('#')[0];
  const host = origin(full);
  return (host + (host ? full.slice(host.length) : full)).replace(/\/$/, '');
}

// All attributes of one HTML tag, e.g. <meta name="robots" content="noindex">
function attributes(tag) {
  const attrs = {};
  const pattern = /([a-zA-Z:-]+)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/g;
  let match;
  while ((match = pattern.exec(tag)) !== null) attrs[match[1].toLowerCase()] = (match[3] ?? match[4] ?? match[5] ?? '').trim();
  return attrs;
}
const tags = (html, name) => (String(html).match(new RegExp(`<${name}\\b[^>]*>`, 'gi')) || []).map(attributes);

// Lowercase header names, values as text
const lowerHeaders = headers => Object.fromEntries(Object.entries(headers || {}).map(([k, v]) => [k.toLowerCase(), String(v)]));

// Pause between requests (skipped if the sandbox has no timer)
const sleep = ms => (typeof setTimeout === 'function' ? new Promise(done => setTimeout(done, ms)) : Promise.resolve());

// Short fingerprint of a text (FNV-1a), to notice when a file changed
function fingerprint(text) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

// One GET request through n8n's own HTTP helper. Never throws: errors come back as { error }.
// followRedirects false = report a 301 as a 301 instead of silently following it.
async function fetchUrl(helpers, url, { followRedirects = true, timeout = 15000 } = {}) {
  try {
    const res = await helpers.httpRequest({
      method: 'GET',
      url,
      headers: { 'User-Agent': USER_AGENT },
      returnFullResponse: true,
      ignoreHttpStatusErrors: true,
      disableFollowRedirect: !followRedirects,
      timeout,
      json: false,
    });
    const body = typeof res.body === 'string' ? res.body : (res.body == null ? '' : String(res.body));
    return { status: Number(res.statusCode), headers: lowerHeaders(res.headers), body };
  } catch (e) {
    return { status: null, headers: {}, body: '', error: e.message || String(e) };
  }
}
// ---- end of shared helpers ----
