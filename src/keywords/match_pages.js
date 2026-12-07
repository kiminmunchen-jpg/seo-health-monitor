// Match pages — finds the best existing page for each cluster by comparing the words in its keywords with
// the words in each URL. Plain rules, no AI, so every suggestion can be explained and checked.
//
// Before scoring, both sides are normalised: umlauts folded, the brand name dropped, and synonyms mapped
// to one word (transporter / umzugswagen / lkw → lkw, e-auto / elektroauto → elektroauto, ...).
//
// A page is never suggested when
//   - it is about another place (a Berlin page for a Munich cluster),
//   - it is about another vehicle type (a cabrio page for an electric-car cluster), or misses the cluster's one,
//   - it is a special service the keywords don't ask for (ride, share, business, a private airport, ...).
// Among the rest, a page scores high when it contains the cluster's distinctive words (coverage) and little else
// (precision). Help and guide articles only count for non-informational clusters when no landing page fits,
// and that is said in "Page check".
//
// Clusters whose keywords name different places are split first, one cluster per place, because one page
// can't serve both ("maut österreich" and "vignette schweiz").
const MIN_SCORE = 0.45;   // a good match
const WEAK_SCORE = 0.2;   // shown, but marked "please review"; below this it's a content gap

const first = $('Prepare keywords').first().json;
const pages = first.pages || [];
const { clusters: inputClusters, problems } = $input.first().json;

// ---------- Words ----------
const STOP = new Set(['in', 'im', 'am', 'an', 'ab', 'bei', 'der', 'die', 'das', 'den', 'dem', 'des', 'und', 'mit', 'von', 'vom',
  'zu', 'zum', 'zur', 'fuer', 'auf', 'ohne', 'was', 'wie', 'ein', 'eine', 'einen', 'the', 'a', 'an', 'for', 'and', 'of',
  'to', 'at', 'near', 'with', 'without', 'is', 'what', 'how', 'my', 'me', 'de', 'la', 'le', 'et', 'en', 'bedeutet', 'erklaert',
  // question words in help-article URLs ("kann-ich-bei-sixt-ohne-kreditkarte-mieten")
  'kann', 'ich', 'sie', 'ist', 'wird', 'welche', 'welcher', 'welches', 'gibt', 'es', 'mein', 'meine', 'meinen', 'man', 'wo', 'wann',
  'warum', 'muss', 'darf', 'soll', 'einer', 'eines', 'oder', 'als']);
// The site's own brand ("sixt") says nothing about which page fits
const brand = (String(pages[0] || '').match(/^https?:\/\/(?:www\.)?([a-z0-9-]+)\./i) || [])[1];
if (brand) STOP.add(brand.toLowerCase());

// URL words that only name a section, not a topic
const GENERIC_URL = new Set(['deutschland', 'germany', 'www', 'index', 'html', 'php', 'seite', 'page', 'pages', 'de', 'en',
  'help', 'center', 'articles', 'article', 'sections', 'categories', 'faq', 'faqs', 'mietservice', 'mietwagenservices', 'europa']);
const CONTENT_SECTION = /help-center|\/articles?\/|\/magazine\/|\/blog\/|\/ratgeber\/|leitfaden|\/faqs?\//i;

// Synonyms → one word. Phrases first, then single words.
const PHRASES = [[/\be[\s-]+autos?\b/g, 'elektroauto'], [/\bone[\s-]+way\b/g, 'einwegmiete'], [/\bautos?[\s-]+mieten\b/g, 'mietwagen']];
const SYNONYMS = {
  lkw: ['lkw', 'transporter', 'umzugswagen', 'umzugstransporter', 'sprinter', 'lieferwagen', 'kleintransporter', 'lastwagen'],
  mietwagen: ['mietwagen', 'autovermietung', 'leihwagen', 'autoverleih', 'mietauto'],
  elektroauto: ['elektroauto', 'elektroautos', 'elektro', 'eauto', 'tesla'],
  einwegmiete: ['einwegmiete', 'einweg', 'oneway'],
  flughafen: ['flughafen', 'airport'],
  hauptbahnhof: ['hauptbahnhof', 'hbf'],
  luxusautos: ['luxusautos', 'luxusauto', 'luxus', 'luxuswagen'],
  cabrio: ['cabrio', 'cabriolet', 'cabrios'],
  langzeitmiete: ['langzeitmiete', 'langzeit', 'langzeitmieten'],
  kontakt: ['kontakt', 'kundenservice', 'kundendienst', 'hotline', 'support'],
  abo: ['abo', 'autoabo', 'plus'], // SIXT+ is the car subscription
  versicherung: ['versicherung', 'vollkasko', 'schutzpaket', 'schutzpakete', 'haftpflicht', 'haftungsreduzierung'],
};
const CANON = {};
for (const [canon, list] of Object.entries(SYNONYMS)) for (const w of list) CANON[w] = canon;

// Vehicle types with their own pages: a page about one of these only fits a cluster that asks for it
const VEHICLES = ['cabrio', 'sportwagen', 'luxusautos', 'kombi', 'kleinbus', 'pickup', 'gelaendewagen', 'elektroauto', 'lkw',
  'kleinwagen', 'economy', 'automatik', 'suv', 'allrad', 'diesel', 'limousine'];
// Special services and sections: only when the keywords ask for them
const MODIFIERS = ['privat', 'business', 'firmen', 'share', 'ride', 'chauffeur', 'flughafentransfer', 'stundenweise', 'wochenende',
  'partners', 'reisebueros', 'abo', 'plusfunnel', 'betafunnel', 'damage', 'payment', 'vulnerability', 'karriere', 'jobs',
  // fleet and model pages, and rental products with their own pages
  'flotte', 'langzeitmiete', 'einwegmiete', 'delivery', 'zustellung'];
const COUNTRIES = new Set(['deutschland', 'oesterreich', 'schweiz', 'spanien', 'frankreich', 'italien', 'portugal', 'niederlande',
  'belgien', 'griechenland', 'kroatien', 'tuerkei', 'england', 'grossbritannien', 'irland', 'usa', 'polen', 'tschechien',
  'daenemark', 'schweden', 'norwegen', 'ungarn', 'luxemburg', 'malta', 'zypern']);

const fold = s => s.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
  .normalize('NFD').replace(/[̀-ͯ]/g, '');
const rawWords = s => { let t = fold(s); for (const [re, to] of PHRASES) t = t.replace(re, to); return t.split(/[^a-z0-9]+/); };
const words = s => rawWords(s).filter(w => w.length > 1 && !STOP.has(w)).map(w => CANON[w] || w);
const path = url => String(url).replace(/^https?:\/\/[^\/]+/i, '').replace(/[?#].*$/, '');

// A URL word matches a keyword word if equal, or if the URL word is a compound of it (mietwagen / mietwagenleitfaden).
// The other way round only for long parts: "versicherung" in "mietwagenversicherung" counts, but "service" in
// "kundenservice" doesn't (a delivery-service page is not customer service).
const matches = (kw, uw) => kw === uw || (kw.length >= 5 && uw.includes(kw)) || (uw.length >= 8 && kw.includes(uw));
const hasWord = (list, w) => list.some(u => matches(w, u));

// ---------- Places, learned from the site's own location pages (/mietwagen/<country>/<city>/, /lkw/<city>/, ...) ----------
const PLACE_NOT = new Set(['flughafen', 'hauptbahnhof', 'bahnhof', 'stadt', 'city', 'zentrum', 'innenstadt', 'mietwagen', 'lkw', 'flotte']);
const placeWords = new Set(COUNTRIES);
// /mietwagen/<country>/<city>/ is the site's own location tree: its first level is always a country
const countries = new Set(COUNTRIES);
for (const url of pages) {
  const m = path(url).match(/^\/mietwagen\/([^\/]+)\/[^\/]+/i);
  if (m && !/mieten|vermietung/i.test(m[1])) for (const w of words(m[1])) countries.add(w);
}
for (const url of pages) {
  const m = path(url).match(/^\/(mietwagen|lkw|lkw-vermietung|[a-z]+-mieten)\/([^\/]+)(?:\/([^\/]+))?/i);
  if (!m) continue;
  const [, section, seg1, seg2] = m;
  const isCountry = words(seg1).some(w => countries.has(w));
  // /mietwagen/<country>/<city>/, /cabrio-mieten/<country>/<city>/, and /lkw/<city> (no country level)
  const segs = isCountry ? [seg1, seg2] : (/^lkw/i.test(section) && !seg2 ? [seg1] : []);
  for (const seg of segs) {
    if (!seg || /mieten|vermietung/i.test(seg)) continue;
    for (const w of words(seg)) if (!PLACE_NOT.has(w) && !VEHICLES.includes(w) && !/^\d+$/.test(w)) placeWords.add(w);
  }
}
for (const c of countries) COUNTRIES.add(c);
// The most specific place in a URL: its last path segment that names a place
const pagePlace = url => {
  const segs = path(url).split('/').filter(Boolean).map(words).filter(ws => ws.some(w => placeWords.has(w)));
  return segs.length ? segs[segs.length - 1] : null;
};
// A keyword's place(s): cities win over countries ("mietwagen münchen deutschland" → münchen)
const keywordPlaces = k => {
  const ws = words(k).filter(w => placeWords.has(w));
  const cities = ws.filter(w => !COUNTRIES.has(w));
  return cities.length ? cities : ws;
};

// ---------- Split clusters that mix places ----------
const clusters = [];
for (const c of inputClusters) {
  if (c.name === 'unclustered') { clusters.push(c); continue; }
  const groups = {};
  for (const k of c.keywords) {
    const key = keywordPlaces(k).sort().join(' ');
    (groups[key] = groups[key] || []).push(k);
  }
  const withPlace = Object.keys(groups).filter(Boolean);
  // Split when keywords name different places, or some name a place and some don't
  // ("transporter mieten" and "transporter mieten münchen" need different pages)
  if (!withPlace.length || Object.keys(groups).length === 1) { clusters.push(c); continue; }
  problems.push(`"${c.name}" mixed ${withPlace.length > 1 ? `${withPlace.length} places` : 'place-specific and general keywords'}; split into one group per place`);
  for (const [key, kws] of Object.entries(groups)) {
    // Name the part after the place as the keyword writes it (österreich, not oesterreich)
    const label = key ? kws[0].split(/\s+/).find(t => words(t).some(w => key.split(' ').includes(w))) || key : '';
    clusters.push({ ...c, name: label ? `${c.name} – ${label}` : c.name, keywords: kws });
  }
}

// ---------- Score ----------
const pageInfo = pages.map(url => {
  // "/help-center/app/articles/..." is the help center's app section, not a page about the app
  const all = words(path(url).replace(/^\/help-center\/app\//i, '/help-center/'));
  return { url, words: all.filter(w => !GENERIC_URL.has(w)), all, place: pagePlace(url), content: CONTENT_SECTION.test(url) };
});

// How distinctive a word is: words used in many clusters ("mietwagen") say little; words in one cluster ("nizza") a lot
const clusterWords = clusters.map(c => new Set(c.keywords.flatMap(words)));
const share = w => clusterWords.filter(set => set.has(w)).length / Math.max(1, clusters.length);
const idf = w => Math.log(1 + 1 / Math.max(share(w), 1 / Math.max(1, clusters.length)));

function score(c, p, ctx) {
  const { weighted, total, anchors, allWords, places, vehicles, informational, keywordWords } = ctx;
  if (!p.words.length) return null;
  // Rule 1: special services only when asked for
  if (MODIFIERS.some(mod => p.all.some(u => u === mod || (mod.length >= 5 && u.includes(mod))) && !allWords.some(w => w.includes(mod)))) return null;
  // Rule 2: the cluster's vehicle type, and no other
  if (VEHICLES.some(v => hasWord(p.words, v) && !vehicles.includes(v))) return null;
  if (vehicles.length && !vehicles.some(v => hasWord(p.words, v))) return null;
  // Rule 3: the cluster's place, and no other
  let placeFit = 1;
  if (p.place) {
    const samePlace = places.length && p.place.some(w => places.includes(w));
    const countryOnly = p.place.every(w => COUNTRIES.has(w));
    if (!samePlace && !(countryOnly && !places.length)) return null;
  } else if (places.length) placeFit = 0.7; // a general page for a place-specific cluster: possible, but weaker
  // Rule 4: at least one distinctive word (or the place) must be in the URL
  if (!anchors.some(a => hasWord(p.words, a)) && !(places.length && p.place)) return null;

  // Coverage: half for the cluster's main words overall, half for the best-covered single keyword
  // ("mietwagen ab 18" and "fahrer unter 25" say the same thing in different words)
  const overall = weighted.filter(([w]) => hasWord(p.words, w)).reduce((s, [, n]) => s + n, 0) / total;
  const perKeyword = Math.max(...keywordWords.map(ws => {
    const all = ws.reduce((s, w) => s + idf(w), 0);
    return all ? ws.filter(w => hasWord(p.words, w)).reduce((s, w) => s + idf(w), 0) / all : 0;
  }));
  const coverage = 0.5 * overall + 0.5 * perKeyword;
  const precision = p.words.filter(u => allWords.some(w => matches(w, u))).length / p.words.length;
  // Prefer shorter (more specific) URLs when scores tie
  // Informational clusters lean towards guides and help articles
  const sectionFit = informational && !p.content ? 0.75 : 1;
  return Math.max(0, coverage * (0.4 + 0.6 * precision) * placeFit * sectionFit - p.words.length * 0.001);
}

const matched = clusters.map(c => {
  const freq = {};
  for (const k of c.keywords) for (const w of new Set(words(k))) freq[w] = (freq[w] || 0) + 1;
  const weighted = Object.entries(freq).map(([w, n]) => [w, n * idf(w)]).sort((a, b) => b[1] - a[1]).slice(0, 6);
  const total = weighted.reduce((s, [, n]) => s + n, 0) || 1;
  const allWords = Object.keys(freq);
  const ctx = {
    weighted, total, allWords,
    // Distinctive words: close to the most distinctive one
    // Distinctive words: close to the most distinctive one, and not shared by half the clusters ("mietwagen")
    anchors: weighted.filter(([w, n], i) => n >= weighted[0][1] * 0.6 && (i === 0 || share(w) < 0.5)).map(([w]) => w),
    places: [...new Set(c.keywords.flatMap(keywordPlaces))],
    vehicles: VEHICLES.filter(v => allWords.includes(v)),
    informational: c.intent === 'informational',
    keywordWords: c.keywords.map(k => [...new Set(words(k))]),
  };
  const informational = ctx.informational;

  let landing = { url: null, score: 0 };
  let article = { url: null, score: 0 };
  if (c.name !== 'unclustered' && weighted.length) {
    for (const p of pageInfo) {
      const s = score(c, p, ctx);
      if (s === null) continue;
      const slot = p.content && !informational ? article : landing;
      if (s > slot.score) { slot.url = p.url; slot.score = s; }
    }
  }
  // A landing page wins; a help or guide article only stands in when no landing page fits
  const useArticle = landing.score < MIN_SCORE && article.score > landing.score;
  const best = useArticle ? article : landing;
  let check = '';
  const rounded = Math.round(best.score * 100) / 100;
  let suggestedPage = null;
  let gap = false;
  if (c.name === 'unclustered') check = '';
  else if (!pages.length) check = 'No pages given to compare';
  else if (best.score >= MIN_SCORE) {
    suggestedPage = best.url;
    check = useArticle ? 'Only a help or guide article covers this – no landing page found' : 'Good match';
  } else if (best.score >= WEAK_SCORE) {
    suggestedPage = best.url;
    check = useArticle ? 'Weak match, and only a help or guide article – please review' : 'Weak match – please review';
  }
  // A brand search ("sixt kundenservice") is never a content gap: the brand ranks for its own name, and pages
  // like contact or opening hours are often missing from sitemaps. It needs a person to check.
  else if (c.intent === 'navigational') check = `Brand search: no matching page in ${pages.length} sitemap URLs – check manually`;
  else { gap = true; check = `No fitting page among ${pages.length} URLs – possible content gap`; }

  return { ...c, topWords: weighted.map(([w]) => w), suggestedPage, matchScore: rounded, gap, pageCheck: check };
});

return [{ json: { clusters: matched, problems, pagesChecked: pages.length } }];
