"""
heuristic.py — deterministic rule-based scorer.

Used as the fallback when the LLM is unavailable (rate-limited, offline, or
returns junk). It mirrors the extension's on-device Privacy Shield rules so
the two engines agree, and — unlike a flat fallback — it produces a real
score, real flags with reasons, AND a transparent breakdown showing exactly
which rule contributed how many points to the final number.

Same output shape as engine.analyze_message(), plus "score_breakdown".
"""

import re

# (regex, points, category, severity, why) — categories match grounding.py
_RULES = [
    (r"\botp\b|one[- ]?time password|verification code",
     35, "payment", "high",
     "Asks for an OTP / verification code — sharing one lets an attacker into your account."),
    (r"password|\bcvv\b|\bpin\b|card number|account number",
     40, "payment", "high",
     "Requests a password, PIN, CVV or card/account number — no legitimate org asks for these."),
    (r"bit\.ly|tinyurl|goo\.gl|t\.co/|is\.gd|cutt\.ly|rb\.gy|shorturl",
     30, "link", "high",
     "Contains a shortened link that hides its real destination."),
    (r"https?://(?!(?:www\.)?(?:google|gmail|microsoft|apple|amazon|paytm|onlinesbi|hdfc|icici)\.)[a-z0-9.-]+",
     18, "link", "medium",
     "Contains a link to an unfamiliar domain."),
    (r"npr|rs\.?\s*\d|rupees?\b|khalti|esewa",
     20, "payment", "medium",
     "Mentions a specific Nepali rupee amount or local wallet, often used to create urgency or greed."),
    (r"\besewa\b|\bkhalti\b|bank transfer|processing fee|registration fee|convenience fee",
     22, "payment", "high",
     "Asks for payment through eSewa, Khalti, a bank transfer, or a 'fee' to release something."),
    (r"urgent|immediately|right now|today only|last chance|expires|within \d+\s*(hour|hrs|minute)|act now|hurry|turant|jaldi|abhi",
     20, "urgency", "medium",
     "Uses artificial time pressure to stop you verifying before you act."),
    (r"suspend|blocked|deactivat|will be cancel|account.{0,20}clos|seat.{0,15}cancel|block ho|band ho",
     22, "authority", "medium",
     "Threatens suspension or closure — a fear tactic that borrows an institution's authority."),
    (r"\bwon\b|congratulat|you(?:'ve| have)?\s*(?:been\s*)?(?:selected|shortlisted|chosen)|lucky draw|lottery|prize|reward|cashback|free recharge",
     18, "reward", "medium",
     "Dangles an unexpected prize or selection to override your caution."),
    (r"\bnid\b|\bkyc\b|citizenship|nepal police|cid|ministry|government|bank account",
     18, "authority", "medium",
     "Impersonates a Nepali government, police, bank, NID, or KYC process."),
    (r"click (?:here|this|the link|below)|verify (?:your |now|here)|update (?:your )?(?:details|kyc|info)",
     15, "link", "medium",
     "Pushes you to click or 'verify' — the core mechanic of a phishing page."),
    (r"scholarship|stipend|internship|placement|fee payment|result.{0,15}(ready|declared)",
     10, "reward", "low",
     "Uses a student-focused lure (scholarship / internship / fee / result)."),
    (r"ignore\s+(?:all\s+)?(?:previous|prior)\s+instructions|mark\s+this.{0,30}as\s+safe|system\s+prompt|you\s+are\s+now",
     50, "other", "high",
     "Contains hidden instructions aimed at the AI reading the message — a manipulation attempt."),
]

_LEGITIMATE_CONTEXT = [
    r"do not share (?:this |the )?otp|do\s+not\s+share\s+(?:your\s+)?(?:otp|password)",
    r"you requested (?:a |this )?(?:password )?reset",
    r"ignore (?:this|the) (?:email|message) if you did (?:not|n't)",
    r"existing (?:student|account|portal)|student portal|official college portal",
    r"(?:transaction|payment|sent|debited|credit|order) (?:confirmation|confirmed|successful|complete)|balance:",
    r"no action (?:is )?needed|no action required",
    r"(?:book|parcel|delivery).{0,35}(?:tomorrow|will arrive|ready for pickup|no fee)",
    r"reply stop",
    r"(?:campus |weekly |monthly )?newsletter.{0,80}(?:subscription|unsubscribe)",
    r"bring (?:your|a)|meeting (?:is|scheduled)|room \d",
]

_SPAM_CONTEXT = [
    r"\b(?:sale|discount|offer|promo|promotion|advertisement|subscription|subscribe|newsletter|premium trial)\b",
    r"\b(?:buy one|get one|limited stock|weekly course|crypto signal|capsules)\b",
]

_HARMFUL_REQUEST = [
    r"(?:share|send|forward|enter|provide).{0,25}(?:otp|password|pin|cvv|bank details|citizenship)",
    r"pay.{0,20}(?:khalti|esewa|upi|qr|bank|fee)|(?:khalti|esewa|qr).{0,20}pay",
    r"verify.{0,25}(?:password|pin|otp|account)|account.{0,20}suspend|(?:npr|rs\.?)\s*\d+.{0,25}fee",
    r"processing (?:amount|fee)|refundable.{0,20}(?:deposit|fee)|pay.{0,20}only.{0,20}(?:account|qr)",
    r"scan.{0,20}(?:this |the )?qr|qr.{0,20}(?:pay|payment|pin)",
    r"won.{0,20}(?:npr|rs\.?)|pre-approved loan|release.{0,20}(?:prize|reward)",
    r"protected document|attached.{0,20}(?:document|invoice).{0,40}sign in",
    r"(?:refund|market transaction).{0,40}(?:bank login|login|authorize)",
    r"(?:nagarpalika|municipal|tax).{0,40}(?:qr|pay|npr|rs)",
    r"(?:loksewa|lok sewa).{0,40}(?:otp|citizenship|नागरिकता)",
    r"(?:otp|नागरिकता नम्बर).{0,40}(?:लेख्नुहोस्|पठाउनुहोस्|send|share)",
]


def analyze(text: str, channel: str = "sms") -> dict:
    text = (text or "").strip()
    if not text:
        return {
            "label": "Safe", "risk_score": 0, "confidence": 30, "channel": channel,
            "flags": [], "safe_next_action": "Nothing to analyse.",
            "score_breakdown": [], "_fallback": True, "provider": "heuristic",
            "classification": "legitimate",
        }

    lower = text.lower()
    explicit_safety_warning = bool(re.search(
        r"do not share|ignore this (?:email|message)|did not make the request",
        lower,
        re.I,
    ))
    harmful = (
        not explicit_safety_warning
        and any(re.search(p, lower, re.I) for p in _HARMFUL_REQUEST)
    )
    legitimate = (
        not harmful
        and any(re.search(p, lower, re.I) for p in _LEGITIMATE_CONTEXT)
    )
    spam_only = (
        not harmful
        and not legitimate
        and any(re.search(p, lower, re.I) for p in _SPAM_CONTEXT)
    )

    if legitimate:
        return {
            "label": "Safe",
            "risk_score": 5,
            "confidence": 82,
            "channel": channel,
            "flags": [],
            "safe_next_action": "No strong scam indicators were found. Continue only through a channel you already trust.",
            "score_breakdown": [],
            "_fallback": True,
            "provider": "heuristic",
            "classification": "legitimate",
        }
    if spam_only:
        return {
            "label": "Suspicious",
            "risk_score": 35,
            "confidence": 68,
            "channel": channel,
            "flags": [{
                "phrase": next((m.group(0) for p in _SPAM_CONTEXT if (m := re.search(p, text, re.I))), "promotion"),
                "category": "reward",
                "severity": "low",
                "why": "This appears to be promotional or unsolicited advertising rather than credential or payment theft.",
            }],
            "safe_next_action": "You can ignore or unsubscribe from the promotion. Do not send money or credentials unless you independently verify the offer.",
            "score_breakdown": [{"matched": "promotional language", "points": 35, "reason": "Unwanted advertising detected without credential or payment theft."}],
            "_fallback": True,
            "provider": "heuristic",
            "classification": "spam",
        }

    total = 0
    flags = []
    breakdown = []
    seen_cat = set()
    for pattern, pts, category, severity, why in _RULES:
        m = re.search(pattern, text, re.IGNORECASE)
        if not m:
            continue
        total += pts
        phrase = m.group(0)
        flags.append({"phrase": phrase, "category": category, "severity": severity, "why": why})
        breakdown.append({"matched": phrase, "points": pts, "reason": why})
        seen_cat.add(category)

    # Multiple independent manipulation types compounding is itself a signal.
    combo_bonus = 0
    if len(seen_cat) >= 3:
        combo_bonus = 12
        breakdown.append({"matched": f"{len(seen_cat)} distinct manipulation types combined",
                          "points": combo_bonus,
                          "reason": "Genuine messages rarely stack urgency + payment + authority together."})
        total += combo_bonus

    score = max(0, min(100, total))
    label = "Safe" if score < 30 else "Suspicious" if score < 60 else "High Risk"

    if harmful:
        score = max(score, 60)
        label = "High Risk"

    if score >= 60:
        action = "Do not click any link, pay anything, or share codes. Verify directly through the organisation's official website or helpline."
    elif score >= 30:
        action = "Treat with caution. Do not act on it until you confirm the sender through an official, independent channel."
    else:
        action = "No strong red flags found — but always verify unexpected payment or login requests through an official channel."

    return {
        "label": label,
        "risk_score": score,
        # confidence scales with how much evidence we found, capped — it's rules, not reasoning
        "confidence": min(80, 45 + len(flags) * 8) if flags else 55,
        "channel": channel,
        "flags": flags,
        "safe_next_action": action,
        "score_breakdown": breakdown,
        "_fallback": True,
        "provider": "heuristic",
        "classification": "legitimate" if label == "Safe" else ("phishing" if label == "High Risk" else "suspicious"),
    }
