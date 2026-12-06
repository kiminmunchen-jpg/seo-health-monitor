// Build page — reads every data table (loaded by the nodes before this one), turns them into the dashboard's
// numbers with the shared rules in lib/dashboard_data.js, and puts them into the page template.
// @include lib/dashboard_data.js
const SETTINGS = {
  brand: 'SIXT',
  site: 'sixt.de',
  geminiDailyLimit: 20,
  // The redirect checker's form (its Production URL; the form only answers while that workflow is active)
  redirectFormUrl: '/form/__REDIRECT_FORM_ID__',
};
const TEMPLATE = __TEMPLATE__;

const rows = name => { try { return $(name).all().map(i => i.json); } catch (e) { return []; } };
// DataForSEO's account answer: tasks[0].result[0].money.balance
const account = rows('DataForSEO credit')[0] || {};
const balance = account?.tasks?.[0]?.result?.[0]?.money?.balance;

const data = buildDashboardData({
  seo: rows('Load seo_checks'), markets: rows('Load market_watch'), ads: rows('Load competitor_ads'),
  serp: rows('Load serp_positions'), share: rows('Load serp_share'), actions: rows('Load action_items'),
  keywords: rows('Read keyword sheet'), dataForSeoBalance: typeof balance === 'number' ? balance : null,
  settings: SETTINGS,
});
// JSON inside a <script>: escape "<" so no value can close the tag
const json = JSON.stringify(data).replace(/</g, '\\u003c');
const html = TEMPLATE.replace('/*__DATA__*/null', () => json); // a function, so "$" in the data stays as it is
return [{ json: { html } }];
