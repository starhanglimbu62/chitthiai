"""heuristic.py — deterministic rule-based scorer.

Loads the single shared rule table in rules.json (also used to generate
extension/rules.js for on-device Privacy Shield scoring). Runs in under a
millisecond with zero network calls and produces a real score, locatable
flags with reasons, a score breakdown, and category-based teaching tips.
"""

import json
import re
from pathlib import Path

RULES_PATH = Path(__file__).resolve().parent / "rules.json"
RULES_DATA = json.loads(RULES_PATH.read_text(encoding="utf-8"))

THRESHOLDS = RULES_DATA["thresholds"]
_COMBO = RULES_DATA["combo_bonus"]
_COMPILED = []
for _rule in RULES_DATA["rules"]:
    _COMPILED.append(
        (
            re.compile(_rule["pattern"], re.IGNORECASE),
            re.compile(_rule["exclude_if"], re.IGNORECASE)
            if _rule.get("exclude_if")
            else None,
            _rule,
        )
    )


def label_for_score(score: int) -> str:
    if score < THRESHOLDS["suspicious"]:
        return "Safe"
    if score < THRESHOLDS["high"]:
        return "Suspicious"
    return "High Risk"


def action_for_label(label: str) -> str:
    key = {"Safe": "safe", "Suspicious": "suspicious", "High Risk": "high"}[label]
    return RULES_DATA["actions"][key]


def teach_tips_for(flags: list) -> list:
    tips = []
    seen_categories = set()
    for f in flags or []:
        category = f.get("category", "other")
        if category in seen_categories:
            continue
        seen_categories.add(category)
        template = RULES_DATA["category_tips"].get(category, RULES_DATA["category_tips"]["other"])
        phrase = str(f.get("phrase", ""))
        short_phrase = phrase if len(phrase) <= 40 else phrase[:37] + "..."
        tips.append(template.replace("{phrase}", short_phrase))
    if not tips:
        tips.append(RULES_DATA["default_tip"])
    return tips


def analyze(text: str, channel: str = "sms") -> dict:
    clean = (text or "").strip()
    ch = channel if channel in ("whatsapp", "email", "sms") else "sms"

    if not clean:
        return {
            "risk_score": 0,
            "label": "Safe",
            "confidence": 60,
            "channel": ch,
            "flags": [],
            "score_breakdown": [],
            "teach_tips": teach_tips_for([]),
            "safe_next_action": action_for_label("Safe"),
            "provider": "heuristic",
            "analysis_source": "rules",
        }

    total = 0
    floor = 0
    categories = set()
    flags = []
    breakdown = []
    seen_phrases = set()

    for regex, ex_regex, rule in _COMPILED:
        match = regex.search(clean)
        if not match:
            continue
        if ex_regex and ex_regex.search(clean):
            continue

        total += rule["points"]
        floor = max(floor, rule.get("floor", 0))
        categories.add(rule["category"])
        phrase = match.group(0).strip()
        key = phrase.lower()
        if key not in seen_phrases:
            seen_phrases.add(key)
            flags.append(
                {
                    "phrase": phrase,
                    "category": rule["category"],
                    "severity": rule["severity"],
                    "why": rule["why"],
                }
            )
        breakdown.append({"matched": phrase, "points": rule["points"], "reason": rule["why"]})

    bonus = 0
    if len(categories) >= _COMBO["min_categories"]:
        bonus = _COMBO["points"]
        breakdown.append(
            {
                "matched": f"{len(categories)} manipulation types combined",
                "points": bonus,
                "reason": _COMBO["reason"],
            }
        )

    raw_total = total + bonus
    score = max(floor, raw_total)
    if floor > raw_total:
        breakdown.append(
            {
                "matched": "Strong credential or advance-fee demand",
                "points": floor - raw_total,
                "reason": "Demanding secrets or upfront release fees is a strong scam signal on its own.",
            }
        )

    score = max(0, min(100, score))
    label = label_for_score(score)
    return {
        "risk_score": score,
        "label": label,
        "confidence": min(85, 50 + len(flags) * 8) if flags else 60,
        "channel": ch,
        "flags": flags,
        "score_breakdown": breakdown,
        "teach_tips": teach_tips_for(flags),
        "safe_next_action": action_for_label(label),
        "provider": "heuristic",
        "analysis_source": "rules",
    }
