"""Evaluation of ChitthiAI detection rules and (optionally) the live /analyze pipeline.

Default mode (fast, offline, zero API calls):
    python evaluate_detection.py

Evaluates deterministic `heuristic.analyze` rules on:
  1. The 36 `test` rows in data/chitthiai_messages.jsonl (templated dataset split).
  2. data/paraphrase_holdout.jsonl — 28 hand-written unseen messages written
     AFTER the shared rules were frozen (hard negatives, promos, Romanized
     Nepali and conversational English scams).

Live mode (makes real LLM API calls through the full server /analyze handler):
    RUN_LIVE_LLM_TESTS=1 python evaluate_detection.py --live --live-limit 12

Binary metrics treat `Safe` as legitimate and `Suspicious`/`High Risk` as
positive (not Safe), matching the verdict taxonomy — no parallel `classification`
field is needed. Also reports a 3x3 score-band confusion matrix vs dataset labels.
"""

import argparse
import json
import os
import sys
import time
from collections import Counter, defaultdict
from pathlib import Path

import heuristic

ROOT = Path(__file__).resolve().parent
DATA_PATH = ROOT / "data" / "chitthiai_messages.jsonl"
HOLDOUT_PATH = ROOT / "data" / "paraphrase_holdout.jsonl"
DATASET_LABELS = ("legitimate", "spam", "phishing")
SCORE_BANDS = ("Safe", "Suspicious", "High Risk")


def load_jsonl(path: Path) -> list[dict]:
    with path.open("r", encoding="utf-8") as handle:
        return [json.loads(line) for line in handle if line.strip()]


def metrics(rows):
    """rows: iterable of dicts with `label` (dataset) and `band` (Safe/...)."""
    rows = list(rows)
    legitimate = sum(r["label"] == "legitimate" for r in rows)
    harmful = len(rows) - legitimate
    fp = sum(r["label"] == "legitimate" and r["band"] != "Safe" for r in rows)
    fn = sum(r["label"] != "legitimate" and r["band"] == "Safe" for r in rows)
    tp = harmful - fn
    tn = legitimate - fp
    precision = tp / (tp + fp) if (tp + fp) else 0.0
    recall = tp / (tp + fn) if (tp + fn) else 0.0
    return {
        "count": len(rows),
        "legitimate": legitimate,
        "harmful": harmful,
        "true_positives": tp,
        "true_negatives": tn,
        "false_positives": fp,
        "false_negatives": fn,
        "false_positive_rate": round(fp / legitimate, 3) if legitimate else 0.0,
        "false_negative_rate": round(fn / harmful, 3) if harmful else 0.0,
        "harmful_precision": round(precision, 3),
        "harmful_recall": round(recall, 3),
        "confusion_matrix": {
            band: {
                label: sum(r["band"] == band and r["label"] == label for r in rows)
                for label in DATASET_LABELS
            }
            for band in SCORE_BANDS
        },
    }


def evaluate_rows(examples, scorer):
    return [
        {**item, "band": scorer(item["message"], item["channel"])["label"]}
        for item in examples
    ]


def report_for(examples, scorer):
    evaluated = evaluate_rows(examples, scorer)
    report = {"overall": metrics(evaluated), "by_channel": {}}
    channels = defaultdict(list)
    for row in evaluated:
        channels[row["channel"]].append(row)
    report["by_channel"] = {ch: metrics(rows) for ch, rows in sorted(channels.items())}
    return report


def balanced_sample(rows, limit: int) -> list[dict]:
    """Deterministic round-robin sample across labels so small samples stay mixed."""
    buckets = {label: [r for r in rows if r["label"] == label] for label in DATASET_LABELS}
    indices = {label: 0 for label in DATASET_LABELS}
    picked = []
    while len(picked) < limit:
        progressed = False
        for label in DATASET_LABELS:
            idx = indices[label]
            if idx < len(buckets[label]):
                if len(picked) >= limit:
                    break
                picked.append(buckets[label][idx])
                indices[label] += 1
                progressed = True
        if not progressed:
            break
    return picked


def run_live(rows, limit: int) -> dict:
    if os.environ.get("RUN_LIVE_LLM_TESTS") != "1":
        raise SystemExit(
            "Refusing live evaluation: pass --live AND set RUN_LIVE_LLM_TESTS=1 "
            "(live runs call real LLM APIs and use provider quota)."
        )

    import server  # noqa: PLC0415 — imported lazily only for --live

    providers = server.health().get("providers", [])
    if not providers:
        raise SystemExit(
            "Refusing live evaluation: no GROQ_API_KEY, GEMINI_API_KEY, or "
            "OPENAI_API_KEY configured (running now would only test fallback rules)."
        )

    sample = balanced_sample(rows, limit)
    provider_counts: Counter = Counter()

    def live_scorer(message: str, channel: str) -> dict:
        resp = server.analyze(server.AnalyzeIn(message=message, channel=channel))
        if not isinstance(resp, dict) or "label" not in resp:
            raise RuntimeError(f"/analyze returned an error during live evaluation: {resp!r}")
        provider_counts[str(resp.get("provider", "unknown"))] += 1
        time.sleep(0.3)  # gentle pacing for provider RPM limits
        return {"label": resp["label"]}

    report = report_for(sample, live_scorer)
    report["note"] = (
        "Full server /analyze handler (guardrails + LLM providers + rule score floor "
        "max(ai_score, rule_score)). Small balanced sample of the unseen holdout."
    )
    report["configured_providers"] = providers
    report["provider_counts"] = dict(provider_counts)
    report["sample_ids"] = [r["id"] for r in sample]
    return report


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--live",
        action="store_true",
        help="Also run the full /analyze pipeline on a small balanced holdout sample "
        "(requires RUN_LIVE_LLM_TESTS=1 and a provider API key).",
    )
    parser.add_argument(
        "--live-limit",
        type=int,
        default=12,
        help="Maximum number of holdout rows for --live (default: 12).",
    )
    args = parser.parse_args()

    all_rows = load_jsonl(DATA_PATH)
    test_rows = [item for item in all_rows if item.get("split") == "test"]
    holdout_rows = load_jsonl(HOLDOUT_PATH)

    report = {
        "notes": {
            "binary_metric": (
                "Harmful = predicted not Safe (Suspicious or High Risk). "
                "Truth positive = dataset label != legitimate (spam or phishing). "
                "Recall = share of non-legitimate rows scored non-Safe."
            ),
            "offline_scope": (
                "test_split and paraphrase_holdout measure ONLY deterministic "
                "heuristic.analyze rules (on-device / offline fallback), NOT LLM accuracy. "
                "Pass --live with RUN_LIVE_LLM_TESTS=1 to measure the live /analyze pipeline."
            ),
            "holdout_provenance": (
                "28 hand-written messages written after rules.json was frozen. "
                "Rules were not tuned against holdout results."
            ),
        },
        "dataset": {
            "total": len(all_rows),
            "test": len(test_rows),
            "splits": dict(Counter(item["split"] for item in all_rows)),
            "labels": dict(Counter(item["label"] for item in all_rows)),
        },
        "holdout": {
            "total": len(holdout_rows),
            "labels": dict(Counter(item["label"] for item in holdout_rows)),
            "languages": dict(Counter(item["language"] for item in holdout_rows)),
        },
        "test_split": report_for(test_rows, heuristic.analyze),
        "paraphrase_holdout": report_for(holdout_rows, heuristic.analyze),
    }

    if args.live:
        report["live_pipeline"] = run_live(holdout_rows, max(1, args.live_limit))

    print(json.dumps(report, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
