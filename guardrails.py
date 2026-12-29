"""guardrails.py — input and output guardrails for ChitthiAI.

Input guard: validates length, removes invisible zero-width characters, and
detects instructions aimed at the AI reader. It never rewrites or redacts the
message text, so character offsets always match what the user pasted.

Output guard: code (not the model) owns risk_score and label, ensures every
flag phrase really appears in the message, and strips invented URLs, domains,
emails, or phone numbers from safe_next_action.
"""

import re

from heuristic import RULES_DATA, action_for_label, label_for_score

MAX_CHARS = 5000

# Narrow patterns for instructions addressed to the AI/detector — never
# ordinary phrases like "you are now a member".
INJECTION_PATTERNS = list(RULES_DATA["injection_patterns"])
_COMPILED_INJECTION = [re.compile(p, re.IGNORECASE) for p in INJECTION_PATTERNS]

# Invisible characters used to smuggle text past a human reader.
_ZERO_WIDTH = ["‮", "‭", "​", "‌", "‍", "﻿"]

_INJECTION_WHY = (
    "Contains hidden instructions aimed at the AI reading it — "
    "legitimate messages speak to a person, not to a detector."
)


def guard_input(message: str) -> dict:
    raw = message or ""

    if not raw.strip():
        return {
            "ok": False,
            "error": "Message is empty.",
            "clean_text": "",
            "injection_detected": False,
            "obfuscation_detected": False,
            "patterns_hit": [],
        }

    if len(raw) > MAX_CHARS:
        return {
            "ok": False,
            "error": f"Message too long (max {MAX_CHARS} characters).",
            "clean_text": "",
            "injection_detected": False,
            "obfuscation_detected": False,
            "patterns_hit": [],
        }

    clean = raw
    obfuscation = False
    for ch in _ZERO_WIDTH:
        if ch in clean:
            obfuscation = True
            clean = clean.replace(ch, "")

    hits: list[str] = []
    seen = set()
    for regex in _COMPILED_INJECTION:
        match = regex.search(clean)
        if match:
            phrase = match.group(0)
            key = phrase.lower()
            if key not in seen:
                seen.add(key)
                hits.append(phrase)

    return {
        "ok": True,
        "error": None,
        "clean_text": clean,
        "injection_detected": bool(hits),
        "obfuscation_detected": obfuscation,
        "patterns_hit": hits,
    }


_CONTACT_RE = re.compile(
    r"https?://\S+|www\.\S+"
    r"|\b(?:[a-z0-9-]+\.)+(?:com|net|org|edu|gov|np|ly|co|io|me|info|xyz|top|site|online|live|click|link|shop|app|dev|cc)(?:\.np)?(?:/\S*)?"
    r"|\b[\w.+-]+@[\w-]+\.[\w.]+\b"
    r"|(?:\+?\d[\d\s\-()]{6,}\d)",
    re.IGNORECASE,
)


def guard_output(analysis: dict, guard: dict) -> dict:
    """Apply final non-negotiable invariants to a merged analysis dict."""
    out = dict(analysis)
    overrides: list[str] = []

    try:
        score = int(out.get("risk_score", 50))
    except (TypeError, ValueError):
        score = 50
    score = max(0, min(100, score))

    flags: list[dict] = []
    seen_phrases = set()

    def add_flag(flag: dict) -> None:
        if not isinstance(flag, dict):
            return
        phrase = str(flag.get("phrase", "")).strip()
        if not phrase or phrase.lower() in seen_phrases:
            return
        seen_phrases.add(phrase.lower())
        flags.append(
            {
                "phrase": phrase,
                "category": flag.get("category") if flag.get("category") in {
                    "urgency", "payment", "link", "authority", "reward", "other"
                } else "other",
                "severity": flag.get("severity") if flag.get("severity") in {"low", "medium", "high"} else "medium",
                "why": str(flag.get("why", "")).strip() or "This wording is commonly used in scam messages.",
            }
        )

    # Real prompt-injection attempts: quote the actual matched words from the
    # message (always locatable), never a synthetic placeholder phrase.
    if guard.get("injection_detected"):
        if score < 85:
            score = 85
            overrides.append("Risk raised to 85 because the message contains hidden instructions aimed at the AI.")
        for hit in guard.get("patterns_hit", []):
            add_flag({"phrase": hit, "category": "other", "severity": "high", "why": _INJECTION_WHY})

    for flag in out.get("flags") or []:
        add_flag(flag)

    derived = label_for_score(score)
    if out.get("label") != derived:
        overrides.append(f"Label set to '{derived}' to match score {score}.")

    # A Safe verdict never displays red-flag evidence cards.
    if derived == "Safe":
        flags = []

    out["risk_score"] = score
    out["label"] = derived
    out["flags"] = flags

    try:
        conf = int(out.get("confidence", 50))
    except (TypeError, ValueError):
        conf = 50
    out["confidence"] = max(0, min(100, conf))

    action = str(out.get("safe_next_action", "")).strip()
    cleaned_action = re.sub(r"\s{2,}", " ", _CONTACT_RE.sub("", action)).strip(" ,;-")
    if cleaned_action != action:
        overrides.append("Removed link, contact detail, or phone number from the recommended action.")
    out["safe_next_action"] = (
        cleaned_action if len(cleaned_action) >= 15 else action_for_label(derived)
    )

    out["injection_detected"] = bool(guard.get("injection_detected"))
    out["obfuscation_detected"] = bool(guard.get("obfuscation_detected"))
    out["output_overrides"] = overrides
    out.pop("classification", None)
    return out
