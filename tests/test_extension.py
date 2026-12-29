import json
import shutil
import subprocess
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

import grounding
import server


ROOT = Path(__file__).resolve().parents[1]
client = TestClient(server.app)


def test_demo_inbox_uses_shared_rules_and_never_loads_extension_code():
    resp = client.get("/inbox")
    assert resp.status_code == 200
    html = resp.text

    assert "guard.js" not in html
    assert "content.js" not in html
    assert "data-scan" not in html
    assert "data-chitthiai" not in html
    assert 'src="/rules.js"' in html
    assert 'src="/static/demo-inbox.js"' in html
    assert 'href="/static/demo-inbox.css"' in html
    assert "<script>" not in html
    assert "<style" not in html

    assert '<input type="search"' in html
    assert "readonly" not in html
    assert "Starred" not in html
    assert ">Sent<" not in html
    assert 'href="/"' in html
    assert "Back to message review" in html

    csp = resp.headers.get("content-security-policy", "")
    assert "script-src 'self'" in csp
    assert "'unsafe-inline'" not in csp

    rules_resp = client.get("/rules.js")
    assert rules_resp.status_code == 200
    assert "javascript" in rules_resp.headers["content-type"]
    assert "ChitthiAIRules" in rules_resp.text

    js = client.get("/static/demo-inbox.js")
    assert js.status_code == 200
    assert "innerHTML" not in js.text
    assert "ESCALATE_AT = 30" in js.text
    css = client.get("/static/demo-inbox.css")
    assert css.status_code == 200
    assert "@media (max-width: 720px)" in css.text


def test_manifest_permissions_and_content_script_hygiene():
    manifest = json.loads((ROOT / "extension" / "manifest.json").read_text(encoding="utf-8"))

    hosts = manifest["host_permissions"]
    assert "https://*/*" not in hosts
    assert "http://localhost/*" not in hosts
    assert "http://*/*" not in hosts
    assert set(hosts) == {
        "https://chitthiai.onrender.com/*",
        "http://localhost:8000/*",
        "http://127.0.0.1:8000/*",
    }
    assert manifest.get("optional_host_permissions") == ["https://*/*"]
    assert manifest["action"]["default_title"] == "ChitthiAI"

    scripts = manifest["content_scripts"]
    assert len(scripts) == 1
    assert set(scripts[0]["matches"]) == {
        "https://mail.google.com/*",
        "https://web.whatsapp.com/*",
    }
    assert scripts[0]["js"] == ["rules.js", "content.js"]

    content = (ROOT / "extension" / "content.js").read_text(encoding="utf-8")
    assert "?message=" not in content
    assert "window.open" not in content
    assert "innerHTML" not in content
    assert "data-chitthiai" not in content
    assert "data-scan" not in content
    assert "vaccinate" not in content.lower()
    assert "globalThis.ChitthiAIRules" in content
    assert "RULES.score" in content
    assert "attachShadow" in content
    assert "WeakSet" in content
    assert "ESCALATE_AT = 30" in content
    assert 'setAttribute("role", "dialog")' in content
    assert "Cloud scan unavailable — showing on-device result" in content
    assert "Practice a similar message" in content
    assert 'type: "drill"' in content
    assert "changes.enabled" in content and "changes.mode" in content
    for color in grounding.CATEGORY_COLORS.values():
        assert color in content

    popup_html = (ROOT / "extension" / "popup.html").read_text(encoding="utf-8")
    assert 'for="enabled"' in popup_html
    assert "<details" in popup_html
    assert "CHITTHIAI GUARD" not in popup_html
    assert "LIVE SHIELD" not in popup_html
    assert "style=" not in popup_html
    assert "Messages scoring below 30 on local rules are never sent." in popup_html
    assert ":has(input:focus-visible)" in popup_html

    popup_js = (ROOT / "extension" / "popup.js").read_text(encoding="utf-8")
    assert "innerHTML" not in popup_js
    assert "chrome.permissions.request" in popup_js
    assert "style.background" not in popup_js


def test_removed_routes_stay_removed():
    assert client.get("/guard.js").status_code == 404
    assert client.get("/vaccinate").status_code == 404
    assert client.post("/vaccinate", json={}).status_code == 404
    assert client.get("/samples").status_code == 404


@pytest.mark.skipif(shutil.which("node") is None, reason="Node.js not installed")
def test_background_worker_handles_errors_and_timeouts_in_node():
    result = subprocess.run(
        [shutil.which("node"), str(ROOT / "tests" / "extension_worker.test.js")],
        capture_output=True,
        text=True,
        timeout=30,
        cwd=str(ROOT),
    )
    assert result.returncode == 0, f"{result.stdout}\n{result.stderr}"
    assert "background.js tests passed" in result.stdout
