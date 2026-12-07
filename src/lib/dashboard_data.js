// Dashboard data — turns the workflows' data tables into the numbers the SEO Command Center shows.
// Shared by the dashboard page and the action-list agent, so both always see the same facts.
// Plain rules only: every number here can be traced to a row in a data table or the Keywords sheet.

const SEVERITIES = ['critical', 'error', 'warning', 'info'];
// How old each source may be before its status light turns orange (hours)
const MAX_AGE = { health: 30, markets: 30, keywords: 192, ads: 192, serp: 192, actions: 192 };
const COUNTRY_NAMES = { DE: 'Germany', FR: 'France', IT: 'Italy', ES: 'Spain', NL: 'Netherlands', AT: 'Austria', BE: 'Belgium', CH: 'Switzerland' };

const real = rows => (rows || []).map(r => (r && r.json) ? r.json : r).filter(r => r && r.run_id && r.run_id !== 'example');
const latestId = rows => rows.reduce((max, r) => (String(r.run_id) > max ? String(r.run_id) : max), '');
const runIds = rows => [...new Set(rows.map(r => String(r.run_id)))].sort();
const truthy = v => v === true || String(v).toLowerCase() === 'true';
const num = v => (v === null || v === undefined || v === '' ? null : Number(v));
const round1 = v => Math.round(v * 10) / 10;
const norm = k => String(k || '').trim().toLowerCase().replace(/\s+/g, ' ');
// "2026-12-06 21:42" (sheet, UTC) or ISO → Date
const toDate = s => { if (!s) return null; const t = String(s).trim().replace(' ', 'T'); const d = new Date(/Z$|[+-]\d\d:?\d\d$/.test(t) ? t : t + 'Z'); return isNaN(d) ? null : d; };

function berlin(d, opts) {
  try { return d.toLocaleString('en-GB', { timeZone: 'Europe/Berlin', ...opts }); } catch (e) { return d.toISOString().slice(0, 16).replace('T', ' '); }
}
function whenLabel(d, now) {
  if (!d) return 'never';
  const day = x => berlin(x, { year: 'numeric', month: '2-digit', day: '2-digit' });
  const time = berlin(d, { hour: '2-digit', minute: '2-digit' });
  if (day(d) === day(now)) return `today ${time}`;
  if (day(d) === day(new Date(now.getTime() - 864e5))) return `yesterday ${time}`;
  return berlin(d, { weekday: 'short', day: 'numeric', month: 'short' });
}

function buildDashboardData(inp) {
  const now = inp.now || new Date();
  const cfg = { brand: 'SIXT', site: 'sixt.de', geminiDailyLimit: 20, ...(inp.settings || {}) };
  const us = cfg.brand;
  const seo = real(inp.seo), markets = real(inp.markets), ads = real(inp.ads), serp = real(inp.serp),
    share = real(inp.share), actionRows = real(inp.actions);
  const sheet = (inp.keywords || []).map(r => (r && r.json) ? r.json : r).filter(r => r && String(r.Keyword || '').trim());

  // ---------- Site health (latest seo_checks run vs the one before) ----------
  const seoRuns = runIds(seo);
  const seoLast = seoRuns[seoRuns.length - 1];
  const seoPrev = seoRuns[seoRuns.length - 2];
  const lastPages = seo.filter(r => String(r.run_id) === seoLast);
  const prevByUrl = Object.fromEntries(seo.filter(r => String(r.run_id) === seoPrev).map(r => [r.url, r]));
  const sev = Object.fromEntries(SEVERITIES.map(s => [s, 0]));
  const messages = {};
  for (const p of lastPages) {
    for (const part of String(p.issues || '').split(' | ').filter(Boolean)) {
      const m = part.match(/^(critical|error|warning|info):\s*(.*)$/i);
      if (!m) continue;
      sev[m[1].toLowerCase()]++;
      if (m[1].toLowerCase() !== 'info') {
        // Short form: first clause only, URLs as their domain ("hreflang bg-BG → sixt.bg returns 301")
        const key = m[2].split(/;\s*/)[0].replace(/https?:\/\/(?:www\.)?([^\/\s]+)\S*/g, '$1').slice(0, 70);
        messages[key] = (messages[key] || 0) + 1;
      }
    }
  }
  const changes = [];
  if (seoPrev) {
    for (const p of lastPages) {
      const b = prevByUrl[p.url];
      if (!b) continue;
      if (String(b.status) !== String(p.status)) changes.push({ url: p.url, what: `status ${b.status} → ${p.status}`, critical: !/^[23]/.test(String(p.status)) });
      if (truthy(b.noindex) !== truthy(p.noindex)) changes.push({ url: p.url, what: `noindex ${truthy(b.noindex)} → ${truthy(p.noindex)}`, critical: truthy(p.noindex) });
      if (String(b.canonical || '') !== String(p.canonical || '')) changes.push({ url: p.url, what: 'canonical changed', critical: false });
    }
  }
  const topIssue = Object.entries(messages).sort((a, b) => b[1] - a[1])[0];
  const health = seoLast ? {
    run: seoLast, pages: lastPages.length,
    withProblems: lastPages.filter(p => Number(p.issue_count) > 0).length,
    critical: sev.critical, errors: sev.error, warnings: sev.warning,
    changes: changes.length, criticalChanges: changes.filter(c => c.critical).length,
    topIssue: topIssue ? { text: topIssue[0], pages: topIssue[1] } : null,
    changeList: changes.slice(0, 5),
  } : null;

  // ---------- Markets (latest market_watch run) ----------
  const mLast = latestId(markets);
  const marketList = markets.filter(r => String(r.run_id) === mLast).map(r => {
    const robots = num(r.robots_status), sm = num(r.sitemap_status);
    const problems = [];
    if (robots !== 200) problems.push(`robots.txt ${robots ?? 'no answer'}`);
    if (truthy(r.blocks_all)) problems.push('Googlebot blocked');
    if (sm !== 200) problems.push(`sitemap ${sm ?? 'no answer'}`);
    return { domain: String(r.domain).replace(/^www\./, ''), ok: problems.length === 0, problems, sitemapEntries: num(r.sitemap_entries) };
  }).sort((a, b) => a.domain.localeCompare(b.domain));

  // ---------- Rankings (latest serp_positions + serp_share runs) ----------
  const sLast = latestId(serp);
  const sheetByKw = Object.fromEntries(sheet.map(r => [norm(r.Keyword), r]));
  const serpRows = serp.filter(r => String(r.run_id) === sLast);
  const counted = serpRows.filter(r => num(r.sixt_position) !== -1);
  const rankings = sLast ? {
    run: sLast,
    keywords: counted.length,
    notCounted: serpRows.length - counted.length,
    top10: counted.filter(r => num(r.sixt_position) > 0).length,
    top3: counted.filter(r => num(r.sixt_position) > 0 && num(r.sixt_position) <= 3).length,
    aiPresent: counted.filter(r => truthy(r.ai_overview)).length,
    aiCited: counted.filter(r => truthy(r.sixt_in_ai_overview)).length,
    // Not in the classic top 10, but in Google's comparison carousel or map pack
    inBlocks: counted.filter(r => num(r.sixt_position) === 0 && (truthy(r.sixt_in_carousel) || truthy(r.sixt_in_map_pack))).length,
    rows: serpRows.map(r => {
      const p = num(r.sixt_position), cp = num(r.competitor_position);
      return { keyword: r.keyword, intent: (sheetByKw[norm(r.keyword)] || {}).Intent || '',
        position: p, rival: r.best_competitor && cp > 0 ? `${r.best_competitor} #${cp}` : '',
        ai: !truthy(r.ai_overview) ? 0 : truthy(r.sixt_in_ai_overview) ? 2 : 1,
        blocks: [truthy(r.sixt_in_carousel) ? 'carousel' : '', truthy(r.sixt_in_map_pack) ? 'map pack' : ''].filter(Boolean),
        from: r.location || '' };
    }),
  } : null;
  const shareRuns = runIds(share);
  const shareOf = id => share.filter(r => String(r.run_id) === id)
    .map(r => ({ brand: r.brand, share: Number(r.share) || 0, top3: num(r.top3), top10: num(r.top10) }))
    .sort((a, b) => b.share - a.share);
  const sov = shareRuns.length ? { run: shareRuns[shareRuns.length - 1], brands: shareOf(shareRuns[shareRuns.length - 1]),
    previous: shareRuns.length > 1 ? shareOf(shareRuns[shareRuns.length - 2]) : null } : null;

  // ---------- Keywords (the shared sheet) ----------
  const intents = {};
  for (const r of sheet) if (r.Intent) intents[r.Intent] = (intents[r.Intent] || 0) + 1;
  const keywords = {
    total: sheet.length,
    clustered: sheet.filter(r => String(r.Cluster || '').trim()).length,
    groups: new Set(sheet.map(r => String(r.Cluster || '').trim()).filter(Boolean)).size,
    intents: Object.entries(intents).sort((a, b) => b[1] - a[1]),
    gaps: sheet.filter(r => truthy(r['Content gap']) && r.Intent !== 'navigational').map(r => r.Keyword), // brand searches never count
    review: sheet.filter(r => /review/i.test(r['Page check'] || '')).length,
    helpOnlyGroups: new Set(sheet.filter(r => /help or guide article/i.test(r['Page check'] || '')).map(r => r.Cluster)).size,
    lastClustered: sheet.map(r => toDate(r['Clustered at (UTC)'])).filter(Boolean).sort((a, b) => b - a)[0] || null,
  };

  // ---------- Competitor ads (latest competitor_ads run) ----------
  const aLast = latestId(ads);
  const adRows = ads.filter(r => String(r.run_id) === aLast);
  const countries = [...new Set(adRows.map(r => r.country))]
    .map(c => ({ code: c, name: COUNTRY_NAMES[c] || c,
      rows: adRows.filter(r => r.country === c).map(r => ({ brand: r.brand, active: Number(r.active_ads) || 0, fresh: Number(r.new_ads) || 0 }))
        .sort((a, b) => b.active - a.active) }))
    .map(c => ({ ...c, total: c.rows.reduce((s, r) => s + r.active, 0) }))
    .sort((a, b) => b.total - a.total);
  const adsData = aLast ? { run: aLast, days: num(adRows[0]?.period_days), countries } : null;

  // ---------- Action list (latest action_items run) ----------
  const acLast = latestId(actionRows);
  const actionList = acLast ? { run: acLast, items: actionRows.filter(r => String(r.run_id) === acLast)
    .sort((a, b) => Number(a.rank) - Number(b.rank))
    .map(r => ({ priority: r.priority, title: r.title, owner: r.owner, evidence: r.evidence, next: r.next_step, area: r.area, guess: truthy(r.is_guess) })) } : null;

  // ---------- Status lights ----------
  const age = d => (d ? (now - d) / 36e5 : Infinity);
  const sources = [
    ['health', 'SEO health monitor', toDate(seoLast)], ['markets', 'Market watchdog', toDate(mLast)],
    ['keywords', 'Keyword clustering', keywords.lastClustered], ['ads', 'Competitor ads', toDate(aLast)],
    ['serp', 'SERP watch', toDate(sLast)], ['actions', 'Action list', toDate(acLast)],
  ];
  const status = sources.map(([key, name, d]) => ({ key, name, when: whenLabel(d, now), ok: age(d) <= MAX_AGE[key] }));

  // ---------- Budgets ----------
  // Gemini has no usage API on the free tier: estimated from today's runs (1 request per clustering or ads run,
  // about 4 per action-list run)
  const today = d => d && berlin(d, { year: 'numeric', month: '2-digit', day: '2-digit' }) === berlin(now, { year: 'numeric', month: '2-digit', day: '2-digit' });
  const clusterRunsToday = new Set(sheet.map(r => r['Clustered at (UTC)']).filter(s => today(toDate(s)))).size;
  const adsRunsToday = runIds(ads).filter(id => today(toDate(id))).length;
  const actionRunsToday = runIds(actionRows).filter(id => today(toDate(id))).length;
  const geminiUsed = clusterRunsToday + adsRunsToday + 4 * actionRunsToday;
  const budgets = { gemini: { used: geminiUsed, limit: cfg.geminiDailyLimit }, dataforseo: { balance: typeof inp.dataForSeoBalance === "number" ? Math.round(inp.dataForSeoBalance * 100) / 100 : null } };

  // ---------- Headline and key figures (fixed sentence patterns, filled with the numbers above) ----------
  const ours = sov && sov.brands.find(b => b.brand === us);
  const leader = sov && sov.brands[0];
  const second = sov && sov.brands.find(b => b.brand !== us);
  let title = 'SEO status';
  const lines = [];
  if (ours && leader) {
    const rank = sov.brands.indexOf(ours) + 1;
    title = leader.brand === us ? `${us} leads organic share of voice` : `${leader.brand} leads organic share of voice, ${us} is #${rank}`;
    lines.push(`${us} holds ${ours.share}% of estimated top-10 clicks` +
      (leader.brand === us && second && second.share > 0 ? `, ${round1(ours.share / second.share)}× ${second.brand} (${second.share}%).` : '.'));
  }
  if (rankings) lines.push(`In the top 10 for ${rankings.top10} of ${rankings.keywords} keywords and cited in ${rankings.aiCited} AI Overviews.`);
  if (health) lines.push(`The last health check found problems on ${health.withProblems} of ${health.pages} pages${health.criticalChanges ? `, with ${health.criticalChanges} critical ${health.criticalChanges === 1 ? 'change' : 'changes'}` : ''}.`);

  const prevOurs = sov && sov.previous && sov.previous.find(b => b.brand === us);
  const kpis = [];
  if (ours) kpis.push({ label: 'Share of voice', value: `${ours.share}%`, warn: false,
    note: prevOurs ? `${ours.share >= prevOurs.share ? '+' : ''}${round1(ours.share - prevOurs.share)} pts since last run`
      : second ? `${second.brand}: ${second.share}%` : '' });
  if (rankings) {
    kpis.push({ label: `${us} in top 10`, value: `${rankings.top10} / ${rankings.keywords}`,
      note: `${rankings.top3} in the top 3${rankings.inBlocks ? ` · ${rankings.inBlocks} more in Google's carousel or map` : ''}`, warn: false });
    kpis.push({ label: 'Cited in AI Overviews', value: `${rankings.aiCited} / ${rankings.keywords}`, note: `AI Overview on ${rankings.aiPresent} of ${rankings.keywords}`, warn: rankings.aiCited < rankings.aiPresent / 2 });
  }
  if (health) kpis.push({ label: 'Pages with problems', value: `${health.withProblems} / ${health.pages}`,
    note: health.topIssue ? `${health.topIssue.pages}× ${health.topIssue.text}` : 'no open problems', warn: health.withProblems > 0 });

  return {
    generatedAt: now.toISOString(), generatedLabel: whenLabel(now, now), brand: us, site: cfg.site,
    week: `Week of ${berlin(now, { day: 'numeric', month: 'short', year: 'numeric' })}`,
    headline: { title, text: lines.join(' ') },
    status, kpis, health, markets: marketList, rankings, sov, keywords, ads: adsData, actions: actionList, budgets,
    redirectFormUrl: cfg.redirectFormUrl || '',
  };
}
