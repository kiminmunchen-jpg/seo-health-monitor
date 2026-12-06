// Example input for a manual run. In daily use, fill in the form instead.
// These are example search queries for the German market, not real search volumes.
const keywords = [
  'mietwagen münchen', 'auto mieten münchen', 'mietwagen münchen flughafen', 'autovermietung münchen flughafen',
  'mietwagen berlin', 'auto mieten berlin', 'mietwagen berlin hauptbahnhof', 'mietwagen hamburg', 'autovermietung hamburg',
  'transporter mieten', 'transporter mieten münchen', 'umzugswagen mieten', 'lkw mieten 7 5 t',
  'elektroauto mieten', 'tesla mieten', 'e auto mieten berlin',
  'cabrio mieten', 'sportwagen mieten', 'porsche mieten', 'luxusauto mieten',
  'mietwagen ohne kreditkarte', 'mietwagen mit debitkarte', 'mietwagen ab 18', 'mietwagen fahrer unter 25',
  'was bedeutet acriss code', 'mietwagen versicherung erklärt', 'vollkasko ohne selbstbeteiligung mietwagen',
  'mietwagen maut österreich', 'vignette mietwagen schweiz',
  'einwegmiete auto', 'mietwagen langzeitmiete', 'auto abo', 'auto für einen monat mieten',
  'sixt kundenservice', 'sixt app', 'sixt öffnungszeiten münchen',
  'mietwagen mallorca', 'mietwagen mallorca flughafen', 'mietwagen lissabon', 'mietwagen nizza flughafen',
].join('\n');

return [{ json: {
  Keywords: keywords,
  Market: 'Germany (German)',
  'Site or pages': 'https://www.sixt.de/',
} }];
