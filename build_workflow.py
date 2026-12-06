"""Builds the importable n8n workflow from the Code-node scripts in src/.

    python3 build_workflow.py          -> workflows/seo-health-monitor.json (checks the demo site)
    python3 build_workflow.py sixt     -> workflows/local/seo-health-monitor-sixt.json (not committed)

Edit the scripts in src/, run the tests, then rebuild: the JSON is generated, not edited by hand.
"""
import json
import uuid
import sys
from pathlib import Path

ROOT = Path(__file__).parent
DEMO = "https://kiminmunchen-jpg.github.io/seo-health-monitor/demo/"

PROFILES = {
    "demo": {
        "file": ROOT / "workflows" / "seo-health-monitor.json",
        "sitemapUrl": DEMO + "sitemap.xml",
        "robotsUrl": "",
        "keyPages": [DEMO, DEMO + "de/", DEMO.replace("https://", "http://"), DEMO + "missing-page/"],
    },
    "sixt": {
        "file": ROOT / "workflows" / "local" / "seo-health-monitor-sixt.json",
        "sitemapUrl": "",
        "robotsUrl": "https://www.sixt.de/robots.txt",
        "useLocalConfig": True,
        "keyPages": ["https://www.sixt.de/", "https://www.sixt.co.uk/", "https://www.sixt.com/", "http://sixt.de/",
                     "https://www.sixt.de/seo-monitor-test-missing-page/"],
    },
}
LOCAL_CONFIG = ROOT / "workflows" / "local" / "config.json"  # credentials and chat id, not committed
USER_AGENT = "SEO-Health-Monitor/0.4 (+https://github.com/kiminmunchen-jpg/seo-health-monitor)"


def script(name, profile):
    code = (ROOT / "src" / name).read_text(encoding="utf-8")
    if name == "settings.js":
        code = (code.replace("'__SITEMAP_URL__'", json.dumps(profile["sitemapUrl"]))
                    .replace("'__ROBOTS_URL__'", json.dumps(profile["robotsUrl"]))
                    .replace("__KEY_PAGES__", json.dumps(profile["keyPages"], indent=4).replace("\n]", "\n  ]")))
    return code


def build(profile):
    local = json.loads(LOCAL_CONFIG.read_text()) if profile.get("useLocalConfig") and LOCAL_CONFIG.exists() else {}
    chat_id = local.get("telegramChatId", "YOUR_CHAT_ID")
    gemini_credentials = {"googlePalmApi": local["googlePalmApi"]} if "googlePalmApi" in local else None
    instructions = (ROOT / "src" / "agent_instructions.md").read_text(encoding="utf-8")

    code = lambda id_, name, file, x, y, **extra: {
        "id": id_, "name": name, "type": "n8n-nodes-base.code", "typeVersion": 2, "position": [x, y],
        "parameters": {"jsCode": script(file, profile)}, **extra}

    def http(id_, name, url, x, y, follow_redirects=True, polite=True, **extra):
        options = {"response": {"response": {"fullResponse": True, "neverError": True,
                                             "responseFormat": "text", "outputPropertyName": "body"}},
                   "timeout": 15000}
        if not follow_redirects:
            options["redirect"] = {"redirect": {"followRedirects": False}}
        if polite:
            options["batching"] = {"batch": {"batchSize": 1, "batchInterval": 1000}}
        return {"id": id_, "name": name, "type": "n8n-nodes-base.httpRequest", "typeVersion": 4.2,
                "position": [x, y], "onError": "continueRegularOutput",
                "parameters": {"url": url, "sendHeaders": True,
                               "headerParameters": {"parameters": [{"name": "User-Agent", "value": USER_AGENT}]},
                               "options": options}, **extra}

    def if_true(id_, name, expression, x, y):
        return {"id": id_, "name": name, "type": "n8n-nodes-base.if", "typeVersion": 2.2, "position": [x, y],
                "parameters": {"conditions": {
                    "options": {"caseSensitive": True, "leftValue": "", "typeValidation": "loose", "version": 2},
                    "conditions": [{"id": id_ + "c", "leftValue": expression, "rightValue": "",
                                    "operator": {"type": "boolean", "operation": "true", "singleValue": True}}],
                    "combinator": "and"}, "options": {}}}

    table = {"__rl": True, "mode": "list", "value": ""}  # choose "seo_checks" in the node after import
    settings_ref = "$('Settings').first().json"

    nodes = [
        {"id": "t1", "name": "Run manually", "type": "n8n-nodes-base.manualTrigger", "typeVersion": 1,
         "position": [0, 0], "parameters": {}},
        {"id": "t3", "name": "Run from dashboard", "type": "n8n-nodes-base.webhook", "typeVersion": 2,
         "position": [0, 400], "webhookId": str(uuid.uuid5(uuid.NAMESPACE_URL, "seo-health-monitor/run-health")),
         "parameters": {"httpMethod": "POST", "path": "run-health", "responseMode": "onReceived", "options": {}}},
        {"id": "t2", "name": "Every day at 06:00", "type": "n8n-nodes-base.scheduleTrigger", "typeVersion": 1.2,
         "position": [0, 200], "parameters": {"rule": {"interval": [{"triggerAtHour": 6}]}}},
        code("s1", "Settings", "settings.js", 220, 100),
        {"id": "d1", "name": "Load history", "type": "n8n-nodes-base.dataTable", "typeVersion": 1,
         "position": [440, 100], "alwaysOutputData": True,
         "parameters": {"operation": "get", "dataTableId": table, "returnAll": True}},
        http("h1", "Fetch robots.txt", f"={{{{ {settings_ref}.robotsUrl || {settings_ref}.sitemapUrl }}}}",
             660, 100, polite=False, executeOnce=True),
        code("s2", "Read robots.txt", "read_robots.js", 880, 100),
        http("h2", "Fetch sitemap", "={{ $json.sitemapUrl }}", 1100, 100, polite=False),
        code("s3", "Read sitemap", "read_sitemap.js", 1320, 100),
        if_true("i1", "Is it a sitemap index?", "={{ $json.isIndex }}", 1540, 100),
        code("s4", "Split child sitemaps", "split_child_sitemaps.js", 1760, -60),
        http("h3", "Fetch child sitemaps", "={{ $json.url }}", 1980, -60),
        code("s5", "Pages to check", "pages_to_check.js", 2200, 100),
        http("h4", "Fetch page", "={{ $json.url }}", 2420, 100, follow_redirects=False),
        code("s6", "Check page", "check_pages.js", 2640, 100),
        code("s7", "Hreflang targets", "hreflang_targets.js", 2860, 100),
        if_true("i2", "Any alternates to check?", "={{ !$json.skip }}", 3080, 100),
        http("h5", "Fetch hreflang alternates", "={{ $json.url }}", 3300, -60, follow_redirects=False),
        code("s8", "Check hreflang", "check_hreflang.js", 3520, -60),
        code("s9", "Find changes", "find_changes.js", 3740, 100),
        code("s10", "Prepare rows", "prepare_rows.js", 3960, 100),
        {"id": "d2", "name": "Save results", "type": "n8n-nodes-base.dataTable", "typeVersion": 1,
         "position": [4180, 100],
         "parameters": {"operation": "insert", "dataTableId": table,
                        "columns": {"mappingMode": "autoMapInputData", "value": {},
                                    "matchingColumns": [], "schema": []}, "options": {}}},
        code("s11", "Summary", "summary.js", 4400, 100),
        if_true("i3", "Send alert?", "={{ $json.notify }}", 4620, 100),
        code("s12", "Gather evidence", "gather_evidence.js", 4840, 20),
        if_true("i4", "Anything critical to investigate?", "={{ $json.investigate }}", 5060, 20),
        http("h6", "Re-check changed pages", "={{ $json.url }}", 5280, -140, follow_redirects=False),
        code("s13", "Build case file", "build_case.js", 5500, -140),
        {"id": "a1", "name": "Investigator", "type": "@n8n/n8n-nodes-langchain.agent", "typeVersion": 3.1,
         "position": [5720, -140], "onError": "continueRegularOutput",
         "parameters": {"promptType": "define", "text": "={{ $json.prompt }}",
                        "options": {"systemMessage": instructions, "maxIterations": 5}}},
        {"id": "a2", "name": "Google Gemini Chat Model", "type": "@n8n/n8n-nodes-langchain.lmChatGoogleGemini",
         "typeVersion": 1.2, "position": [5640, 80], "parameters": {"options": {"temperature": 0.2}},
         **({"credentials": gemini_credentials} if gemini_credentials else {})},
        {"id": "a3", "name": "Fetch URL (read-only tool)", "type": "n8n-nodes-base.httpRequestTool", "typeVersion": 4.5,
         "position": [5840, 80],
         "parameters": {
             "toolDescription": ("Fetch one URL with a GET request (read-only) and return the response. Use it to "
                                 "check robots.txt, a page's current HTML, or another page of the same template."),
             "url": "={{ $fromAI('url', 'The full URL to fetch, for example https://www.example.com/robots.txt', 'string') }}",
             "sendHeaders": True,
             "headerParameters": {"parameters": [{"name": "User-Agent", "value": USER_AGENT}]},
             "options": {"timeout": 10000}}},
        {"id": "m1", "name": "Telegram alert", "type": "n8n-nodes-base.telegram", "typeVersion": 1.2,
         "position": [5960, 20],
         "parameters": {"chatId": chat_id,
                        "text": ("={{ ($('Summary').first().json.alertText + ($json.output ? "
                                 "'\\n\\n🧠 Investigation (AI – check before acting)\\n' + $json.output : '')).slice(0, 4000) }}"),
                        "additionalFields": {"appendAttribution": False}}},
        {"id": "n1", "name": "About", "type": "n8n-nodes-base.stickyNote", "typeVersion": 1,
         "position": [200, -420],
         "parameters": {"width": 1240, "height": 300, "content": (
             "## SEO Health Monitor\n"
             "Read-only SEO regression monitor. **Settings** → **Load history** → robots.txt / sitemap "
             "(index aware, child sitemaps spread across templates) → **Pages to check** (key pages + the same "
             "evenly spaced sample every run) → **Fetch page** (redirects not followed, errors kept, 1 request/s) → "
             "**Check page** (status, redirect, noindex in HTML + header, canonical, title, H1, hreflang codes) → "
             "**hreflang return tags** for key pages → **Find changes** vs the last run → **Save results** → "
             "**Summary** → on a critical change: **Gather evidence** (re-check, same-template scope, history) → "
             "**Investigator** (AI agent, Gemini, read-only fetch tool, max 5 steps) → **Telegram alert** with the diagnosis.\n\n"
             "**After import:** choose the data table **seo_checks** in *Load history* and *Save results*; "
             "in *Telegram alert* choose your Telegram credential and set your chat ID; in *Google Gemini Chat Model* choose your Gemini credential.\n\n"
             "Source, tests and docs: github.com/kiminmunchen-jpg/seo-health-monitor")}},
    ]

    edges = [
        ("Run manually", 0, "Settings"), ("Every day at 06:00", 0, "Settings"), ("Run from dashboard", 0, "Settings"),
        ("Settings", 0, "Load history"), ("Load history", 0, "Fetch robots.txt"),
        ("Fetch robots.txt", 0, "Read robots.txt"), ("Read robots.txt", 0, "Fetch sitemap"),
        ("Fetch sitemap", 0, "Read sitemap"), ("Read sitemap", 0, "Is it a sitemap index?"),
        ("Is it a sitemap index?", 0, "Split child sitemaps"), ("Is it a sitemap index?", 1, "Pages to check"),
        ("Split child sitemaps", 0, "Fetch child sitemaps"), ("Fetch child sitemaps", 0, "Pages to check"),
        ("Pages to check", 0, "Fetch page"), ("Fetch page", 0, "Check page"),
        ("Check page", 0, "Hreflang targets"), ("Hreflang targets", 0, "Any alternates to check?"),
        ("Any alternates to check?", 0, "Fetch hreflang alternates"), ("Any alternates to check?", 1, "Find changes"),
        ("Fetch hreflang alternates", 0, "Check hreflang"), ("Check hreflang", 0, "Find changes"),
        ("Find changes", 0, "Prepare rows"), ("Prepare rows", 0, "Save results"),
        ("Save results", 0, "Summary"), ("Summary", 0, "Send alert?"), ("Send alert?", 0, "Gather evidence"),
        ("Gather evidence", 0, "Anything critical to investigate?"),
        ("Anything critical to investigate?", 0, "Re-check changed pages"),
        ("Anything critical to investigate?", 1, "Telegram alert"),
        ("Re-check changed pages", 0, "Build case file"), ("Build case file", 0, "Investigator"),
        ("Investigator", 0, "Telegram alert"),
        ("Google Gemini Chat Model", 0, "Investigator", "ai_languageModel"),
        ("Fetch URL (read-only tool)", 0, "Investigator", "ai_tool"),
    ]
    names = {n["name"] for n in nodes}
    connections = {}
    for source, out, target, *kind in edges:
        kind = kind[0] if kind else "main"
        assert source in names and target in names, (source, target)
        outs = connections.setdefault(source, {}).setdefault(kind, [])
        while len(outs) <= out:
            outs.append([])
        outs[out].append({"node": target, "type": kind, "index": 0})

    return {"name": "SEO Health Monitor", "nodes": nodes, "connections": connections,
            "settings": {"executionOrder": "v1"}, "pinData": {}}


if __name__ == "__main__":
    name = sys.argv[1] if len(sys.argv) > 1 else "demo"
    profile = PROFILES[name]
    out = profile["file"]
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(build(profile), indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"{out.relative_to(ROOT)}: {out.stat().st_size} bytes")
