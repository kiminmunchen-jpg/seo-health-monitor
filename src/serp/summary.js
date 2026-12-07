// Summary — share of voice per brand, the changes, and a Telegram message (HTML) laid out for a phone.
//
// Share of voice = the estimated share of all organic top-10 clicks that goes to a brand, using a fixed
// click-through curve by position (the CTR numbers below are a common rule of thumb, not SIXT data).
// It makes positions comparable across brands: #1 on ten keywords beats #9 on twenty. All brands and
// all other sites together add up to 100%.
const CTR = { 1: 0.28, 2: 0.15, 3: 0.10, 4: 0.07, 5: 0.05, 6: 0.04, 7: 0.03, 8: 0.025, 9: 0.02, 10: 0.02 };
const MAX_LINES = 8;
const settings = $('Settings').first().json;
const us = settings.ourBrand;
const { results: all, failed, cost, skipped, changes, previousRun, unstable = [] } = $('Apply confirmations').first().json;
// Keywords whose results page failed the data check are reported, not counted
const doubtful = all.filter(r => r.suspicious);
const results = all.filter(r => !r.suspicious);

// DataForSEO errors arrive as a long JSON string: keep only its status_message
// (it may be escaped once more: \"status_message\":\"...\")
const shortReason = r => {
  const m = String(r).match(/\\?"status_message\\?"\s*:\s*\\?"(.*?)\\?"/);
  return (m ? m[1] : String(r)).replace(/\\+\//g, '/').slice(0, 200);
};
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const n = results.length;
const allClicks = n * Object.values(CTR).reduce((s, c) => s + c, 0);

// ---------- Share of voice ----------
const brands = settings.brands.map(b => {
  const ps = results.map(r => r.positions[b.brand]).filter(Boolean);
  const clicks = ps.reduce((s, p) => s + (CTR[p] || 0), 0);
  return { brand: b.brand, kind: b.kind, top3: ps.filter(p => p <= 3).length, top10: ps.length,
    avg: ps.length ? ps.reduce((s, p) => s + p, 0) / ps.length : null,
    visibility: allClicks ? Math.round(1000 * clicks / allClicks) / 10 : 0 };
}).filter(b => b.top10 > 0).sort((a, b) => b.visibility - a.visibility);

const missing = results.filter(r => !r.ourPosition && r.organicCount > 0).map(r => r.keyword);
// Not in the classic top 10, but shown in Google's comparison carousel or map pack
const inBlocks = results.filter(r => !r.ourPosition && (r.oursInCarousel || r.oursInMapPack));
const ai = results.filter(r => r.aiOverview);
const aiCited = ai.filter(r => r.oursCited);
const wrongPage = results.filter(r => r.matchesSuggestion === 'no');
// A results page without organic results means the data isn't what we expect: say so instead of reporting "not ranking"
const noOrganic = results.filter(r => r.organicCount === 0);
const unresolved = results.reduce((s, r) => s + (r.unresolved || 0), 0);

// ---------- Plain report (n8n) ----------
const report = [
  `SERP watch – ${settings.locationName}, ${n} keywords (${settings.device})`,
  previousRun ? `Compared with ${previousRun.slice(0, 16).replace('T', ' ')} UTC` : 'First run: baseline saved.',
  '', 'SHARE OF VOICE (estimated share of organic top-10 clicks; other sites make up the rest)',
  ...brands.map(b => `  ${b.brand.padEnd(20)} ${String(b.visibility).padStart(5)}%  top 3: ${b.top3}, top 10: ${b.top10}, avg #${b.avg.toFixed(1)}`),
  '', 'CHANGES', ...(changes.length ? changes.map(c => `  ${c.critical ? '!' : '+'} ${c.message}`) : ['  none']),
  '', `${us} NOT IN TOP 10 (${missing.length}): ${missing.join(', ') || '–'}`,
  `  of which shown in the comparison carousel or map pack: ${inBlocks.length}${inBlocks.length ? ' – ' + inBlocks.map(r => r.keyword).join(', ') : ''}`,
  `UNSTABLE (second fetch disagreed, not reported): ${unstable.map(u => `${u.keyword} (${u.first || '–'} / ${u.second || '–'})`).join('; ') || '–'}`,
  `AI OVERVIEW on ${ai.length} of ${n} keywords; ${us} cited in ${aiCited.length}`,
  `GOOGLE RANKS ANOTHER ${us} PAGE THAN SUGGESTED: ${wrongPage.map(r => `${r.keyword} → ${r.ourUrl}`).join('; ') || '–'}`,
  ...(failed.length ? ['', `FAILED (${failed.length}): ${failed.slice(0, 5).map(f => `${f.keyword}: ${f.reason}`).join('; ')}`] : []),
  ...(doubtful.length ? ['', `DATA CHECK FAILED (${doubtful.length}, not counted): ${doubtful.map(r => `${r.keyword} (${r.suspicious})`).join('; ')}`] : []),
  '', 'PER KEYWORD (for checking)', ...all.map(r => `  ${r.keyword} (from ${r.location}): ${r.organicCount} organic [${r.topDomains}] · carousel: ${r.carousel.join(', ') || '–'} · map pack: ${r.mapPack.join(', ') || '–'} · features: ${r.features}` +
    (r.checkUrl ? `\n    as fetched: ${r.checkUrl}` : '')),
  `Cost: $${cost} (DataForSEO)${skipped ? `; ${skipped} keywords over the limit were skipped` : ''}`,
].join('\n');

// ---------- Telegram message ----------
let today;
try { today = new Date().toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/Berlin' }); }
catch (e) { today = new Date().toISOString().slice(0, 10); }
const crit = changes.filter(c => c.critical);
const warn = changes.filter(c => c.kind === 'ai citation lost');
const good = changes.filter(c => c.kind === 'gain');
const bullets = (list, icon) => [...list.slice(0, MAX_LINES).map(c => `${icon} ${esc(c.message)}`),
  ...(list.length > MAX_LINES ? [`… and ${list.length - MAX_LINES} more in n8n`] : [])];
const table = ['Brand         Share  Top3 Top10',
  ...brands.slice(0, 8).map(b => `${b.brand.slice(0, 13).padEnd(13)} ${(b.visibility.toFixed(1) + '%').padStart(6)} ${String(b.top3).padStart(4)} ${String(b.top10).padStart(5)}`)];
const message = [
  `🔎 <b>SERP watch</b> · ${esc(settings.locationName)} · ${n} keywords${doubtful.length ? ` (+${doubtful.length} not counted)` : ''}`,
  `<i>${esc(today)} · Google top 10 via DataForSEO · cost $${cost}</i>`,
  '', '<b>Changes</b>',
  ...(!previousRun ? ['First run: this week is the baseline. Changes are reported from the next run.']
    : changes.length ? [...bullets(crit, '🔴'), ...bullets(warn, '🟠'), ...bullets(good, '🟢')] : ['No notable moves since the last run.']),
  '', '<b>Share of voice</b> <i>(estimated share of organic top-10 clicks)</i>', `<pre>${esc(table.join('\n'))}</pre>`,
  `${us} not in the top 10 for <b>${missing.length}</b> of ${n}${inBlocks.length ? `, but shown in Google's carousel or map pack for <b>${inBlocks.length}</b> of them` : ''}`,
  ...(unstable.length ? [`<i>${unstable.length} ${unstable.length === 1 ? 'move was' : 'moves were'} not confirmed by a second fetch and not reported</i>`] : []),
  `AI Overview on <b>${ai.length}</b> keywords · ${us} cited in <b>${aiCited.length}</b>`,
  ...(wrongPage.length ? [`Google ranks a different ${us} page than suggested for <b>${wrongPage.length}</b> keywords`] : []),
  ...(doubtful.length ? [`⚠️ <b>${doubtful.length}</b> keywords not counted: their results page looks misread (${esc(doubtful.slice(0, 3).map(r => r.keyword).join(', '))}${doubtful.length > 3 ? ', …' : ''})`] : []),
  ...(unresolved ? [`<i>${unresolved} results came as Google redirect links: site taken from the breadcrumb, page URL unknown</i>`] : []),
  ...(noOrganic.length ? ['', `⚠️ ${noOrganic.length} results pages had no organic results – positions for those keywords are unknown, not "not ranking"`] : []),
  ...(failed.length ? ['', `⚠️ ${failed.length} keywords failed: ${esc(shortReason(failed[0].reason))}`] : []),
  '', '<i>Per keyword: SEO Overview sheet → Keywords tab</i>',
].join('\n');

const notify = settings.notifyOn === 'always' || (settings.notifyOn === 'changes' && (changes.length > 0 || failed.length > 0));
return [{ json: { notify, report, message, visibility: brands, counted: n, changes: changes.length, failed: failed.length } }];
