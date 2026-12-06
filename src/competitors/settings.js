// Settings — which brands and countries to watch. Brands are found by advertiser name with a regular
// expression on the lowercase name; \\b means a word boundary, so 'sixt' doesn't match 'sixty'. The data covers ads shown in the European Economic Area and Turkey.
const settings = {
  projectId: '__PROJECT_ID__',
  brands: [
    { brand: 'SIXT', pattern: '\\bsixt\\b' },
    { brand: 'Europcar', pattern: '^europcar' },
    { brand: 'Hertz', pattern: '\\bhertz\\b' },
    { brand: 'Avis Budget', pattern: '\\bavis\\b|budget rent' },
    { brand: 'Enterprise', pattern: 'enterprise (rent|holdings|mobility)|enterprise-rent' },
  ],
  countries: ['DE', 'FR', 'IT', 'ES', 'NL', 'AT'],
  lookbackDays: 7,
  // A weekly digest, so by default every run sends a message: 'always', 'changes' or 'never'
  notifyOn: 'always',
};
return [{ json: { ...settings, runId: new Date().toISOString() } }];
