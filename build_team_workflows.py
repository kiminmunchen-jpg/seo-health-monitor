"""Builds the five SEO team workflows from the Code-node scripts in src/.

    python3 build_team_workflows.py          -> workflows/<name>.json (no credentials, for GitHub)
    python3 build_team_workflows.py local    -> workflows/local/<name>.json (your credentials, not committed)

Edit the scripts in src/, run the tests (npm test), then rebuild: the JSON files are generated.
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).parent
SRC = ROOT / "src"
LOCAL_CONFIG = ROOT / "workflows" / "local" / "config.json"

WATCHED_DOMAINS = ["www.sixt.de", "www.sixt.co.uk", "www.sixt.com", "www.sixt.fr", "www.sixt.it",
                   "www.sixt.es", "www.sixt.nl", "www.sixt.at", "www.sixt.ch"]

NAVY_NOTE = 7  # sticky note colour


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

    def form_trigger(self, name, title, description, fields, x, y):
        return self.add({"name": name, "type": "n8n-nodes-base.formTrigger", "typeVersion": 2.7, "parameters": {
            "formTitle": title, "formDescription": description,
            "formFields": {"values": fields}, "options": {}}}, x, y)

    def form_end(self, name, title, message, x, y):
        return self.add({"name": name, "type": "n8n-nodes-base.form", "typeVersion": 2.6, "parameters": {
            "operation": "completion", "completionTitle": title, "completionMessage": message, "options": {}}}, x, y)

    def gemini(self, name, x, y):
        node = {"name": name, "type": "@n8n/n8n-nodes-langchain.lmChatGoogleGemini", "typeVersion": 1.2,
                "parameters": {"options": {"temperature": 0.1}}}
        if self.local.get("googlePalmApi"):
            node["credentials"] = {"googlePalmApi": self.local["googlePalmApi"]}
        return self.add(node, x, y)

    def agent(self, name, prompt_expr, instructions_file, x, y):
        return self.add({"name": name, "type": "@n8n/n8n-nodes-langchain.agent", "typeVersion": 3.1, "onError": "continueRegularOutput",
                         "parameters": {"promptType": "define", "text": prompt_expr,
                                        "options": {"systemMessage": (SRC / instructions_file).read_text(encoding="utf-8"),
                                                    "maxIterations": 3}}}, x, y)

    def sheets(self, name, operation, sheet_name, x, y, matching_column=None):
        params = {"authentication": "serviceAccount", "operation": operation,
                  "documentId": {"__rl": True, "mode": "id", "value": self.local.get("spreadsheetId", "YOUR_SPREADSHEET_ID")},
                  "sheetName": {"__rl": True, "mode": "name", "value": sheet_name}, "options": {}}
        if operation == "update":
            params["columns"] = {"mappingMode": "autoMapInputData", "value": {}, "matchingColumns": [matching_column], "schema": []}
        node = {"name": name, "type": "n8n-nodes-base.googleSheets", "typeVersion": 4.5, "parameters": params}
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
                            "placeholder": "https://old.example.com/a, https://www.example.com/a"}], 0, 0)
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
        f.link(manual, read)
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
           "*serp_positions* in *Load history* and *Save results*. Market, brands and the keyword limit are in *Settings*.",
           0, -380, 1300, 280)
    manual = f.manual(0, 0, "Run now")
    weekly = f.schedule("Every Monday at 07:30", {"field": "weeks", "triggerAtDay": [1], "triggerAtHour": 7, "triggerAtMinute": 30}, 0, 200)
    settings = f.code("Settings", "serp/settings.js", 220, 100)
    read = f.sheets("Read keyword sheet", "read", "Keywords", 440, 100)
    pick = f.code("Pick keywords", "serp/pick_keywords.js", 660, 100)
    serp = f.http_basic("Google top 10 (DataForSEO)", "POST", "https://api.dataforseo.com/v3/serp/google/organic/live/advanced",
                        "={{ JSON.stringify($json.body) }}", 880, 100, "dataForSeo")
    results = f.code("Read results", "serp/read_results.js", 1100, 100)
    history = f.table("Load history", "get", 1320, 100, alwaysOutputData=True)
    compare = f.code("Compare with last run", "serp/compare.js", 1540, 100)
    rows = f.code("Prepare rows", "serp/prepare_rows.js", 1760, -100)
    save = f.table("Save results", "insert", 1980, -100)
    sheet_rows = f.code("Rows for the sheet", "serp/rows_for_sheet.js", 1760, 100)
    write = f.sheets("Write rankings to the sheet", "update", "Keywords", 1980, 100, matching_column="Keyword")
    summary = f.code("Summary", "serp/summary.js", 1760, 300)
    send = f.if_true("Send message?", "={{ $json.notify }}", 1980, 300)
    tg = f.telegram("Telegram summary", "={{ $('Summary').first().json.message }}", 2200, 240, html=True)
    f.link(manual, settings)
    f.chain(weekly, settings, read, pick, serp, results, history, compare, rows, save)
    f.chain(compare, sheet_rows, write)
    f.chain(compare, summary, send)
    f.link(send, tg, 0)
    return f


BUILDERS = {"redirect-checker": redirect_checker, "keyword-clustering": keyword_clustering,
            "market-watchdog": market_watchdog, "competitor-ads": competitor_ads, "serp-watch": serp_watch}

if __name__ == "__main__":
    local_mode = len(sys.argv) > 1 and sys.argv[1] == "local"
    local = json.loads(LOCAL_CONFIG.read_text()) if local_mode and LOCAL_CONFIG.exists() else {}
    out_dir = ROOT / "workflows" / ("local" if local_mode else "")
    out_dir.mkdir(parents=True, exist_ok=True)
    for name, build in BUILDERS.items():
        path = out_dir / f"{name}.json"
        path.write_text(json.dumps(build(local).export(), indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        print(f"{path.relative_to(ROOT)}: {path.stat().st_size} bytes")
