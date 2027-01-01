#!/usr/bin/env python3
"""Measure each rule detector's precision against labelled windows.

Rules are not trained, so every split can be used. For each detector:
  in fault     alert onsets inside a labelled fault window
  in normal    alert onsets inside a labelled normal window
  precision    in fault / (in fault + in normal)
  per hour     onsets per hour of normal flight
PX4 Flight Review "normal" is a weak label (owner rating), so its alerts are
reported separately from the expert/ground-truth labelled sources.
"""

from __future__ import annotations

import json
from collections import defaultdict
from pathlib import Path

import numpy as np

from eda import load
from train import STRIDE_MS

ROOT = Path(__file__).resolve().parents[2]
WORK = ROOT / "data" / "interim" / "v3"


def main() -> int:
    d = load()
    stats: dict[str, dict[str, float]] = defaultdict(lambda: defaultdict(float))
    by_flight: dict[str, list[int]] = defaultdict(list)
    for i, flight in enumerate(d["flight_id"]):
        by_flight[flight].append(i)
    normal_hours = defaultdict(float)
    for flight, rows in by_flight.items():
        rows_arr = np.asarray(rows)
        labels, ends, source = d["label"][rows_arr], d["end_ms"][rows_arr], d["source"][rows_arr[0]]
        kind = "weak" if source == "px4-review" else "labelled"
        normal_hours[kind] += (labels == "normal").sum() * STRIDE_MS / 3.6e6
        path = WORK / "windows" / f"{flight}.rules.jsonl"
        if not path.exists():
            continue
        for line in path.read_text().splitlines():
            if not line.strip():
                continue
            fault = json.loads(line)
            # The newest window that contains the onset decides its label.
            inside = np.flatnonzero((ends - 5000 <= fault["startedAtMs"]) & (fault["startedAtMs"] < ends))
            if inside.size == 0:
                continue
            label = labels[inside[-1]]
            key = fault["detectorId"]
            stats[key]["confidence"] = fault["confidence"]
            if label == "fault":
                stats[key][f"{kind}_fault"] += 1
            elif label == "normal":
                stats[key][f"{kind}_normal"] += 1
    print("| detector | fixed confidence | onsets in fault | onsets in normal (labelled) | measured precision | per normal hour (labelled) | per normal hour (PX4 weak) |")
    print("|---|---:|---:|---:|---:|---:|---:|")
    for key, s in sorted(stats.items()):
        hits, misses = s["labelled_fault"], s["labelled_normal"]
        precision = f"{hits / (hits + misses):.2f}" if hits + misses else "–"
        print(f"| {key} | {s['confidence']:.2f} | {int(hits)} | {int(misses)} | {precision} | "
              f"{misses / normal_hours['labelled']:.2f} | {s['weak_normal'] / normal_hours['weak']:.2f} |")
    print(f"\nNormal flight: {normal_hours['labelled']:.1f} h labelled, {normal_hours['weak']:.1f} h PX4 weak-normal.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
