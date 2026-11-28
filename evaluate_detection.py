"""Reproducible local evaluation of ChitthiAI's deterministic fallback."""

import json
from collections import Counter, defaultdict
from pathlib import Path

import heuristic


DATA_PATH = Path(__file__).parent / "data" / "chitthiai_messages.jsonl"


def metrics(rows):
    labels = sorted({row["label"] for row in rows})
    output = {}
    tp = fp = fn = 0
    for label in labels:
        expected = sum(row["label"] == label for row in rows)
        predicted = sum(row["predicted"] == label for row in rows)
        current_tp = sum(row["label"] == label and row["predicted"] == label for row in rows)
        current_fp = predicted - current_tp
        current_fn = expected - current_tp
        precision = current_tp / predicted if predicted else 0.0
        recall = current_tp / expected if expected else 0.0
        f1 = 2 * precision * recall / (precision + recall) if precision + recall else 0.0
        output[label] = {
            "precision": round(precision, 3),
            "recall": round(recall, 3),
            "f1": round(f1, 3),
        }
        tp += current_tp
        fp += current_fp
        fn += current_fn
    accuracy = sum(row["label"] == row["predicted"] for row in rows) / len(rows) if rows else 0.0
    binary_true_positive = sum(row["label"] != "legitimate" and row["predicted"] != "legitimate" for row in rows)
    binary_true_negative = sum(row["label"] == "legitimate" and row["predicted"] == "legitimate" for row in rows)
    false_positive = sum(row["label"] == "legitimate" and row["predicted"] != "legitimate" for row in rows)
    false_negative = sum(row["label"] != "legitimate" and row["predicted"] == "legitimate" for row in rows)
    legitimate = sum(row["label"] == "legitimate" for row in rows)
    harmful = sum(row["label"] != "legitimate" for row in rows)
    return {
        "accuracy": round(accuracy, 3),
        "per_label": output,
        "false_positive_rate": round(false_positive / legitimate, 3) if legitimate else 0.0,
        "false_negative_rate": round(false_negative / harmful, 3) if harmful else 0.0,
        "false_positives": false_positive,
        "false_negatives": false_negative,
        "binary_true_positives": binary_true_positive,
        "binary_true_negatives": binary_true_negative,
    }


def main():
    examples = []
    with DATA_PATH.open("r", encoding="utf-8") as handle:
        for line in handle:
            if line.strip():
                examples.append(json.loads(line))
    test_rows = [item for item in examples if item["split"] == "test"]
    evaluated = []
    for item in test_rows:
        result = heuristic.analyze(item["message"], item["channel"])
        predicted = result.get("classification", "suspicious")
        if predicted == "scam":
            predicted = "phishing"
        evaluated.append({**item, "predicted": predicted})

    report = {
        "dataset": {
            "total": len(examples),
            "test": len(test_rows),
            "splits": dict(Counter(item["split"] for item in examples)),
            "labels": dict(Counter(item["label"] for item in examples)),
            "channels": dict(Counter(item["channel"] for item in examples)),
            "languages": dict(Counter(item["language"] for item in examples)),
        },
        "overall": metrics(evaluated),
        "by_channel": {},
        "by_language": {},
    }
    for field in ("channel", "language"):
        groups = defaultdict(list)
        for row in evaluated:
            groups[row[field]].append(row)
        report["by_" + field] = {
            key: metrics(rows)
            for key, rows in sorted(groups.items())
        }

    print(json.dumps(report, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
