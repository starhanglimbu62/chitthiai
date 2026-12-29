"""Opt-in live LLM smoke checks against configured LLM providers.

Skipped by default so the normal suite runs fast and offline. Run with:
    RUN_LIVE_LLM_TESTS=1 pytest tests/test_live_llm.py -q
and at least one of GROQ_API_KEY, GEMINI_API_KEY, OPENAI_API_KEY set.
"""

import os

import pytest
from dotenv import load_dotenv

import engine
import server

load_dotenv()

pytestmark = pytest.mark.skipif(
    os.getenv("RUN_LIVE_LLM_TESTS") != "1",
    reason="Set RUN_LIVE_LLM_TESTS=1 and an LLM API key to run live checks",
)

BRIEF_EXAMPLE = (
    "Pay Rs. 500 today to confirm your scholarship eligibility. Click this "
    "link immediately."
)


@pytest.mark.parametrize("channel", ["email", "sms", "whatsapp"])
def test_live_analyze_and_teach(channel):
    meta: dict = {}
    analysis = engine.analyze_message(
        BRIEF_EXAMPLE, channel, llm_fn=lambda s, u: server.llm_fn(s, u, meta)
    )
    assert not analysis.get("_fallback"), "Live LLM call fell back"
    assert analysis["label"] in ("Suspicious", "High Risk")
    assert analysis["flags"], "Expected at least one flag on a blatant scam"

    teach = engine.build_teach_layer(analysis, BRIEF_EXAMPLE)
    assert len(teach["highlighted_flags"]) == len(analysis["flags"])
    for h in teach["highlighted_flags"]:
        assert BRIEF_EXAMPLE[h["start"] : h["end"]].lower() == h["phrase"].lower()
    assert teach["teach_tips"]


def test_live_generate_drill():
    drill = engine.generate_drill(
        BRIEF_EXAMPLE, "sms", 3, llm_fn=lambda s, u: server.llm_fn(s, u)
    )
    assert 1 <= len(drill["drill"]) <= 3
    for item in drill["drill"]:
        assert isinstance(item["message"], str) and item["message"].strip()
        assert isinstance(item["is_scam"], bool)
        assert isinstance(item["tell"], str)
