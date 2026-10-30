#!/usr/bin/env python3
"""Apply the Phase 5 release gate to a *test* report and stamp the models.

Gate (ml/IMPROVEMENT_PLAN.md):
  model level   false warnings <= 5% of normal flight time, ECE <= 0.05, and
                rules + ML catches more events than rules alone at no more
                than 1.5x the rules' false-alert rate
  per fault     at least 10 test events, event recall >= 80% and median time
                to warning <= 5 s (fewer events cannot show 80% recall reliably)
A model is approved only for the fault classes that pass; the app's
FaultModelDetector stays silent for every other class. Families without a
classifier cannot be measured for recall and are never approved.

Writes the stamped models to apps/live-viewer/src/analysis/models/v2/ and the
decision to ml/models/v2/release.json.
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / "ml" / "models" / "v2"
APP = ROOT / "apps" / "live-viewer" / "src" / "analysis" / "models" / "v2"
GATE = {"recall": 0.80, "false_warning": 0.05, "ece": 0.05, "median_ttw_s": 5.0, "rules_false_alert_factor": 1.5, "min_events": 10}
# Classifier class -> event fault names in the evaluation report.
CLASS_EVENTS = {
    "engine_failure": ["engine_failure"],
    "control_surface_failure": ["control_surface_failure"],
    "navigation_state_estimation": ["altitude", "external_position", "global_position"],
    "vibration_mechanical": ["mechanical"],
}


def decide(entry: dict[str, Any]) -> dict[str, Any]:
    classifier = entry.get("classifier")
    if not classifier:
        return {"approved": False, "approved_faults": [], "reasons": ["no labelled faults for this family: recall cannot be measured"]}
    reasons, approved_faults = [], []
    if classifier["false_warning"] > GATE["false_warning"]:
        reasons.append(f"false warnings {classifier['false_warning']:.1%} > {GATE['false_warning']:.0%}")
    if classifier["ece"] > GATE["ece"]:
        reasons.append(f"ECE {classifier['ece']:.3f} > {GATE['ece']}")
    rules, combined = entry["rules"], entry["rules_plus_ml"]
    rules_hits = sum(f["detected"] for f in rules["faults"].values())
    combined_hits = sum(f["detected"] for f in combined["faults"].values())
    if combined_hits <= rules_hits:
        reasons.append(f"rules + ML catches {combined_hits} events, rules alone {rules_hits}: no gain")
    if combined["false_alerts_per_hour"] > GATE["rules_false_alert_factor"] * max(rules["false_alerts_per_hour"], 1.0):
        reasons.append(f"rules + ML false alerts {combined['false_alerts_per_hour']:.1f}/h vs rules {rules['false_alerts_per_hour']:.1f}/h")
    model_ok = not reasons
    per_fault = {}
    for cls, names in CLASS_EVENTS.items():
        stats = [classifier["faults"][n] for n in names if n in classifier["faults"]]
        if not stats:
            continue
        events = sum(s["events"] for s in stats)
        detected = sum(s["detected"] for s in stats)
        ttws = [s["median_ttw_s"] for s in stats if s["detected"]]
        recall = detected / events
        median_ttw = sorted(ttws)[len(ttws) // 2] if ttws else float("inf")
        enough = events >= GATE["min_events"]
        passed = enough and recall >= GATE["recall"] and median_ttw <= GATE["median_ttw_s"]
        per_fault[cls] = {"events": events, "detected": detected, "recall": recall, "median_ttw_s": median_ttw, "passed": passed}
        if passed and model_ok:
            approved_faults.append(cls)
        elif not enough:
            reasons.append(f"{cls}: only {events} test events, the gate needs {GATE['min_events']}")
        elif not passed:
            reasons.append(f"{cls}: recall {recall:.0%} ({detected}/{events}), median time to warning {median_ttw:.1f} s")
    return {"approved": bool(approved_faults), "approved_faults": approved_faults, "per_fault": per_fault, "reasons": reasons}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("report", type=Path, help="JSON from `evaluate.py --split test --out ...`")
    args = parser.parse_args()
    report = json.loads(args.report.read_text())
    if report["split"] != "test":
        raise SystemExit("the release gate must be applied to the test split")
    APP.mkdir(parents=True, exist_ok=True)
    decisions = {}
    for family, entry in report["families"].items():
        decision = decide(entry)
        decisions[family] = decision
        model = json.loads((SOURCE / f"{family}.json").read_text())
        model["release"] = {"approved": decision["approved"], "approved_faults": decision["approved_faults"],
                            "evaluated_on": "test split, 2026-10-30", "summary": "; ".join(decision["reasons"]) or "all gates passed"}
        target = APP / f"{family}.json"
        if decision["approved"]:
            target.write_text(json.dumps(model, separators=(",", ":"), allow_nan=False) + "\n")
        else:
            # Unapproved models are not bundled: they would only add size to the app.
            target.unlink(missing_ok=True)
            (SOURCE / f"{family}.json").write_text(json.dumps(model, separators=(",", ":"), allow_nan=False) + "\n")
        print(f"{family}: {'APPROVED for ' + ', '.join(decision['approved_faults']) if decision['approved'] else 'NOT approved'}")
        for reason in decision["reasons"]:
            print(f"   - {reason}")
    approved = sorted(family for family, decision in decisions.items() if decision["approved"])
    (APP / "approved.ts").write_text(
        "// Generated by ml/pipeline/release.py from the test-split release gate. Do not edit.\n"
        + "".join(f"import {f} from './{f}.json';\n" for f in approved)
        + f"\nexport const APPROVED_FAULT_MODELS: readonly unknown[] = [{', '.join(approved)}];\n")
    (SOURCE / "release.json").write_text(json.dumps({"gate": GATE, "decisions": decisions}, indent=1) + "\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
