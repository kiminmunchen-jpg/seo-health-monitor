// Check hreflang — for every alternate fetched, check that it works and links back.
// Input: one fetched response per item of "Hreflang targets", in the same order.
// Output: one item with the problems found, grouped by the key page they belong to.
const targets = $('Hreflang targets').all().map(item => item.json);
const responses = $input.all().map(item => item.json);

// Same small HTML and URL helpers as in "Check page" (each Code node is self-contained)
function attributes(tag) {
  const attrs = {};
  const pattern = /([a-zA-Z:-]+)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/g;
  let match;
  while ((match = pattern.exec(tag)) !== null) attrs[match[1].toLowerCase()] = (match[3] ?? match[4] ?? match[5] ?? '').trim();
  return attrs;
}
const tags = (html, name) => (html.match(new RegExp(`<${name}\\b[^>]*>`, 'gi')) || []).map(attributes);
function origin(url) {
  const match = String(url).match(/^(https?:\/\/[^\/?#]+)/i);
  return match ? match[1].toLowerCase() : '';
}
function resolve(href, base) {
  href = String(href).trim().split('#')[0];
  if (/^https?:\/\//i.test(href)) return href;
  if (href.startsWith('//')) return base.split(':')[0] + ':' + href;
  if (href.startsWith('/')) return origin(base) + href;
  return base.split('#')[0].split('?')[0].replace(/[^\/]*$/, '') + href;
}
function normalise(url) {
  const full = String(url).split('#')[0];
  const host = origin(full);
  return (host + (host ? full.slice(host.length) : full)).replace(/\/$/, '');
}

const bySource = {};
const add = (source, severity, message) => (bySource[source] = bySource[source] || []).push({ severity, message });

targets.forEach((target, i) => {
  const res = responses[i] || {};
  for (const { source, lang } of target.referencedBy) {
    const label = `hreflang ${lang} → ${target.url}`;
    if (res.error || res.statusCode === undefined) {
      add(source, 'warning', `${label}: could not fetch (${res.error?.message || 'no response'})`);
      continue;
    }
    const status = Number(res.statusCode);
    if (status !== 200) {
      const headers = Object.fromEntries(Object.entries(res.headers || {}).map(([k, v]) => [k.toLowerCase(), String(v)]));
      const redirectInfo = status >= 300 && status < 400 && headers['location'] ? ` → ${resolve(headers['location'], target.url)}` : '';
      add(source, 'error', `${label} returns ${status}${redirectInfo}; hreflang must point to the final page, which should return 200`);
      continue;
    }
    const html = typeof res.body === 'string' ? res.body : (typeof res.data === 'string' ? res.data : '');
    const links = tags(html, 'link');
    const backLinks = links
      .filter(l => (l.rel || '').toLowerCase() === 'alternate' && l.hreflang && l.href)
      .map(l => normalise(resolve(l.href, target.url)));
    if (!backLinks.includes(normalise(source))) {
      add(source, 'error', `${label} has no return tag: it doesn't link back to this page`);
    }
    const canonicalTag = links.find(l => (l.rel || '').toLowerCase() === 'canonical' && l.href);
    if (canonicalTag && normalise(resolve(canonicalTag.href, target.url)) !== normalise(target.url)) {
      add(source, 'warning', `${label} has a canonical to another URL, so Google may ignore this alternate`);
    }
  }
});

return [{ json: { alternatesChecked: targets.length, bySource } }];
