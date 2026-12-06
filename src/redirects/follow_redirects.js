// Follow redirects — walks every redirect hop by hand (one request per hop, never auto-following),
// so chains, temporary redirects and loops are visible. Politely: one request at a time.
// @include lib/web.js
const MAX_HOPS = 10;
const PAUSE_MS = 300; // pause between requests, to be polite
const { rows, inputProblems } = $input.first().json;

const results = [];
for (const row of rows) {
  const hops = [];
  let url = row.old;
  let loop = false;
  let finalPage = null;

  for (let i = 0; i <= MAX_HOPS; i++) {
    const res = await fetchUrl(this.helpers, url, { followRedirects: false });
    await sleep(PAUSE_MS);
    hops.push({ url, status: res.status, error: res.error || null });

    const isRedirect = res.status >= 300 && res.status < 400 && res.headers.location;
    if (!isRedirect) {
      // Final stop: keep only what the checks need, not the whole page
      const robotsMeta = tags(res.body, 'meta')
        .filter(m => ['robots', 'googlebot'].includes((m.name || '').toLowerCase()))
        .map(m => (m.content || '').toLowerCase()).join(',');
      const canonicalTag = tags(res.body, 'link').find(l => (l.rel || '').toLowerCase() === 'canonical' && l.href);
      finalPage = {
        url,
        status: res.status,
        error: res.error || null,
        noindex: robotsMeta.includes('noindex') || (res.headers['x-robots-tag'] || '').toLowerCase().includes('noindex'),
        canonical: canonicalTag ? resolve(canonicalTag.href, url) : null,
      };
      break;
    }
    const next = resolve(res.headers.location, url);
    if (hops.some(h => normalise(h.url) === normalise(next))) {
      hops.push({ url: next, status: 'loop' });
      loop = true;
      break;
    }
    url = next;
  }

  results.push({ ...row, hops, loop, finalPage, tooManyHops: !loop && !finalPage });
}

return [{ json: { results, inputProblems } }];
