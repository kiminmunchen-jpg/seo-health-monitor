"""Builds the SEO team workflows (and the dashboard and action-list agent) from the Code-node scripts in src/.

    python3 build_team_workflows.py          -> workflows/<name>.json (no credentials, for GitHub)
    python3 build_team_workflows.py local    -> workflows/local/<name>.json (your credentials, not committed)

Edit the scripts in src/, run the tests (npm test), then rebuild: the JSON files are generated.
"""
import json
import re
import sys
import uuid
from pathlib import Path

ROOT = Path(__file__).parent
SRC = ROOT / "src"
LOCAL_CONFIG = ROOT / "workflows" / "local" / "config.json"

WATCHED_DOMAINS = ["www.sixt.de", "www.sixt.co.uk", "www.sixt.com", "www.sixt.fr", "www.sixt.it",
                   "www.sixt.es", "www.sixt.nl", "www.sixt.at", "www.sixt.ch"]

NAVY_NOTE = 7  # sticky note colour


def fixed_id(name):
    """A stable UUID per webhook or form, so its URL doesn't change between imports."""
    return str(uuid.uuid5(uuid.NAMESPACE_URL, "seo-health-monitor/" + name))


def script(name, replacements=None):
    code = (SRC / name).read_text(encoding="utf-8")
    code = re.sub(r"^// @include (\S+)\s*$", lambda m: (SRC / m.group(1)).read_text(encoding="utf-8"), code, flags=re.M)
    for old, new in (replacements or {}).items():
        code = code.replace(old, new)
    return code


class Flow:
    def __init__(self, name, local):
        self.name, self.local, self.nodes, self.edges, self.x = name, local, [], [], 0

    def add(self, node, x, y):
        node.setdefault("id", f"n{len(self.nodes) + 1}")
        node["position"] = [x, y]
        self.nodes.append(node)
        return node["name"]

    def code(self, name, file, x, y, replacements=None, **extra):
        return self.add({"name": name, "type": "n8n-nodes-base.code", "typeVersion": 2,
                         "parameters": {"jsCode": script(file, replacements)}, **extra}, x, y)

    def manual(self, x, y, name="Run manually"):
        return self.add({"name": name, "type": "n8n-nodes-base.manualTrigger", "typeVersion": 1, "parameters": {}}, x, y)

    def schedule(self, name, rule, x, y):
        return self.add({"name": name, "type": "n8n-nodes-base.scheduleTrigger", "typeVersion": 1.2,
                         "parameters": {"rule": {"interval": [rule]}}}, x, y)

    def if_true(self, name, expression, x, y):
        return self.add({"name": name, "type": "n8n-nodes-base.if", "typeVersion": 2.2, "parameters": {
            "conditions": {"options": {"caseSensitive": True, "leftValue": "", "typeValidation": "loose", "version": 2},
                           "conditions": [{"id": f"c{len(self.nodes)}", "leftValue": expression, "rightValue": "",
                                           "operator": {"type": "boolean", "operation": "true", "singleValue": True}}],
                           "combinator": "and"}, "options": {}}}, x, y)

    def table(self, name, operation, x, y, **extra):
        params = {"operation": operation, "dataTableId": {"__rl": True, "mode": "list", "value": ""}}
        if operation == "get":
            params["returnAll"] = True
        else:
            params["columns"] = {"mappingMode": "autoMapInputData", "value": {}, "matchingColumns": [], "schema": []}
            params["options"] = {}
        return self.add({"name": name, "type": "n8n-nodes-base.dataTable", "typeVersion": 1, "parameters": params, **extra}, x, y)

    def form_trigger(self, name, title, description, fields, x, y, webhook_id=None):
        node = {"name": name, "type": "n8n-nodes-base.formTrigger", "typeVersion": 2.7, "parameters": {
            "formTitle": title, "formDescription": description,
            "formFields": {"values": fields}, "options": {}}}
        if webhook_id:
            node["webhookId"] = webhook_id  # fixed, so the dashboard can link to /form/<id>
        return self.add(node, x, y)

    def webhook(self, name, path, x, y, method="POST", respond="onReceived"):
        # Fixed path and webhookId: the dashboard calls http://localhost:5678/webhook/<path> (workflow must be active)
        return self.add({"name": name, "type": "n8n-nodes-base.webhook", "typeVersion": 2, "webhookId": fixed_id(path),
                         "parameters": {"httpMethod": method, "path": path, "responseMode": respond, "options": {}}}, x, y)

    def respond_html(self, name, body_expr, x, y):
        return self.add({"name": name, "type": "n8n-nodes-base.respondToWebhook", "typeVersion": 1.1, "parameters": {
            "respondWith": "text", "responseBody": body_expr,
            "options": {"responseHeaders": {"entries": [{"name": "Content-Type", "value": "text/html; charset=utf-8"},
                                                        {"name": "Cache-Control", "value": "no-store"}]}}}}, x, y)

    def fetch_tool(self, name, x, y):
        return self.add({"name": name, "type": "n8n-nodes-base.httpRequestTool", "typeVersion": 4.5, "parameters": {
            "toolDescription": ("Fetch one page of the brand's own website with a GET request (read-only) and return it. "
                                "Use it to check a page's title, canonical, headings or content before recommending a change."),
            "url": "={{ $fromAI('url', 'The full URL to fetch, on a sixt domain, e.g. https://www.sixt.de/mietwagen/', 'string') }}",
            "sendHeaders": True,
            "headerParameters": {"parameters": [{"name": "User-Agent", "value": "SEO-Health-Monitor/0.5 (+https://github.com/kiminmunchen-jpg/seo-health-monitor)"}]},
            "optimizeResponse": True, "responseType": "html", "cssSelector": "body", "onlyContent": True,
            "truncateResponse": True, "maxLength": 8000,  # page text only, shortened: keeps the agent's token use low
            "options": {"timeout": 10000}}}, x, y)

    def form_end(self, name, title, message, x, y):
        return self.add({"name": name, "type": "n8n-nodes-base.form", "typeVersion": 2.6, "parameters": {
            "operation": "completion", "completionTitle": title, "completionMessage": message, "options": {}}}, x, y)

    def gemini(self, name, x, y):
        node = {"name": name, "type": "@n8n/n8n-nodes-langchain.lmChatGoogleGemini", "typeVersion": 1.2,
                "parameters": {"options": {"temperature": 0.1}}}
        if self.local.get("googlePalmApi"):
            node["credentials"] = {"googlePalmApi": self.local["googlePalmApi"]}
        return self.add(node, x, y)

    def agent(self, name, prompt_expr, instructions_file, x, y, max_iterations=3, steps=False):
        options = {"systemMessage": (SRC / instructions_file).read_text(encoding="utf-8"), "maxIterations": max_iterations}
        if steps:
            options["returnIntermediateSteps"] = True
        return self.add({"name": name, "type": "@n8n/n8n-nodes-langchain.agent", "typeVersion": 3.1, "onError": "continueRegularOutput",
                         "parameters": {"promptType": "define", "text": prompt_expr, "options": options}}, x, y)

    def sheets(self, name, operation, sheet_name, x, y, matching_column=None, **extra):
        params = {"authentication": "serviceAccount", "operation": operation,
                  "documentId": {"__rl": True, "mode": "id", "value": self.local.get("spreadsheetId", "YOUR_SPREADSHEET_ID")},
                  "sheetName": {"__rl": True, "mode": "name", "value": sheet_name}, "options": {}}
        if operation == "update":
            params["columns"] = {"mappingMode": "autoMapInputData", "value": {}, "matchingColumns": [matching_column], "schema": []}
        node = {"name": name, "type": "n8n-nodes-base.googleSheets", "typeVersion": 4.5, "parameters": params, **extra}
        if self.local.get("googleApi"):
            node["credentials"] = {"googleApi": self.local["googleApi"]}
        return self.add(node, x, y)

    def http_basic(self, name, method, url, body_expr, x, y, cred_key):
        node = {"name": name, "type": "n8n-nodes-base.httpRequest", "typeVersion": 4.2, "onError": "continueRegularOutput",
                "parameters": {"method": method, "url": url, "authentication": "genericCredentialType",
                               "genericAuthType": "httpBasicAuth", "sendBody": True, "specifyBody": "json", "jsonBody": body_expr,
                               "options": {"batching": {"batch": {"batchSize": 5, "batchInterval": 1000}}}}}
        if self.local.get(cred_key):
            node["credentials"] = {"httpBasicAuth": self.local[cred_key]}
        return self.add(node, x, y)

    def telegram(self, name, text_expr, x, y, html=False):
        fields = {"appendAttribution": False}
        if html:
            fields["parse_mode"] = "HTML"
        return self.add({"name": name, "type": "n8n-nodes-base.telegram", "typeVersion": 1.2, "parameters": {
            "chatId": self.local.get("telegramChatId", "YOUR_CHAT_ID"), "text": text_expr,
            "additionalFields": fields}}, x, y)

    def note(self, text, x, y, width=900, height=240):
        return self.add({"name": f"Note {len(self.nodes) + 1}", "type": "n8n-nodes-base.stickyNote", "typeVersion": 1,
                         "parameters": {"content": text, "width": width, "height": height, "color": NAVY_NOTE}}, x, y)

    def link(self, source, target, output=0, kind="main"):
        self.edges.append((source, output, target, kind))

    def chain(self, *names):
        for a, b in zip(names, names[1:]):
            self.link(a, b)

    def export(self):
        names = {n["name"] for n in self.nodes}
        connections = {}
        for source, out, target, kind in self.edges:
            assert source in names and target in names, (self.name, source, target)
            outs = connections.setdefault(source, {}).setdefault(kind, [])
            while len(outs) <= out:
                outs.append([])
            outs[out].append({"node": target, "type": kind, "index": 0})
        return {"name": self.name, "nodes": self.nodes, "connections": connections,
                "settings": {"executionOrder": "v1"}, "pinData": {}}


def redirect_checker(local):
    f = Flow("SEO – Redirect checker", local)
    f.note("## Redirect and migration checker\nPaste old URL → expected new URL pairs into the form (or run the example). "
           "Every hop is followed by hand, one request at a time, so chains, temporary redirects and loops show up. "
           "Each redirect gets PASS, WARN or FAIL with the reason.\n\n**Form address:** open *Redirect form* → *Test URL*.",
           0, -320, 1000, 220)
    form = f.form_trigger("Redirect form", "Redirect check",
                          "One redirect per line: the old URL, then the URL it should end at (comma, tab or arrow between them).",
                          [{"fieldLabel": "Redirect map", "fieldType": "textarea", "requiredField": True,
                            "placeholder": "https://old.example.com/a, https://www.example.com/a"}], 0, 0,
                          webhook_id=fixed_id("redirect-form"))
    manual = f.manual(0, 200, "Run with example")
    example = f.code("Example redirects", "redirects/sample_map.js", 220, 200)
    read = f.code("Read redirect map", "redirects/parse_map.js", 440, 100)
    follow = f.code("Follow redirects", "redirects/follow_redirects.js", 660, 100)
    judge = f.code("Judge redirects", "redirects/judge.js", 880, 100)
    from_form = f.if_true("Started from the form?", "={{ $('Redirect form').isExecuted }}", 1100, 100)
    end = f.form_end("Show result", "Redirect check finished", "={{ $('Judge redirects').first().json.report }}", 1320, 20)
    f.link(form, read)
    f.chain(manual, example, read, follow, judge, from_form)
    f.link(from_form, end, 0)
    return f


def keyword_clustering(local):
    from_sheet = bool(local.get("spreadsheetId"))
    f = Flow("SEO – Keyword clustering", local)
    f.note("## Keyword clustering and search intent\nGemini groups the keywords and labels each group's intent; the workflow then "
           "checks every answer against the input (nothing invented, nothing lost) and finds the best existing page for each "
           "group: the page must contain the group's distinctive word and topic word, and its URL should be mostly about the "
           "group. No good match = possible content gap.\n\n"
           + ("**Weekly (Mondays 06:30) or Execute workflow:** reads new rows from the *Keywords* tab of the SEO Overview sheet "
              "and writes the results back. **Form** (*Keyword form* → Test URL): one-off checks. Results also go to *keyword_clusters*."
              if from_sheet else
              "**Form address:** open *Keyword form* → *Test URL*. Results are saved in the data table *keyword_clusters*."),
           0, -360, 1200, 260)
    form = f.form_trigger("Keyword form", "Keyword clustering",
                          "Paste keywords (one per line, or a CSV export: the first column is used).",
                          [{"fieldLabel": "Keywords", "fieldType": "textarea", "requiredField": True},
                           {"fieldLabel": "Market", "requiredField": False, "placeholder": "Germany (German)"},
                           {"fieldLabel": "Site or pages", "fieldType": "textarea", "requiredField": False,
                            "placeholder": "https://www.example.com/  (or a sitemap URL, or a list of page URLs)"}], 0, 0)
    prepare = f.code("Prepare keywords", "keywords/prepare.js", 660, 100)
    if from_sheet:
        manual = f.manual(0, 200, "Run now (from the sheet)")
        weekly = f.schedule("Every Monday at 06:30", {"field": "weeks", "triggerAtDay": [1], "triggerAtHour": 6, "triggerAtMinute": 30}, 0, 380)
        read = f.sheets("Read keyword sheet", "read", "Keywords", 220, 290)
        pick = f.code("Pick new keywords", "keywords/pick_from_sheet.js", 440, 290)
        hook = f.webhook("Run from dashboard", "run-keywords", 0, 560)
        f.link(manual, read)
        f.link(hook, read)
        f.chain(weekly, read, pick, prepare)
    else:
        manual = f.manual(0, 220, "Run with example")
        example = f.code("Example keywords", "keywords/sample_input.js", 220, 220)
        f.chain(manual, example, prepare)
    agent = f.agent("Cluster with AI", "={{ $json.prompt }}", "keywords/ai_instructions.md", 900, 100)
    model = f.gemini("Google Gemini Chat Model", 860, 320)
    merge = f.code("Check and merge clusters", "keywords/merge_clusters.js", 1160, 100)
    match = f.code("Match pages", "keywords/match_pages.js", 1380, 100)
    rows = f.code("Rows for the table", "keywords/rows.js", 1600, -40)
    save = f.table("Save results", "insert", 1820, -40)
    report = f.code("Write report", "keywords/report.js", 1600, 300)
    from_form = f.if_true("Started from the form?", "={{ $('Keyword form').isExecuted }}", 1820, 300)
    end = f.form_end("Show result", "Keyword clustering finished", "={{ $('Write report').first().json.report }}", 2040, 240)
    f.link(form, prepare)
    f.chain(prepare, agent, merge, match, rows, save)
    f.chain(match, report, from_form)
    f.link(from_form, end, 0)
    f.link(model, agent, 0, "ai_languageModel")
    if from_sheet:
        sheet_rows = f.code("Rows for the sheet", "keywords/rows_for_sheet.js", 1600, 130)
        from_sheet_if = f.if_true("Started from the sheet?", "={{ $('Read keyword sheet').isExecuted }}", 1820, 130)
        update = f.sheets("Write results to the sheet", "update", "Keywords", 2040, 100, matching_column="Keyword")
        f.chain(match, sheet_rows, from_sheet_if)
        f.link(from_sheet_if, update, 0)
    return f


def market_watchdog(local):
    f = Flow("SEO – Market watchdog (robots.txt and sitemaps)", local)
    f.note("## robots.txt and sitemap watchdog\nEvery morning: robots.txt and the first sitemap of each market domain. "
           "Reports what changed since the last check (with the changed robots.txt lines), and alerts on anything critical: "
           "Googlebot blocked, robots.txt server errors, sitemaps failing or shrinking by half.\n\n"
           "**After import:** choose the data table *market_watch* in *Load history* and *Save results*. Domains are in *Settings*.",
           0, -340, 1100, 240)
    manual = f.manual(0, 0)
    sched = f.schedule("Every day at 06:15", {"triggerAtHour": 6, "triggerAtMinute": 15}, 0, 200)
    settings = f.code("Settings", "watchdog/settings.js", 220, 100, {"__DOMAINS__": json.dumps(WATCHED_DOMAINS, indent=4).replace("\n]", "\n  ]")})
    history = f.table("Load history", "get", 440, 100, alwaysOutputData=True)
    check = f.code("Check markets", "watchdog/check_markets.js", 660, 100)
    compare = f.code("Compare with last run", "watchdog/compare.js", 880, 100)
    rows = f.code("Prepare rows", "watchdog/prepare_rows.js", 1100, 100)
    save = f.table("Save results", "insert", 1320, 100)
    summary = f.code("Summary", "watchdog/summary.js", 1540, 100)
    send = f.if_true("Send alert?", "={{ $json.notify }}", 1760, 100)
    tg = f.telegram("Telegram alert", "={{ $json.alertText }}", 1980, 20)
    f.link(manual, settings)
    f.chain(sched, settings, history, check, compare, rows, save, summary, send)
    f.link(send, tg, 0)
    return f


def competitor_ads(local):
    f = Flow("SEO – Competitor ad monitor", local)
    f.note("## Competitor ad monitor (Google Ads Transparency, BigQuery)\nWeekly: active and new Google ads per brand, country and "
           "format from Google's public Ads Transparency dataset (EEA and Turkey). Fixed thresholds decide what counts as a notable "
           "change; Gemini only writes the summary. No keywords, spend or rankings: this data doesn't have them.\n\n"
           "**After import:** choose *competitor_ads* in *Load history* and *Save results*, your service-account credential in "
           "*BigQuery*, and set your project ID in *Settings*.", 0, -360, 1200, 260)
    manual = f.manual(0, 0)
    sched = f.schedule("Every Monday at 07:10", {"field": "weeks", "triggerAtDay": [1], "triggerAtHour": 7, "triggerAtMinute": 10}, 0, 200)
    settings = f.code("Settings", "competitors/settings.js", 220, 100, {"'__PROJECT_ID__'": json.dumps(local.get("bigQueryProjectId", "YOUR_PROJECT_ID"))})
    history = f.table("Load history", "get", 440, 100, alwaysOutputData=True)
    query = f.code("Build query", "competitors/build_query.js", 660, 100)
    bq = {"name": "BigQuery", "type": "n8n-nodes-base.googleBigQuery", "typeVersion": 2.2, "alwaysOutputData": True,
          "parameters": {"authentication": "serviceAccount", "operation": "executeQuery",
                         "projectId": {"__rl": True, "mode": "id", "value": local.get("bigQueryProjectId", "YOUR_PROJECT_ID")},
                         "sqlQuery": "={{ $json.sql }}", "options": {}}}
    if local.get("googleApi"):
        bq["credentials"] = {"googleApi": local["googleApi"]}
    bigquery = f.add(bq, 880, 100)
    group = f.code("Group by brand", "competitors/aggregate.js", 1100, 100)
    compare = f.code("Compare with last week", "competitors/compare.js", 1320, 100)
    rows = f.code("Prepare rows", "competitors/prepare_rows.js", 1540, 100)
    save = f.table("Save results", "insert", 1760, 100)
    summary = f.code("Summary", "competitors/summary.js", 1980, 100)
    analyst = f.agent("Analyst", "={{ $json.prompt }}", "competitors/ai_instructions.md", 2200, 100)
    model = f.gemini("Google Gemini Chat Model", 2160, 320)
    check = f.code("Check AI summary", "competitors/check_summary.js", 2440, 100)
    message = f.code("Build message", "competitors/message.js", 2660, 100)
    send = f.if_true("Send message?", "={{ $('Summary').first().json.notify }}", 2880, 100)
    tg = f.telegram("Telegram summary", "={{ $('Build message').first().json.message }}", 3100, 20, html=True)
    f.link(manual, settings)
    f.chain(sched, settings, history, query, bigquery, group, compare, rows, save, summary, analyst, check, message, send)
    f.link(send, tg, 0)
    f.link(model, analyst, 0, "ai_languageModel")
    return f


def serp_watch(local):
    f = Flow("SEO – SERP watch (rankings vs competitors)", local)
    f.note("## SERP watch: who ranks where\nEvery Monday: Google's top 10 for the keywords in the *Keywords* sheet (one market, "
           "max 40 keywords), via DataForSEO Live (about $0.002 per keyword). Tracks SIXT's position against rental competitors "
           "and aggregators, ads on the page and AI Overview citations. Rules decide what counts as a change: "
           "SIXT down 3+ positions, a competitor moving ahead, a lost AI Overview citation.\n\n"
           "**After import:** choose your *DataForSEO* Basic Auth credential in *Google top 10 (DataForSEO)*, and the data table "
           "*serp_positions* in *Load history* and *Save results*, and *serp_share* in *Save share of voice*. "
           "Choose the DataForSEO credential in *Confirm with second fetch* too: every keyword with a change is fetched "
           "once more, and only changes both fetches agree on are reported. "
           "Market, brands and the keyword limit are in *Settings*.",
           0, -380, 1300, 280)
    manual = f.manual(0, 0, "Run now")
    hook = f.webhook("Run from dashboard", "run-serp", 0, 400)
    weekly = f.schedule("Every Monday at 07:30", {"field": "weeks", "triggerAtDay": [1], "triggerAtHour": 7, "triggerAtMinute": 30}, 0, 200)
    settings = f.code("Settings", "serp/settings.js", 220, 100)
    read = f.sheets("Read keyword sheet", "read", "Keywords", 440, 100)
    pick = f.code("Pick keywords", "serp/pick_keywords.js", 660, 100)
    serp = f.http_basic("Google top 10 (DataForSEO)", "POST", "https://api.dataforseo.com/v3/serp/google/organic/live/advanced",
                        "={{ JSON.stringify($json.body) }}", 880, 100, "dataForSeo")
    results = f.code("Read results", "serp/read_results.js", 1100, 100)
    history = f.table("Load history", "get", 1320, 100, alwaysOutputData=True)
    compare = f.code("Compare with last run", "serp/compare.js", 1540, 100)
    anything = f.if_true("Anything to confirm?", "={{ $json.changes.length > 0 }}", 1760, 100)
    requests = f.code("Confirm requests", "serp/confirm_requests.js", 1980, -20)
    again = f.http_basic("Confirm with second fetch", "POST", "https://api.dataforseo.com/v3/serp/google/organic/live/advanced",
                         "={{ JSON.stringify($json.body) }}", 2200, -20, "dataForSeo")
    apply = f.code("Apply confirmations", "serp/apply_confirmations.js", 2420, 100)
    rows = f.code("Prepare rows", "serp/prepare_rows.js", 2640, -100)
    save = f.table("Save results", "insert", 2860, -100)
    sheet_rows = f.code("Rows for the sheet", "serp/rows_for_sheet.js", 2640, 100)
    write = f.sheets("Write rankings to the sheet", "update", "Keywords", 2860, 100, matching_column="Keyword")
    summary = f.code("Summary", "serp/summary.js", 2640, 300)
    send = f.if_true("Send message?", "={{ $json.notify }}", 2860, 300)
    tg = f.telegram("Telegram summary", "={{ $('Summary').first().json.message }}", 3080, 240, html=True)
    share = f.code("Share rows", "serp/share_rows.js", 2860, 480)
    save_share = f.table("Save share of voice", "insert", 3080, 480)
    f.link(manual, settings)
    f.link(hook, settings)
    f.chain(summary, share, save_share)
    f.chain(weekly, settings, read, pick, serp, results, history, compare, anything, requests, again, apply, rows, save)
    f.link(anything, apply, 1)  # nothing changed: no second fetch
    f.chain(apply, sheet_rows, write)
    f.chain(apply, summary, send)
    f.link(send, tg, 0)
    return f


def load_tables(f, x, y):
    """The data-table and sheet reads shared by the dashboard and the action-list agent (each runs once)."""
    names = []
    for i, table in enumerate(["seo_checks", "market_watch", "competitor_ads", "serp_positions", "serp_share", "action_items"]):
        names.append(f.table(f"Load {table}", "get", x + 220 * i, y, alwaysOutputData=True, executeOnce=True))
    names.append(f.sheets("Read keyword sheet", "read", "Keywords", x + 220 * 6, y, alwaysOutputData=True, executeOnce=True))
    return names


def command_center(local):
    f = Flow("SEO – Command Center (dashboard)", local)
    f.note("## SEO Command Center\nOpen **http://localhost:5678/webhook/seo-dashboard** (the workflow must be active). "
           "Every visit reads the latest rows from the data tables and the Keywords sheet, turns them into numbers with "
           "fixed rules (src/lib/dashboard_data.js) and returns the page.\n\n"
           "**After import:** in each *Load …* node choose the data table with the same name; in *DataForSEO credit* "
           "choose your DataForSEO Basic Auth credential. Then switch the workflow to **Active**.",
           0, -380, 1300, 240)
    hook = f.webhook("Open dashboard", "seo-dashboard", 0, 100, method="GET", respond="responseNode")
    loads = load_tables(f, 220, 100)
    credit = {"name": "DataForSEO credit", "type": "n8n-nodes-base.httpRequest", "typeVersion": 4.2,
              "onError": "continueRegularOutput", "executeOnce": True, "alwaysOutputData": True,
              "parameters": {"method": "GET", "url": "https://api.dataforseo.com/v3/appendix/user_data",
                             "authentication": "genericCredentialType", "genericAuthType": "httpBasicAuth",
                             "options": {"timeout": 8000}}}
    if local.get("dataForSeo"):
        credit["credentials"] = {"httpBasicAuth": local["dataForSeo"]}
    credit = f.add(credit, 1760, 100)
    template = (SRC / "dashboard" / "template.html").read_text(encoding="utf-8")
    build = f.code("Build page", "dashboard/build_page.js", 1980, 100,
                   {"__TEMPLATE__": json.dumps(template), "__REDIRECT_FORM_ID__": fixed_id("redirect-form")})
    respond = f.respond_html("Send page", "={{ $json.html }}", 2200, 100)
    f.chain(hook, *loads, credit, build, respond)
    return f


def action_list(local):
    f = Flow("SEO – Action list agent", local)
    f.note("## Action list agent\nEvery Monday (or from the dashboard): reads the same numbers as the dashboard, lets an AI agent "
           "with a read-only page-fetch tool write 5–8 actions (priority, owner, evidence, next step), then checks every "
           "action against the facts before saving it to *action_items*. Actions with numbers or URLs that aren't in the "
           "data are removed; if nothing passes, last week's list stays.\n\n"
           "**After import:** choose the data tables in the *Load …* nodes and *action_items* in *Save actions*. Activate it "
           "for the Monday run and the dashboard button.\n\n"
           "**Second opinion:** in *Reviewer model* choose a different Gemini model than the agent's (e.g. Gemini 4 Hydrogen). "
           "It can only keep, downgrade or drop actions; its reasons are in *Apply review*.", 0, -380, 1300, 300)
    manual = f.manual(0, 0, "Run now")
    weekly = f.schedule("Every Monday at 08:00", {"field": "weeks", "triggerAtDay": [1], "triggerAtHour": 8, "triggerAtMinute": 0}, 0, 200)
    hook = f.webhook("Run from dashboard", "run-actions", 0, 400)
    loads = load_tables(f, 220, 200)
    facts = f.code("Facts", "actions/facts.js", 1760, 200)
    # 4 steps at most: think, fetch, fetch, answer. Keeps the agent under the free tier's 5 requests per minute.
    agent = f.agent("SEO agent", "={{ $json.prompt }}", "actions/ai_instructions.md", 1980, 200, max_iterations=4, steps=True)
    model = f.gemini("Google Gemini Chat Model", 1940, 420)
    tool = f.fetch_tool("Fetch page (read-only)", 2100, 420)
    reviewer = f.agent("Second-opinion reviewer",
                       "={{ 'FACTS:\\n' + $('Facts').first().json.prompt + '\\n\\nACTIONS:\\n' + ($json.output || 'none') }}",
                       "actions/review_instructions.md", 2240, 200, max_iterations=1)
    review_model = f.gemini("Reviewer model (choose a different Gemini model)", 2240, 420)
    apply = f.code("Apply review", "actions/apply_review.js", 2460, 200)
    check = f.code("Check actions", "actions/check_actions.js", 2680, 200)
    to_save = f.code("Rows to save", "actions/rows_to_save.js", 2900, 200)
    save = f.table("Save actions", "insert", 3120, 200)
    f.link(manual, loads[0])
    f.link(hook, loads[0])
    f.chain(weekly, *loads, facts, agent, reviewer, apply, check, to_save, save)
    f.link(model, agent, 0, "ai_languageModel")
    f.link(tool, agent, 0, "ai_tool")
    f.link(review_model, reviewer, 0, "ai_languageModel")
    return f


BUILDERS = {"redirect-checker": redirect_checker, "keyword-clustering": keyword_clustering,
            "market-watchdog": market_watchdog, "competitor-ads": competitor_ads, "serp-watch": serp_watch,
            "command-center": command_center, "action-list": action_list}

if __name__ == "__main__":
    local_mode = len(sys.argv) > 1 and sys.argv[1] == "local"
    local = json.loads(LOCAL_CONFIG.read_text()) if local_mode and LOCAL_CONFIG.exists() else {}
    out_dir = ROOT / "workflows" / ("local" if local_mode else "")
    out_dir.mkdir(parents=True, exist_ok=True)
    for name, build in BUILDERS.items():
        path = out_dir / f"{name}.json"
        path.write_text(json.dumps(build(local).export(), indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        print(f"{path.relative_to(ROOT)}: {path.stat().st_size} bytes")
