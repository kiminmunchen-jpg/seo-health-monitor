// Match pages — finds the best existing page for each cluster by comparing the cluster's most
// distinctive words with the words in each URL. Plain rules, so every suggestion can be explained.
// No good match means a possible content gap.
const MIN_SCORE = 0.5;
const first = $('Prepare keywords').first().json;
const pages = first.pages || [];
const { clusters, problems } = $input.first().json;

const STOP = new Set(['in', 'im', 'am', 'an', 'ab', 'bei', 'der', 'die', 'das', 'den', 'dem', 'des', 'und', 'mit', 'von', 'vom',
  'zu', 'zum', 'zur', 'für', 'fuer', 'auf', 'ohne', 'was', 'wie', 'ein', 'eine', 'einen', 'the', 'a', 'an', 'for', 'and', 'of',
  'to', 'at', 'near', 'with', 'without', 'is', 'what', 'how', 'my', 'me', 'de', 'la', 'le', 'et', 'en']);
const fold = s => s.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
  .normalize('NFD').replace(/[̀-ͯ]/g, '');
const words = s => fold(s).split(/[^a-z0-9]+/).filter(w => w.length > 1 && !STOP.has(w));
const urlWords = url => words(String(url).replace(/^https?:\/\/[^\/]+/i, '').replace(/[?#].*$/, ''));

// A URL word matches a keyword word if equal, or if one contains the other (German compounds: mietwagen / mietwagenleitfaden)
const matches = (kw, uw) => kw === uw || (kw.length >= 5 && uw.includes(kw)) || (uw.length >= 5 && kw.includes(uw));

const pageWords = pages.map(url => ({ url, words: urlWords(url) }));

// How distinctive a word is: words used in many clusters ("mietwagen", "flughafen") say little about which page fits;
// words used in one cluster ("nizza", "transporter") say a lot
const clusterWords = clusters.map(c => new Set(c.keywords.flatMap(words)));
const idf = w => Math.log(1 + clusters.length / Math.max(1, clusterWords.filter(set => set.has(w)).length));

const matched = clusters.map(c => {
  const freq = {};
  for (const k of c.keywords) for (const w of new Set(words(k))) freq[w] = (freq[w] || 0) + 1;
  const weighted = Object.entries(freq).map(([w, n]) => [w, n * idf(w)]).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const total = weighted.reduce((s, [, n]) => s + n, 0) || 1;
  // The most distinctive word(s) must appear in the URL, otherwise the page is about something else
  const anchors = weighted.filter(([, n]) => n >= weighted[0][1] - 1e-9).map(([w]) => w);

  let best = { url: null, score: 0 };
  if (c.name !== 'unclustered' && weighted.length) {
    for (const p of pageWords) {
      if (!anchors.some(a => p.words.some(u => matches(a, u)))) continue;
      const covered = weighted.filter(([w]) => p.words.some(u => matches(w, u))).reduce((s, [, n]) => s + n, 0);
      // Prefer shorter (more specific) URLs when scores tie
      const score = covered / total - p.words.length * 0.001;
      if (score > best.score) best = { url: p.url, score };
    }
  }
  const score = Math.max(0, Math.round(best.score * 100) / 100);
  return {
    ...c,
    topWords: weighted.map(([w]) => w),
    suggestedPage: score >= MIN_SCORE ? best.url : null,
    matchScore: score,
    gap: c.name !== 'unclustered' && pages.length > 0 && score < MIN_SCORE,
  };
});

return [{ json: { clusters: matched, problems, pagesChecked: pages.length } }];
