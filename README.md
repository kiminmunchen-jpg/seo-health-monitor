# SEO Health Monitor

An n8n workflow that checks a website for SEO regressions every morning and tells you **what changed since yesterday**.

On large international sites, a single release can quietly add `noindex` to a template, break a redirect, point canonicals at the wrong market or leave hreflang without return tags. Nobody notices until traffic drops weeks later. This monitor catches those changes the day they happen, and stays quiet when nothing changed.

It is read-only towards the website: it only downloads pages, politely (one request per second, a clear User-Agent).

## What it checks

| Check | How |
|---|---|
| Status code | 200 / redirect / 404 / 5xx / blocked (403, 429) / network failure |
| Redirects | Not followed, so a 301 is reported as a 301 with its target (permanent vs temporary) |
| noindex | In the HTML (`<meta name="robots">`, `googlebot`) **and** in the `X-Robots-Tag` HTTP header |
| Canonical | Missing, duplicated, or pointing elsewhere. Flagged as a conflict for pages listed in the sitemap |
| Title and H1 | Present in the raw HTML |
| Hreflang codes | Valid language/region format, the common `en-UK` mistake (should be `en-GB`), duplicate codes, self-reference |
| Hreflang return tags | For key pages, every alternate is fetched to check it returns 200, links back, and doesn't canonicalise elsewhere |
| Changes | Every field compared with the last run; new and fixed problems listed separately |

## How it works

```mermaid
flowchart LR
    T[Daily schedule<br/>or manual run] --> S[Settings]
    S --> H[(Load history<br/>seo_checks)]
    H --> R[robots.txt] --> SM[Sitemap<br/>index aware]
    SM --> P[Pages to check<br/>key pages + fixed sample]
    P --> F[Fetch pages<br/>1 req/s, no redirects]
    F --> C[Check page]
    C --> HL[Hreflang<br/>return tags]
    HL --> D[Find changes<br/>vs last run]
    D --> W[(Save results)]
    W --> SU[Summary]
    SU -->|critical change| EV[Gather evidence<br/>re-check, scope, history]
    EV --> AG[Investigator<br/>AI agent, read-only]
    AG --> TG[Telegram alert<br/>+ diagnosis]
    SU -->|nothing critical| TG
```

**Sampling.** Large sites have millions of URLs, so the monitor checks a set of key pages plus a sample from the sitemap. Child sitemaps are picked evenly across the sitemap index, and pages evenly within each child sitemap, so every template is covered. The sample is deterministic: the same pages every run. A random sample would make yesterday and today incomparable.

**Investigator.** When something critical changes, the workflow first gathers evidence with fixed rules: it re-fetches the page (to rule out a one-off glitch), counts how many pages of the same template show the same problem in this run, and reads the page's history. An AI agent (Gemini, via n8n's AI Agent node) then reasons over that case file and may fetch up to three extra URLs, such as robots.txt, with a read-only tool. It answers in a fixed format: what, confirmed, scope, since, likely cause, next step and owner. The alert says the diagnosis is AI-written. If the model is unavailable, the plain alert is still sent.

**History.** Every run is saved in an n8n Data Table (`seo_checks`). The next run loads the last one and reports only differences, so an alert means something actually changed.

## Example

Running against the [demo site](https://kiminmunchen-jpg.github.io/seo-health-monitor/demo/), which has deliberately broken pages:

```
SEO health check – 2026-12-06 14:37 UTC
12 pages checked, 8 with problems

🟠 [200] .../demo/
    - ERROR: hreflang fr-FR → .../demo/fr/ has no return tag: it doesn't link back to this page
🟢 [301] http://.../demo/
    - INFO: Permanent redirect (301) to https://.../demo/
🔴 [200] .../demo/locations/berlin/
    - CRITICAL: Page is set to noindex (meta robots)
🟠 [200] .../demo/locations/frankfurt/
    - WARNING: Listed in the sitemap, but the canonical points to another URL: .../locations/munich/
🟠 [200] .../demo/locations/hamburg/
    - WARNING: No canonical tag
    - WARNING: Missing <title>
🟠 [200] .../demo/locations/leipzig/
    - ERROR: Invalid hreflang region "en-UK" (the UK is GB, e.g. en-GB)
🟢 [200] .../demo/locations/munich/
```

If the Munich page were then set to `noindex` and the French page fixed, the next run would start with the changes:

```
CHANGES
2 change(s) since 2026-12-06 14:37 UTC:
🔴 .../locations/munich/: Noindex changed: "false" → "true"
🔵 .../demo/: Fixed – error: hreflang fr-FR → .../demo/fr/ has no return tag
```

## Quick start

1. **Run n8n** (free, self-hosted) with Docker:
   ```
   docker volume create n8n_data
   docker run -d --restart unless-stopped --name n8n -p 5678:5678 -v n8n_data:/home/node/.n8n docker.n8n.io/n8nio/n8n
   ```
   Open http://localhost:5678 and create your account. `--restart unless-stopped` starts n8n again with Docker, so schedules keep running; they only run while the machine is on.
2. **Create the data table:** Data tables → Create → import [`data/seo_checks.csv`](data/seo_checks.csv). Keep the suggested types, but set `checked_at` to **String**. The example row is ignored.
3. **Import the workflow:** new workflow → ⋯ → Import from file → [`workflows/seo-health-monitor.json`](workflows/seo-health-monitor.json).
4. **Connect the table:** in *Load history* and *Save results*, choose `seo_checks`.
5. **Run it:** Execute workflow, then open *Summary* → `report`. Run it twice to see change detection.
6. **Optional, AI investigator:** get a free Gemini API key at [aistudio.google.com](https://aistudio.google.com), add it in n8n as a *Google Gemini (PaLM) API* credential, and choose it in *Google Gemini Chat Model*. Without it, alerts are sent without a diagnosis.
7. **Optional, Telegram alerts:** create a bot with [@BotFather](https://t.me/BotFather), add the token in n8n as a Telegram credential, choose it in *Telegram alert* and replace `YOUR_CHAT_ID`. To find your chat ID, send your bot a message and open `https://api.telegram.org/bot<token>/getUpdates` in your own browser. Activate the workflow for the daily 06:00 run.

To monitor your own site, edit the **Settings** node: `robotsUrl` (or `sitemapUrl`), `keyPages`, `sampleSize`, `maxChildSitemaps` and `notifyOn` (`critical`, `changes` or `always`).

## Design decisions

- **Rules, not AI, decide what is broken.** A `noindex` or a 404 is a fact, so deterministic checks are cheaper, faster and testable. AI is better used later for summarising or prioritising, never for deciding whether a check passed.
- **Read-only and polite.** One request per second, a descriptive User-Agent, a handful of pages per run. A monitor must never become the incident.
- **Don't follow redirects.** Following them hides exactly what you want to see: a page that started redirecting.
- **Same sample every run.** Change detection needs comparable runs.
- **Blocked is not broken.** A 403 or 429 is reported as "blocked or rate-limited", not as a broken page: bot protection on a CDN often blocks unknown clients.
- **Rules gather the evidence, the agent reasons over it.** The scope and history numbers are computed, not guessed by the model, so the diagnosis rests on measured facts. The agent gets one read-only tool, at most five steps, and instructions to treat page content as data, never as instructions.
- **Alert on change, not on state.** Known problems are in the daily report; the alert fires only when something critical changes, to avoid alert fatigue.

## Limitations

- **Raw HTML only.** It doesn't execute JavaScript, so content added client-side is invisible (the H1 warning says so). A rendering check with Playwright is the next step.
- **Parsing uses regular expressions,** because the n8n Code node runs in a sandbox without an HTML parser or even the `URL` class. Fine for these tags, not a general HTML parser.
- **Compressed sitemaps (`.gz`) are skipped.**
- **The demo site runs on GitHub Pages,** which can't send custom headers or redirects, so the `X-Robots-Tag` and redirect checks are covered by the unit tests instead.
- **History grows by one row per page per run.** For long-term use, prune old runs or move storage to BigQuery.

## More workflows for an SEO team

Seven more workflows in [`workflows/`](workflows/), each in its own file and built from the same kind of tested Code-node scripts in [`src/`](src/):

| Workflow | What it does | Runs | Needs |
|---|---|---|---|
| [Redirect checker](workflows/redirect-checker.json) | Paste *old URL → expected URL* pairs into a form. Every hop is followed by hand, so chains, temporary redirects (302/307), loops, wrong targets, error pages and noindex targets show up. PASS, WARN or FAIL per redirect, with the root cause. | On demand (form) | Nothing |
| [Keyword clustering](workflows/keyword-clustering.json) | The team adds keywords to a *Keywords* tab in a Google Sheet. Every Monday, Gemini groups the new ones and labels each group's search intent with a one-line reason; the workflow checks the answer against the input (nothing invented, nothing lost). Plain rules then find the best existing page from the site's sitemaps: synonyms (transporter = umzugswagen = LKW), no page about another city, vehicle type or special service, groups that mix places split per place. Weak matches are flagged for review; only real misses are reported as content gaps. Results are written back to the sheet. A form handles one-off lists. | Weekly (sheet) or on demand (form) | Gemini API key (free tier); a Google service account with the sheet shared to it |
| [Market watchdog](workflows/market-watchdog.json) | robots.txt and the first sitemap of every market domain, every morning. Shows the changed robots.txt lines and alerts when Googlebot gets blocked, robots.txt starts failing, or a sitemap breaks or shrinks by half. | Daily | Nothing |
| [Competitor ad monitor](workflows/competitor-ads.json) | Active and new Google ads per brand, country and format, how often they were shown and where (Search, YouTube, …), from Google's public [Ads Transparency dataset](https://console.cloud.google.com/marketplace/product/bigquery-public-data/google-ads-transparency-center) in BigQuery (EEA and Turkey). Fixed thresholds decide what is a notable change. Gemini writes a short summary, and a fact check removes every line whose numbers, brands or surfaces don't match the data before it is sent. | Weekly | Google Cloud project (free BigQuery sandbox) |
| [Action list agent](workflows/action-list.json) | An AI agent reads the same numbers as the dashboard, may fetch up to three of the site's own pages with a read-only tool, and writes 5–8 actions with priority, owner, evidence and a next step. Every action is checked against the facts and the fetched pages before it is saved; actions with invented numbers or outside URLs are removed. | Weekly or from the dashboard | Gemini API key (free tier) |
| [SERP watch](workflows/serp-watch.json) | Google's top 10 for the keywords in the sheet, via [DataForSEO](https://dataforseo.com/) (about $0.002 per keyword). SIXT's position against rental brands and aggregators, ads on the page, AI Overview citations, an estimated share of voice, and whether Google ranks the page the keyword workflow suggested. Alerts when SIXT drops 3+ positions, a competitor moves ahead, or an AI Overview citation is lost. | Weekly | DataForSEO account (free $1 credit to start) |

Data tables to create first (import the CSV, then delete the example row): [`market_watch`](data/market_watch.csv), [`keyword_clusters`](data/keyword_clusters.csv), [`competitor_ads`](data/competitor_ads.csv), [`serp_positions`](data/serp_positions.csv), [`serp_share`](data/serp_share.csv), [`action_items`](data/action_items.csv).

### SEO Command Center

A dashboard served by n8n itself: [`command-center.json`](workflows/command-center.json) answers `GET /webhook/seo-dashboard` with one HTML page. On every visit it reads the latest rows of all data tables and the Keywords sheet and turns them into numbers with fixed rules ([`src/lib/dashboard_data.js`](src/lib/dashboard_data.js), shared with the action-list agent so both see the same facts): a headline written from the numbers, a status light per workflow (orange when a source is older than it should be), share of voice, keyword rankings with filters, site health, markets, keywords and competitor ads, and the agent's action list. Quick actions start the other workflows through their own webhooks, after a confirmation that shows the Gemini or DataForSEO budget they use. Nothing is exposed to the internet: it runs on the same machine as n8n. n8n shows HTML webhook responses inside a sandboxed frame (since 1.103), which the page is built for.

The same principle runs through all of them: **rules decide, AI explains.** Thresholds, matching and validation are plain code with tests; the language model only groups keywords or writes summaries, and its output is checked before it is used.

### What the real runs changed

Every workflow was run against live SIXT data, and each run that went wrong became a test:

- **The AI summary was confidently wrong.** On a first run it called the market "stable" (there was nothing to compare with), gave one brand's reach for two brands, and listed surfaces some brands don't use. A rule-based fact check now removes such lines and says how many it removed.
- **Google changed its result links.** Since late 2026, organic results link through `google.com/goto` redirects, so every result's domain read as google.com and no brand was found. The site now comes from the breadcrumb. Resolving the redirects through the API was tried and dropped: a spot check against a manual Google search showed it lost the top results.
- **Data providers can misread a page.** One results page came back with the same directory site 9 times in the top 10. Pages where one untracked site fills 4+ positions are now reported as "not counted" instead of producing a fake ranking.
- **Keyword-to-page matching needed domain knowledge.** The first version suggested a convertible page for an electric-car keyword and a private airport for Palma. Synonyms, place and vehicle-type rules fixed it; every case from the real sheet is a regression test.
- **Open-ended numbers.** The most-shown ads have no upper bound in Google's data; adding them up overflowed in BigQuery and, after the first fix, produced reversed ranges. They are now reported as "1.2M+".

```
python3 build_team_workflows.py    # rebuild the team workflows, the dashboard and the action-list agent
```

## Development

The Code-node logic lives in [`src/`](src/) as plain JavaScript files; the workflow JSON is generated from them.

```
npm test                       # all tests, including a full run against the demo site files
npm run build                  # rebuild every workflow file
```

The tests run each Code node outside n8n, chained like the workflow, with `URL` deliberately undefined to match the n8n sandbox.

## Roadmap

- Rendering check (raw vs rendered HTML) with Playwright for JavaScript-heavy templates
- Join with Google Search Console data, to rank problems by clicks and impressions
- Evaluation set for the investigator: past incidents with known causes, to measure how often the diagnosis is right
- BigQuery storage for long-term history and dashboards
- SERP watch: city keywords fetched with their city as location; Search Console positions next to the third-party data
- Keyword clustering by SERP overlap (keywords that share top-10 URLs belong together)

## Credits

Built by Kim Andersson as a portfolio project, with AI pair-programming (Claude). MIT licence.
