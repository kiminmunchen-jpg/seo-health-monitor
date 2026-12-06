// Match pages — finds the best existing page for each cluster by comparing words in the keywords with
// words in each URL. Plain rules, so every suggestion can be explained. No good match = possible content gap.
//
// A page scores high when
//   1. it contains the cluster's most distinctive word (the city, the vehicle type, ...) and at least one of its
//      other topic words ("mietwagen"): both required,
//   2. it covers the cluster's main words (coverage), and
//   3. its own words are mostly about the cluster (precision): /mietwagen/muenchen/ beats /cabrio-mieten/muenchen/
//      and /ride/flughafentransfer/muenchen/ for "mietwagen münchen".
// Help and magazine pages are only preferred for informational clusters.
const MIN_SCORE = 0.45;
// URL words that say nothing about the topic
const GENERIC_URL = new Set(['deutschland', 'germany', 'www', 'index', 'html', 'php', 'seite', 'page', 'de', 'en']);
const CONTENT_SECTION = /help-center|\/articles?\/|\/magazine\/|\/blog\/|\/ratgeber\/|leitfaden|\/faq/i;
const first = $('Prepare keywords').first().json;
const pages = first.pages || [];
const { clusters, problems } = $input.first().json;

const STOP = new Set(['in', 'im', 'am', 'an', 'ab', 'bei', 'der', 'die', 'das', 'den', 'dem', 'des', 'und', 'mit', 'von', 'vom',
  'zu', 'zum', 'zur', 'für', 'fuer', 'auf', 'ohne', 'was', 'wie', 'ein', 'eine', 'einen', 'the', 'a', 'an', 'for', 'and', 'of',
  'to', 'at', 'near', 'with', 'without', 'is', 'what', 'how', 'my', 'me', 'de', 'la', 'le', 'et', 'en']);
const fold = s => s.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
  .normalize('NFD').replace(/[̀-ͯ]/g, '');
const words = s => fold(s).split(/[^a-z0-9]+/).filter(w => w.length > 1 && !STOP.has(w));
const urlWords = url => words(String(url).replace(/^https?:\/\/[^\/]+/i, '').replace(/[?#].*$/, '')).filter(w => !GENERIC_URL.has(w));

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

  const allWords = Object.keys(freq);
  // The cluster's topic words besides the distinctive one (e.g. "mietwagen" next to "hamburg"):
  // a page must match at least one of them too, so /ride/hamburg/ isn't suggested for "mietwagen hamburg"
  const topicWords = weighted.map(([w]) => w).filter(w => !anchors.includes(w));
  const informational = c.intent === 'informational';

  let best = { url: null, score: 0 };
  if (c.name !== 'unclustered' && weighted.length) {
    for (const p of pageWords) {
      if (!p.words.length || !anchors.some(a => p.words.some(u => matches(a, u)))) continue;
      if (topicWords.length && !topicWords.some(w => p.words.some(u => matches(w, u)))) continue;
      const coverage = weighted.filter(([w]) => p.words.some(u => matches(w, u))).reduce((s, [, n]) => s + n, 0) / total;
      const precision = p.words.filter(u => allWords.some(w => matches(w, u))).length / p.words.length;
      const sectionFit = CONTENT_SECTION.test(p.url) && !informational ? 0.6 : 1;
      // Prefer shorter (more specific) URLs when scores tie
      const score = coverage * (0.4 + 0.6 * precision) * sectionFit - p.words.length * 0.001;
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
