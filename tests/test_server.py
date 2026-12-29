from fastapi.testclient import TestClient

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
    assert client.get("/guard.js").status_code == 200
    assert client.get("/samples").status_code == 200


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


def test_drill_and_vaccinate_endpoints(monkeypatch):
    for key in ("GROQ_API_KEY", "GEMINI_API_KEY", "OPENAI_API_KEY"):
        monkeypatch.delenv(key, raising=False)
    drill = client.post(
        "/drill",
        json={"message": "Pay Rs. 500 for a scholarship.", "channel": "sms", "n": 3},
    )
    assert drill.status_code == 200
    assert len(drill.json()["drill"]) >= 1

    vaccinate = client.post(
        "/vaccinate",
        json={"message": "Pay Rs. 500 for a scholarship.", "channel": "sms", "n": 3},
    )
    assert vaccinate.status_code == 200
    assert "items" in vaccinate.json()


def test_llm_dispatch_without_credentials_is_safe(monkeypatch):
    for key in ("GROQ_API_KEY", "GEMINI_API_KEY", "OPENAI_API_KEY"):
        monkeypatch.delenv(key, raising=False)
    try:
        server.llm_fn("system", "user")
    except RuntimeError as exc:
        assert str(exc) == "no LLM API key configured"
    else:
        raise AssertionError("Missing-provider call should raise a safe RuntimeError")
