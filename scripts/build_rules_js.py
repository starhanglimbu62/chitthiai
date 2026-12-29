"""Generate extension/rules.js from rules.json so Python and JS never drift.

Usage:
    python scripts/build_rules_js.py          # rewrite extension/rules.js
    python scripts/build_rules_js.py --check  # exit 1 if extension/rules.js is stale
"""

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "rules.json"
TARGET = ROOT / "extension" / "rules.js"

JS_TEMPLATE = """// GENERATED from rules.json by scripts/build_rules_js.py — do not edit by hand.
// Shared rule table and deterministic scorer used by the extension, demo inbox,
// and parity tests so on-device and Python fallback verdicts always agree.
(function (root) {
  "use strict";
  const DATA = __DATA__;
  const COMPILED = DATA.rules.map((r) => ({
    id: r.id,
    points: r.points,
    floor: r.floor || 0,
    category: r.category,
    severity: r.severity,
    why: r.why,
    re: new RegExp(r.pattern, "i"),
    ex: r.exclude_if ? new RegExp(r.exclude_if, "i") : null,
  }));

  function labelForScore(score) {
    if (score < DATA.thresholds.suspicious) return "Safe";
    if (score < DATA.thresholds.high) return "Suspicious";
    return "High Risk";
  }

  function actionForLabel(label) {
    if (label === "Safe") return DATA.actions.safe;
    if (label === "Suspicious") return DATA.actions.suspicious;
    return DATA.actions.high;
  }

  function teachTips(flags) {
    const tips = [];
    const seen = new Set();
    for (const f of flags || []) {
      if (seen.has(f.category)) continue;
      seen.add(f.category);
      const template = DATA.category_tips[f.category] || DATA.category_tips.other;
      const phrase = String(f.phrase || "");
      const shortPhrase = phrase.length <= 40 ? phrase : phrase.slice(0, 37) + "...";
      tips.push(template.replace("{phrase}", shortPhrase));
    }
    if (!tips.length) tips.push(DATA.default_tip);
    return tips;
  }

  function score(text, channel) {
    const clean = String(text || "").trim();
    const ch = channel === "whatsapp" || channel === "email" ? channel : "sms";
    if (!clean) {
      return {
        risk_score: 0,
        label: "Safe",
        confidence: 60,
        channel: ch,
        flags: [],
        score_breakdown: [],
        teach_tips: teachTips([]),
        safe_next_action: DATA.actions.safe,
        provider: "heuristic",
        analysis_source: "rules",
      };
    }

    let total = 0;
    let floor = 0;
    const categories = new Set();
    const flags = [];
    const breakdown = [];
    const seenPhrases = new Set();

    for (const rule of COMPILED) {
      const m = rule.re.exec(clean);
      if (!m) continue;
      if (rule.ex && rule.ex.test(clean)) continue;
      total += rule.points;
      if (rule.floor > floor) floor = rule.floor;
      categories.add(rule.category);
      const phrase = m[0].trim();
      const key = phrase.toLowerCase();
      if (!seenPhrases.has(key)) {
        seenPhrases.add(key);
        flags.push({ phrase, category: rule.category, severity: rule.severity, why: rule.why });
      }
      breakdown.push({ matched: phrase, points: rule.points, reason: rule.why });
    }

    let bonus = 0;
    if (categories.size >= DATA.combo_bonus.min_categories) {
      bonus = DATA.combo_bonus.points;
      breakdown.push({
        matched: categories.size + " manipulation types combined",
        points: bonus,
        reason: DATA.combo_bonus.reason,
      });
    }

    const rawTotal = total + bonus;
    let score = Math.max(floor, rawTotal);
    if (floor > rawTotal) {
      breakdown.push({
        matched: "Strong credential or advance-fee demand",
        points: floor - rawTotal,
        reason: "Demanding secrets or upfront release fees is a strong scam signal on its own.",
      });
    }
    score = Math.max(0, Math.min(100, score));
    const label = labelForScore(score);

    return {
      risk_score: score,
      label,
      confidence: flags.length ? Math.min(85, 50 + flags.length * 8) : 60,
      channel: ch,
      flags,
      score_breakdown: breakdown,
      teach_tips: teachTips(flags),
      safe_next_action: actionForLabel(label),
      provider: "heuristic",
      analysis_source: "rules",
    };
  }

  const api = { data: DATA, score, teachTips, labelForScore };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.ChitthiAIRules = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
"""


def render_rules_js() -> str:
    raw = json.loads(SOURCE.read_text(encoding="utf-8"))
    payload = json.dumps(raw, ensure_ascii=False, separators=(",", ":"))
    return JS_TEMPLATE.replace("__DATA__", payload)


def main() -> int:
    expected = render_rules_js()
    if "--check" in sys.argv:
        current = TARGET.read_text(encoding="utf-8") if TARGET.exists() else ""
        if current != expected:
            print("extension/rules.js is out of date; run: python scripts/build_rules_js.py")
            return 1
        return 0
    TARGET.write_text(expected, encoding="utf-8", newline="\n")
    print(f"Wrote {TARGET.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
