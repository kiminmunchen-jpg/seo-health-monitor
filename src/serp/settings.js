// Settings — which market to check and whose rankings to track.
// Domains are matched with a regular expression on the result's domain ("www.sixt.de"): (^|\.)sixt\. means
// "sixt." at the start or after a dot, so sixt.de and www.sixt.com match but not "mysixtblog.de".
const settings = {
  // The market in the Keywords sheet, and how DataForSEO calls it
  market: 'Germany (German)',
  locationName: 'Germany',
  languageName: 'German',
  seDomain: 'google.de',
  // Keywords that name one of these cities are searched from that city (GPS point, as DataForSEO's
  // location_coordinate "latitude,longitude,radius"), so the results match what people there see.
  // Everything else, and foreign destinations like Mallorca, is searched from Germany as a whole.
  cities: [
    { name: 'München', match: ['muenchen', 'munchen', 'munich'], coordinate: '48.1374,11.5755,200' },
    { name: 'Berlin', match: ['berlin'], coordinate: '52.5200,13.4050,200' },
    { name: 'Hamburg', match: ['hamburg'], coordinate: '53.5511,9.9937,200' },
    { name: 'Köln', match: ['koeln', 'koln', 'cologne'], coordinate: '50.9375,6.9603,200' },
    { name: 'Frankfurt', match: ['frankfurt'], coordinate: '50.1109,8.6821,200' },
    { name: 'Düsseldorf', match: ['duesseldorf', 'dusseldorf'], coordinate: '51.2277,6.7735,200' },
    { name: 'Stuttgart', match: ['stuttgart'], coordinate: '48.7758,9.1829,200' },
  ],
  device: 'desktop',
  // Each keyword costs one Live request ($0.002 at DataForSEO's list price): 40 keywords ≈ $0.08 a run
  maxKeywords: 40,
  // For spot checks: only these keywords (as in the sheet), e.g. ['sixt kundenservice', 'mietwagen münchen']. Empty = all.
  onlyKeywords: [],
  // Ask DataForSEO to turn Google's google.com/goto links into real URLs. With false, the site is read from the breadcrumb.
  // Off by default: in a spot check on 6 Dec 2026 the resolved results missed sixt.de for "sixt kundenservice",
  // the breadcrumb version had it at #1, as a manual Google search did.
  resolveGotoUrls: false,
  ourBrand: 'SIXT',
  brands: [
    { brand: 'SIXT', kind: 'rental', domain: '(^|\\.)sixt\\.' },
    { brand: 'Europcar', kind: 'rental', domain: '(^|\\.)europcar\\.' },
    { brand: 'Hertz', kind: 'rental', domain: '(^|\\.)hertz\\.' },
    { brand: 'Avis Budget', kind: 'rental', domain: '(^|\\.)(avis|budget)\\.' },
    { brand: 'Enterprise', kind: 'rental', domain: '(^|\\.)enterprise\\.' },
    { brand: 'Check24', kind: 'aggregator', domain: '(^|\\.)check24\\.' },
    { brand: 'Billiger-Mietwagen', kind: 'aggregator', domain: '(^|\\.)billiger-mietwagen\\.' },
    { brand: 'Kayak', kind: 'aggregator', domain: '(^|\\.)kayak\\.' },
    { brand: 'Rentalcars', kind: 'aggregator', domain: '(^|\\.)rentalcars\\.' },
    { brand: 'Sunny Cars', kind: 'aggregator', domain: '(^|\\.)sunnycars\\.' },
    { brand: 'Discover Cars', kind: 'aggregator', domain: '(^|\\.)discovercars\\.' },
    { brand: 'Holiday Autos', kind: 'aggregator', domain: '(^|\\.)holidayautos\\.' },
  ],
  // A weekly digest: 'always', 'changes' or 'never'
  notifyOn: 'always',
};
return [{ json: { ...settings, runId: new Date().toISOString() } }];
