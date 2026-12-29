import pytest

import server


@pytest.fixture(autouse=True)
def isolate_server_state(monkeypatch):
    """Keep tests offline and independent of rate-limit history."""
    for key in ("GROQ_API_KEY", "GEMINI_API_KEY", "OPENAI_API_KEY"):
        monkeypatch.delenv(key, raising=False)
    server._request_times.clear()
    yield
    server._request_times.clear()
