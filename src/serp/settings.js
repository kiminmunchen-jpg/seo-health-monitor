// Settings — which market to check and whose rankings to track.
// Domains are matched with a regular expression on the result's domain ("www.sixt.de"): (^|\.)sixt\. means
// "sixt." at the start or after a dot, so sixt.de and www.sixt.com match but not "mysixtblog.de".
const settings = {
  // The market in the Keywords sheet, and how DataForSEO calls it
  market: 'Germany (German)',
  locationName: 'Germany',
  languageName: 'German',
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
