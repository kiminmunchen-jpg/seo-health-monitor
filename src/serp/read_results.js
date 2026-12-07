// Read results — turns each Google results page from DataForSEO into facts per keyword (rules in lib/serp.js):
// SIXT's organic position, the best competitor, ads, the comparison carousel and map pack, and AI Overview citations.
// @include lib/serp.js
const settings = $('Settings').first().json;
const rules = serpRules(settings);
const asked = $('Pick keywords').all().map(item => item.json);
const responses = $input.all().map(item => item.json);

const results = [];
const failed = [];
let cost = 0;
asked.forEach((a, i) => {
  const p = rules.parse(a, responses[i]);
  cost += p.cost;
  if (p.failed) failed.push(p.failed); else results.push(p.result);
});
return [{ json: { results, failed, cost: Math.round(cost * 10000) / 10000, skipped: asked[0]?.skipped || 0 } }];
