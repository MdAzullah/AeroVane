#!/usr/bin/env python3
"""Phase 5: score a split against the release gate and against the rule detectors.

  python3 evaluate.py --split validation   # development, as often as needed
  python3 evaluate.py --split test         # once, for the release decision

Definitions (per vehicle family, persistent = two consecutive windows):
  event              a contiguous run of fault windows in one flight (one injected
                     failure, or one expert-marked anomaly range)
  recall             share of events with a persistent alert during the event
  time to warning    seconds from fault onset to the first alerting window
  false warning      share of normal windows covered by a persistent alert
  false alerts / h   alert onsets in normal windows per hour of normal flight
  ECE                expected calibration error of P(fault), 10 equal-width bins
  rules              the app's rule detectors (scripts/ml/extract-windows.ts),
                     credited with an event when a rule fault starts inside it
"""

from __future__ import annotations

import argparse
import json
import math
from collections import defaultdict
from pathlib import Path
from typing import Any

import numpy as np

from eda import load
from train import STRIDE_MS, alerts, previous_window

ROOT = Path(__file__).resolve().parents[2]
WORK = ROOT / "data" / "interim" / "v3"
GATE = {"recall": 0.80, "false_warning": 0.05, "ece": 0.05, "median_ttw_s": 5.0}


def events(d: dict[str, np.ndarray], rows: np.ndarray) -> list[dict[str, Any]]:
    """Group fault windows into per-flight contiguous events."""
    found: list[dict[str, Any]] = []
    order = np.lexsort((d["end_ms"][rows], d["flight_id"][rows]))
    indices = np.flatnonzero(rows)[order]
    current: dict[str, Any] | None = None
    for i in indices:
        if d["label"][i] != "fault":
            current = None
            continue
        same = (current and current["flight"] == d["flight_id"][i] and current["fault"] == d["fault"][i]
                and d["end_ms"][i] - d["end_ms"][current["rows"][-1]] <= STRIDE_MS)
        if not same:
            onset = d["end_ms"][i] - 1000 * d["seconds_after_onset"][i]
            current = {"flight": d["flight_id"][i], "fault": d["fault"][i], "fault_family": d["fault_family"][i],
                       "onset_ms": onset, "rows": []}
            found.append(current)
        current["rows"].append(i)
    for event in found:
        event["end_ms"] = d["end_ms"][event["rows"][-1]]
    return found


def ece(probability: np.ndarray, outcome: np.ndarray, bins: int = 10) -> float:
    edges = np.linspace(0, 1, bins + 1)
    total = 0.0
    for low, high in zip(edges[:-1], edges[1:]):
        inside = (probability >= low) & ((probability < high) | (high == 1.0))
        if inside.any():
            total += inside.mean() * abs(probability[inside].mean() - outcome[inside].mean())
    return total


def wilson(successes: int, total: int, z: float = 1.96) -> tuple[float, float]:
    """95% confidence interval for a proportion; honest about small samples."""
    if total == 0:
        return (0.0, 1.0)
    p = successes / total
    centre = (p + z * z / (2 * total)) / (1 + z * z / total)
    half = z * math.sqrt(p * (1 - p) / total + z * z / (4 * total * total)) / (1 + z * z / total)
    return (max(0.0, centre - half), min(1.0, centre + half))


def rule_onsets(flight_ids: set[str]) -> dict[str, list[float]]:
    onsets: dict[str, list[float]] = defaultdict(list)
    for flight in flight_ids:
        path = WORK / "windows" / f"{flight}.rules.jsonl"
        if path.exists():
            onsets[flight] = [json.loads(line)["startedAtMs"] for line in path.read_text().splitlines() if line.strip()]
    return onsets


# Event fault -> the classifier class whose alert names it correctly.
EVENT_CLASS = {"engine_failure": "engine_failure", "control_surface_failure": "control_surface_failure",
               "altitude": "navigation_state_estimation", "external_position": "navigation_state_estimation",
               "global_position": "navigation_state_estimation", "mechanical": "vibration_mechanical"}


def score_detector(d, rows, alert, probability=None, predicted=None) -> dict[str, Any]:
    """With `predicted`, an event counts only if an alert inside it names the right
    class, which is what the app shows. Without it, any alert counts."""
    normal = rows & (d["label"] == "normal")
    previous = previous_window(d["flight_id"], d["end_ms"])
    onsets = alert & ~(alert[np.maximum(previous, 0)] & (previous >= 0))
    normal_hours = normal.sum() * STRIDE_MS / 3.6e6
    result: dict[str, Any] = {
        "false_warning": float(alert[normal].mean()) if normal.any() else float("nan"),
        "false_alerts_per_hour": float((onsets & normal).sum() / normal_hours) if normal_hours else float("nan"),
        "normal_hours": normal_hours,
        "false_warning_by_source": {s: float(alert[normal & (d["source"] == s)].mean()) for s in sorted(set(d["source"][normal]))},
    }
    per_fault: dict[str, dict[str, Any]] = defaultdict(lambda: {"events": 0, "detected": 0, "ttw": []})
    for event in events(d, rows):
        stats = per_fault[event["fault"]]
        stats["events"] += 1
        hits = [i for i in event["rows"] if alert[i] and (predicted is None or predicted[i] == EVENT_CLASS[event["fault"]])]
        if hits:
            stats["detected"] += 1
            stats["ttw"].append(float(min(d["end_ms"][i] for i in hits) - event["onset_ms"]) / 1000)
    result["faults"] = {fault: summarise(stats) for fault, stats in sorted(per_fault.items())}
    if probability is not None:
        labelled = rows & np.isin(d["label"], ["normal", "fault"]) & ~np.isnan(probability)
        result["ece"] = ece(probability[labelled], (d["label"][labelled] == "fault").astype(float))
    return result


def summarise(stats: dict[str, Any]) -> dict[str, Any]:
    low, high = wilson(stats["detected"], stats["events"])
    return {"events": stats["events"], "detected": stats["detected"],
            "recall": stats["detected"] / stats["events"] if stats["events"] else float("nan"),
            "recall_95ci": [low, high], "median_ttw_s": float(np.median(stats["ttw"])) if stats["ttw"] else float("nan")}


def rule_windows(d, rows) -> np.ndarray:
    """True for windows in which a rule detector raised a new fault."""
    onsets = rule_onsets(set(d["flight_id"][rows]))
    started = np.zeros(len(d["label"]), dtype=bool)
    for i in np.flatnonzero(rows):
        started[i] = any(d["end_ms"][i] - STRIDE_MS <= t < d["end_ms"][i] for t in onsets.get(d["flight_id"][i], ()))
    return started


def score_rules(d, rows, started: np.ndarray) -> dict[str, Any]:
    onsets = rule_onsets(set(d["flight_id"][rows]))
    normal = rows & (d["label"] == "normal")
    normal_hours = normal.sum() * STRIDE_MS / 3.6e6
    per_fault: dict[str, dict[str, Any]] = defaultdict(lambda: {"events": 0, "detected": 0, "ttw": []})
    for event in events(d, rows):
        stats = per_fault[event["fault"]]
        stats["events"] += 1
        inside = [t for t in onsets.get(event["flight"], ()) if event["onset_ms"] <= t <= event["end_ms"]]
        if inside:
            stats["detected"] += 1
            stats["ttw"].append((min(inside) - event["onset_ms"]) / 1000)
    return {"false_alerts_per_hour": float((started & normal).sum() / normal_hours) if normal_hours else float("nan"),
            "faults": {fault: summarise(stats) for fault, stats in sorted(per_fault.items())}}


def score_combined(d, rows, ml_alert: np.ndarray, started: np.ndarray, predicted=None) -> dict[str, Any]:
    """Rules OR ML, as the app runs them. False alerts are ML onsets plus rule onsets.
    A rule alert counts as a catch for any event (rules name their own condition)."""
    ml = score_detector(d, rows, ml_alert)
    normal = rows & (d["label"] == "normal")
    normal_hours = normal.sum() * STRIDE_MS / 3.6e6
    per_fault: dict[str, dict[str, Any]] = defaultdict(lambda: {"events": 0, "detected": 0, "ttw": []})
    for event in events(d, rows):
        stats = per_fault[event["fault"]]
        stats["events"] += 1
        hits = [i for i in event["rows"] if started[i] or (ml_alert[i] and (predicted is None or predicted[i] == EVENT_CLASS[event["fault"]]))]
        if hits:
            stats["detected"] += 1
            stats["ttw"].append(float(min(d["end_ms"][i] for i in hits) - event["onset_ms"]) / 1000)
    rule_rate = (started & normal).sum() / normal_hours if normal_hours else float("nan")
    return {"false_alerts_per_hour": ml["false_alerts_per_hour"] + rule_rate,
            "faults": {fault: summarise(stats) for fault, stats in sorted(per_fault.items())}}


def evaluate(split: str) -> dict[str, Any]:
    d = load()
    report: dict[str, Any] = {"split": split, "gate": GATE, "families": {}}
    for family in ("multicopter", "fixed_wing", "vtol_hybrid"):
        model = json.loads((ROOT / "ml" / "models" / "v3" / f"{family}.json").read_text())
        scores = np.load(WORK / f"scores-{family}.npz")
        rows = (d["family"] == family) & (d["split"] == split)
        anomaly_alert = alerts(np.nan_to_num(scores["anomaly"], nan=-1), previous_window(d["flight_id"], d["end_ms"]), model["normal_model"]["threshold"]) & rows
        started = rule_windows(d, rows)
        entry: dict[str, Any] = {"normal_model": score_detector(d, rows, anomaly_alert), "rules": score_rules(d, rows, started)}
        if "fault_score" in scores:
            probability = scores["fault_score"]
            classifier_alert = alerts(np.nan_to_num(probability, nan=-1), previous_window(d["flight_id"], d["end_ms"]), model["decision_threshold"]) & rows
            predicted = scores["predicted"]
            entry["classifier"] = score_detector(d, rows, classifier_alert, probability, predicted)
            entry["classifier_any_fault"] = score_detector(d, rows, classifier_alert)
            entry["rules_plus_ml"] = score_combined(d, rows, classifier_alert, started, predicted)
        report["families"][family] = entry
    return report


def print_report(report: dict[str, Any]) -> None:
    for family, entry in report["families"].items():
        print(f"\n=== {family} ({report['split']}) ===")
        for name in ("classifier", "classifier_any_fault", "normal_model", "rules", "rules_plus_ml"):
            if name not in entry:
                continue
            result = entry[name]
            extra = f" ECE {result['ece']:.3f}" if "ece" in result else ""
            fw = f"false-warning {100 * result['false_warning']:.1f}% " if "false_warning" in result else ""
            print(f"  {name:12s} {fw}false alerts/h {result['false_alerts_per_hour']:.2f}{extra}")
            if "false_warning_by_source" in result:
                print("               by source: " + ", ".join(f"{s} {100 * v:.1f}%" for s, v in result["false_warning_by_source"].items()))
            for fault, stats in result["faults"].items():
                low, high = stats["recall_95ci"]
                print(f"      {fault:28s} {stats['detected']}/{stats['events']} recall {stats['recall']:.2f} [{low:.2f}-{high:.2f}] ttw {stats['median_ttw_s']:.1f}s")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--split", choices=["validation", "test"], required=True)
    parser.add_argument("--out", type=Path)
    args = parser.parse_args()
    report = evaluate(args.split)
    print_report(report)
    if args.out:
        args.out.write_text(json.dumps(report, indent=1) + "\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
