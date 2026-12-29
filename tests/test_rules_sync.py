import json
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

import heuristic

ROOT = Path(__file__).parents[1]
CASES = json.loads((ROOT / "tests" / "rule_cases.json").read_text(encoding="utf-8"))


def test_rules_js_is_generated_from_rules_json():
    result = subprocess.run(
        [sys.executable, str(ROOT / "scripts" / "build_rules_js.py"), "--check"],
        capture_output=True,
        text=True,
    )
    assert result.returncode == 0, result.stdout + result.stderr


@pytest.mark.parametrize("case", CASES, ids=[c["text"][:28] for c in CASES])
def test_python_shared_rule_cases(case):
    result = heuristic.analyze(case["text"], case["channel"])
    expected_label = case.get("label")
    if expected_label is not None:
        assert result["label"] == expected_label, result
        assert result["label"] == heuristic.label_for_score(result["risk_score"])
    if "min_score" in case:
        assert result["risk_score"] >= case["min_score"], result
    if "max_score" in case:
        assert result["risk_score"] <= case["max_score"], result
    for flag in result["flags"]:
        assert flag["phrase"].lower() in case["text"].strip().lower()


@pytest.mark.skipif(shutil.which("node") is None, reason="Node.js not installed")
def test_python_and_javascript_scorers_agree_exactly():
    node_script = """
const api = require('./extension/rules.js');
let raw = '';
process.stdin.on('data', (d) => { raw += d; });
process.stdin.on('end', () => {
  const cases = JSON.parse(raw);
  const out = cases.map((c) => {
    const r = api.score(c.text, c.channel);
    return { risk_score: r.risk_score, label: r.label, phrases: r.flags.map((f) => f.phrase) };
  });
  process.stdout.write(JSON.stringify(out));
});
"""
    proc = subprocess.run(
        ["node", "-e", node_script],
        cwd=ROOT,
        input=json.dumps(CASES),
        capture_output=True,
        text=True,
        timeout=30,
    )
    assert proc.returncode == 0, proc.stderr
    js_results = json.loads(proc.stdout)

    assert len(js_results) == len(CASES)
    for case, js in zip(CASES, js_results):
        py = heuristic.analyze(case["text"], case["channel"])
        assert js["risk_score"] == py["risk_score"], (case["text"], js, py)
        assert js["label"] == py["label"], (case["text"], js, py)
        assert js["phrases"] == [f["phrase"] for f in py["flags"]], (case["text"], js, py)
