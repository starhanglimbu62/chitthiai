import json

import pytest

import evaluate_detection as ev
import heuristic


def test_holdout_is_unseen_and_well_formed():
    holdout = ev.load_jsonl(ev.HOLDOUT_PATH)
    original = ev.load_jsonl(ev.DATA_PATH)

    assert 25 <= len(holdout) <= 40
    assert len({r["id"] for r in holdout}) == len(holdout)
    assert all(r["split"] == "paraphrase" for r in holdout)
    assert all(r["label"] in ev.DATASET_LABELS for r in holdout)

    original_messages = {r["message"].strip() for r in original}
    assert not ({r["message"].strip() for r in holdout} & original_messages)

    labels = [r["label"] for r in holdout]
    assert labels.count("legitimate") == 8
    assert labels.count("spam") == 6
    assert sum(r["language"] == "romanized_nepali" and r["label"] == "phishing" for r in holdout) >= 8


def test_report_has_binary_metrics_and_confusion_matrix_without_classification():
    rows = ev.load_jsonl(ev.HOLDOUT_PATH)
    report = ev.report_for(rows, heuristic.analyze)
    overall = report["overall"]

    for key in (
        "false_positive_rate",
        "false_negative_rate",
        "harmful_precision",
        "harmful_recall",
        "confusion_matrix",
    ):
        assert key in overall
    assert sum(overall["confusion_matrix"][band][label] for band in ev.SCORE_BANDS for label in ev.DATASET_LABELS) == len(rows)
    assert "classification" not in json.dumps(report)


def test_live_evaluation_refuses_without_explicit_opt_in(monkeypatch):
    monkeypatch.delenv("RUN_LIVE_LLM_TESTS", raising=False)
    with pytest.raises(SystemExit):
        ev.run_live(ev.load_jsonl(ev.HOLDOUT_PATH), 3)
