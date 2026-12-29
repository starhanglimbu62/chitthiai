"""Local evaluation of ChitthiAI's deterministic fallback rules.

Reports binary harmful-vs-legitimate metrics plus a score-band confusion
matrix (Safe / Suspicious / High Risk vs dataset labels) so no parallel
`classification` taxonomy is needed. These numbers measure the offline
rules only, not the live LLM pipeline.
"""

import json
from collections import Counter, defaultdict
from pathlib import Path

import heuristic

DATA_PATH = Path(__file__).parent / "data" / "chitthiai_messages.jsonl"
DATASET_LABELS = ("legitimate", "spam", "phishing")
SCORE_BANDS = ("Safe", "Suspicious", "High Risk")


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
        "false_positives": fp,
        "false_negatives": fn,
        "false_positive_rate": round(fp / legitimate, 3) if legitimate else 0.0,
        "false_negative_rate": round(fn / harmful, 3) if harmful else 0.0,
        "harmful_precision": round(precision, 3),
        "harmful_recall": round(recall, 3),
        "confusion_matrix": {
            band: {
                label: sum(
                    r["band"] == band and r["label"] == label for r in rows
                )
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
    report["by_channel"] = {
        ch: metrics(rows) for ch, rows in sorted(channels.items())
    }
    return report


def main():
    with DATA_PATH.open("r", encoding="utf-8") as handle:
        examples = [json.loads(line) for line in handle if line.strip()]

    test_rows = [item for item in examples if item["split"] == "test"]
    report = {
        "note": "Deterministic fallback rules only — not live LLM accuracy.",
        "dataset": {
            "total": len(examples),
            "test": len(test_rows),
            "splits": dict(Counter(item["split"] for item in examples)),
            "labels": dict(Counter(item["label"] for item in examples)),
        },
        "test_split": report_for(test_rows, heuristic.analyze),
    }
    print(json.dumps(report, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
