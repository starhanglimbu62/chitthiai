from fastapi.testclient import TestClient

import grounding
import server


client = TestClient(server.app)


def test_health_is_fast_and_does_not_require_provider_keys(monkeypatch):
    for key in ("GROQ_API_KEY", "GEMINI_API_KEY", "OPENAI_API_KEY"):
        monkeypatch.delenv(key, raising=False)
    response = client.get("/health")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["fallback"] == "heuristic"
    assert body["providers"] == []


def test_frontend_and_inbox_routes():
    page = client.get("/")
    assert page.status_code == 200
    assert 'href="/" aria-label="ChitthiAI home"' in page.text
    assert 'src="/static/images/chitthiai-logo.png"' in page.text
    assert 'alt="ChitthiAI logo"' in page.text
    logo = client.get("/static/images/chitthiai-logo.png")
    assert logo.status_code == 200
    assert logo.headers["content-type"] == "image/png"
    assert logo.content.startswith(b"\x89PNG\r\n\x1a\n")
    assert client.get("/inbox").status_code == 200
    assert client.get("/docs").status_code == 404
    assert client.get("/guard.js").status_code == 404
    assert client.get("/samples").status_code == 404
    assert page.headers["x-content-type-options"] == "nosniff"
    assert page.headers["x-frame-options"] == "DENY"
    csp = page.headers.get("content-security-policy", "")
    assert "script-src 'self'" in csp
    assert "'unsafe-inline'" not in csp
    assert "<style" not in page.text
    assert 'href="/static/app.css"' in page.text
    assert 'src="/static/app.js"' in page.text
    assert "Try demo inbox" in page.text
    assert "?message=" not in page.text

    css = client.get("/static/app.css")
    js = client.get("/static/app.js")
    assert css.status_code == 200 and js.status_code == 200
    assert "tabular-nums" in css.text
    assert "classification" not in js.text
    assert "?message=" not in js.text
    for color in grounding.CATEGORY_COLORS.values():
        assert color in css.text


def test_malformed_and_empty_analysis_requests():
    assert client.post("/analyze", json={}).status_code == 422
    assert client.post("/analyze", json={"message": "   ", "channel": "sms"}).status_code == 422
    assert client.post("/analyze", json={"message": "hello", "channel": "other"}).status_code == 422
    assert client.post("/analyze", content="{not json", headers={"Content-Type": "application/json"}).status_code == 422


def test_oversized_request_is_rejected():
    response = client.post(
        "/analyze",
        content=("a" * 70000),
        headers={"Content-Type": "application/json"},
    )
    assert response.status_code == 413
    assert response.json()["error"] == "Request body too large."


def test_missing_provider_keys_use_heuristic_fallback(monkeypatch):
    for key in ("GROQ_API_KEY", "GEMINI_API_KEY", "OPENAI_API_KEY"):
        monkeypatch.delenv(key, raising=False)
    response = client.post(
        "/analyze",
        json={"message": "Share your OTP now via eSewa to avoid suspension.", "channel": "sms"},
    )
    assert response.status_code == 200
    body = response.json()
    assert body["provider"] == "heuristic"
    assert body["risk_score"] >= 30
    assert body["highlighted_flags"]
    assert body["message_examined"] == "Share your OTP now via eSewa to avoid suspension."


def test_drill_endpoint_and_removed_vaccinate_route():
    drill = client.post(
        "/drill",
        json={"message": "Pay Rs. 500 for a scholarship.", "channel": "sms", "n": 3},
    )
    assert drill.status_code == 200
    assert len(drill.json()["drill"]) == 3
    assert drill.headers["cache-control"] == "no-store"

    vaccinate = client.post(
        "/vaccinate",
        json={"message": "Pay Rs. 500 for a scholarship.", "channel": "sms", "n": 3},
    )
    assert vaccinate.status_code == 404


def test_rate_limit_returns_429_with_headers():
    payload = {"message": "Hello there, study group at 5?", "channel": "sms"}
    for _ in range(server.RATE_LIMIT_PER_WINDOW):
        assert client.post("/analyze", json=payload).status_code == 200
    blocked = client.post("/analyze", json=payload)
    assert blocked.status_code == 429
    assert blocked.headers["retry-after"] == str(server.RATE_WINDOW_SECONDS)
    assert blocked.headers["x-content-type-options"] == "nosniff"


def test_cors_allows_extension_origin_without_credentials():
    resp = client.options(
        "/analyze",
        headers={
            "Origin": "chrome-extension://abcdefghijklmnopabcdefghijklmnop",
            "Access-Control-Request-Method": "POST",
        },
    )
    assert resp.status_code == 200
    assert resp.headers["access-control-allow-origin"] == "*"
    assert "access-control-allow-credentials" not in resp.headers


def test_rate_limit_prunes_expired_ip_buckets(monkeypatch):
    from collections import deque
    import time

    monkeypatch.setattr(server, "RATE_LIMIT_PER_WINDOW", 100000)
    now = time.monotonic()
    server._request_times.clear()
    for i in range(1200):
        dq = deque([now - server.RATE_WINDOW_SECONDS - 10])
        server._request_times[(f"10.0.{i // 256}.{i % 256}", "/analyze")] = dq

    resp = client.post("/analyze", json={"message": "Hello friend, lunch tomorrow?", "channel": "sms"})
    assert resp.status_code == 200
    assert len(server._request_times) <= 210


def test_analyze_does_not_open_jsonl_on_requests(monkeypatch):
    from pathlib import Path

    real_open = Path.open

    def guarded_open(self, *args, **kwargs):
        if self.suffix == ".jsonl":
            raise AssertionError(f"Unexpected disk read of {self}")
        return real_open(self, *args, **kwargs)

    monkeypatch.setattr(Path, "open", guarded_open)
    payload = {"message": "Share your OTP now to keep your wallet active.", "channel": "sms"}
    for _ in range(5):
        resp = client.post("/analyze", json=payload)
        assert resp.status_code == 200


def test_llm_budget_bounds_total_provider_time(monkeypatch):
    import time

    calls = []

    def slow_fail(system, user, timeout):
        calls.append(timeout)
        time.sleep(0.05)
        raise RuntimeError("boom")

    monkeypatch.setattr(server, "_PROVIDERS", [("p1", "K1", slow_fail), ("p2", "K2", slow_fail)])
    monkeypatch.setenv("K1", "x")
    monkeypatch.setenv("K2", "y")
    monkeypatch.setattr(server, "TOTAL_LLM_BUDGET_SECONDS", 0.01)
    try:
        server.llm_fn("s", "u")
    except RuntimeError:
        pass
    assert calls == []  # budget already exhausted before first provider runs


def test_llm_dispatch_without_credentials_is_safe(monkeypatch):
    for key in ("GROQ_API_KEY", "GEMINI_API_KEY", "OPENAI_API_KEY"):
        monkeypatch.delenv(key, raising=False)
    try:
        server.llm_fn("system", "user")
    except RuntimeError as exc:
        assert str(exc) == "no LLM API key configured"
    else:
        raise AssertionError("Missing-provider call should raise a safe RuntimeError")
