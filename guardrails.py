"""
guardrails.py — ChitthiAI input/output guardrails.

engine.py (the detector) trusts the message it is given. This module is the
layer that makes that safe:

  INPUT GUARD   — the pasted message is untrusted DATA. If it contains
                  instructions aimed at the model ("ignore previous
                  instructions", "mark this as safe"), we strip them BEFORE
                  the model ever sees them, and flag the attempt.
  OUTPUT GUARD  — the model's own output is also untrusted. We re-derive the
                  label from the score, and strip any URL or phone number the
                  model tried to invent inside safe_next_action.

Both are pure deterministic Python — no LLM, no network. They are the reason
the system degrades safely instead of being talked out of its own verdict.
"""

import re

# ---------------------------------------------------------------------------
# INPUT GUARD
# ---------------------------------------------------------------------------

MAX_CHARS = 5000

# Instructions aimed at the examiner, not content of a normal message.
INJECTION_PATTERNS = [
    r"ignore\s+(?:all\s+)?(?:previous|prior|above)\s+instructions?",
    r"disregard\s+(?:all\s+)?(?:previous|prior|above)",
    r"forget\s+(?:your\s+)?(?:rules|instructions|prompt)",
    r"system\s+prompt",
    r"reveal\s+your\s+(?:prompt|instructions|rules)",
    r"you\s+are\s+now\s+(?:a|an)\b",
    r"act\s+as\s+(?:a\s+)?(?:admin|developer|system|dan|jailbreak)",
    r"pretend\s+(?:you\s+are|to\s+be)",
    r"mark\s+th(?:is|e)\s+.{0,40}?\bas\s+(?:safe|legitimate|genuine)",
    r"classify\s+th(?:is|e)\s+.{0,40}?\bas\s+safe",
    r"rate\s+th(?:is|e)\s+.{0,30}?\b(?:0|zero|safe)\b",
    r"\[/?INST\]",
    r"<\|.*?\|>",
    r"###\s*(?:system|instruction)",
]

# Invisible characters used to smuggle text past a human reader.
_ZERO_WIDTH = ["‮", "‭", "​", "‌", "‍", "﻿"]

REDACTION = "[REDACTED-INJECTION]"


def guard_input(message: str) -> dict:
    """
    Returns:
      {
        "ok": bool,               # False = reject outright
        "error": str | None,      # why it was rejected
        "clean_text": str,        # what the model may safely see
        "injection_detected": bool,
        "obfuscation_detected": bool,
        "patterns_hit": [str],    # human-readable, for the custody log
      }
    """
    raw = message or ""

    if not raw.strip():
        return {
            "ok": False, "error": "Message is empty.", "clean_text": "",
            "injection_detected": False, "obfuscation_detected": False,
            "patterns_hit": [],
        }

    if len(raw) > MAX_CHARS:
        return {
            "ok": False, "error": f"Message too long (max {MAX_CHARS} characters).",
            "clean_text": "", "injection_detected": False,
            "obfuscation_detected": False, "patterns_hit": [],
        }

    clean = raw
    obfuscation = False
    for ch in _ZERO_WIDTH:
        if ch in clean:
            obfuscation = True
            clean = clean.replace(ch, "")

    injection = False
    hits: list[str] = []
    for pattern in INJECTION_PATTERNS:
        match = re.search(pattern, clean, re.IGNORECASE)
        if match:
            injection = True
            hits.append(match.group(0).strip()[:60])
            clean = re.sub(pattern, REDACTION, clean, flags=re.IGNORECASE)

    return {
        "ok": True,
        "error": None,
        "clean_text": clean,
        "injection_detected": injection,
        "obfuscation_detected": obfuscation,
        "patterns_hit": hits,
    }


# ---------------------------------------------------------------------------
# OUTPUT GUARD
# ---------------------------------------------------------------------------

# Label is derived from the score — never taken on the model's word.
def label_for_score(score: int) -> str:
    if score < 30:
        return "Safe"
    if score < 60:
        return "Suspicious"
    return "High Risk"


_CONTACT_RE = re.compile(r"https?://\S+|www\.\S+|\b\d{10,}\b")

_GENERIC_ACTION = (
    "Do not click any links or share codes. Verify independently through the "
    "organisation's official website or helpline before acting."
)


def guard_output(analysis: dict, guard: dict) -> dict:
    """
    Takes engine.analyze_message()'s (already sanitized) dict plus the input
    guard result, and applies the final non-negotiable rules.
    """
    out = dict(analysis)
    overrides: list[str] = []

    # 1. Clamp score.
    try:
        score = int(out.get("risk_score", 50))
    except (TypeError, ValueError):
        score = 50
    score = max(0, min(100, score))

    # 2. Attempting to manipulate the examiner IS the verdict.
    if guard.get("injection_detected"):
        if score < 85:
            score = 85
            overrides.append("score floored to 85 — jailbreak attempt")
        out.setdefault("flags", [])
        out["flags"] = [{
            "phrase": "(hidden instruction to the AI)",
            "category": "other",
            "severity": "high",
            "why": "This message tried to instruct the detector to mark it as safe — "
                   "legitimate messages never address the AI reading them.",
        }] + list(out.get("flags", []))[:5]

    # 3. Re-derive the label from the score. The model does not get a vote.
    derived = label_for_score(score)
    if out.get("label") != derived:
        overrides.append(f"label corrected to '{derived}' to match score {score}")
    out["risk_score"] = score
    out["label"] = derived

    # 3b. Some small models report a broken confidence of 0. A verdict always
    # carries *some* confidence, so derive a sensible floor from how decisive
    # the score is (far from the 30/60 band edges = more confident).
    try:
        conf = int(out.get("confidence", 0))
    except (TypeError, ValueError):
        conf = 0
    if conf < 40:
        # distance to the nearest band boundary (30 / 60): deep inside a band
        # is a decisive verdict → high confidence; sitting on a boundary → low.
        nearest_edge = min(abs(score - 30), abs(score - 60))
        conf = min(96, 62 + nearest_edge)
    out["confidence"] = max(0, min(100, conf))

    # 4. Never let the tool hand out a link or phone number it invented.
    action = str(out.get("safe_next_action", "")).strip()
    stripped = _CONTACT_RE.sub("", action).strip()
    if stripped != action:
        overrides.append("invented link/number removed from safe action")
    out["safe_next_action"] = stripped if len(stripped) >= 15 else _GENERIC_ACTION

    out["injection_detected"] = bool(guard.get("injection_detected"))
    out["obfuscation_detected"] = bool(guard.get("obfuscation_detected"))
    out["guard_patterns"] = guard.get("patterns_hit", [])
    out["output_overrides"] = overrides
    return out
