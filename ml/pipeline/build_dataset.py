#!/usr/bin/env python3
"""Join extracted feature windows with flight labels into one training table.

Input:  data/interim/v3/flights.json and windows/<flight_id>.windows.csv
Output: data/interim/v3/dataset.npz with
  X                float32 [windows, features], NaN = missing
  feature_names    feature column names (from the TypeScript extractor)
  meta columns     flight_id, source, family, split, group, end_ms, label,
                   fault_family, fault, seconds_after_onset
Only windows in the `flying` phase are kept.
"""

from __future__ import annotations

import csv
import hashlib
import json
from collections import Counter
from pathlib import Path
from typing import Any

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
WORK = ROOT / "data" / "interim" / "v3"
WINDOW_MS = 5_000
# A window is labelled with a fault only when at least half of it is after onset.
FAULT_MIN_OVERLAP_MS = WINDOW_MS // 2


def alfa_label(segments: list[dict[str, Any]], end_ms: float) -> tuple[str, str | None, str | None, float]:
    start_ms = end_ms - WINDOW_MS
    for segment in segments:
        if not (segment["start_ms"] <= start_ms and end_ms <= segment["end_ms"]):
            continue
        onset = segment["onset_ms"]
        if onset is None or end_ms <= onset:
            return "normal", None, None, float("nan")
        if end_ms - onset >= FAULT_MIN_OVERLAP_MS:
            return "fault", segment["fault_family"], segment["fault"], (end_ms - onset) / 1000
        return "ambiguous", None, None, float("nan")
    return "unlabelled", None, None, float("nan")


def range_label(ranges: list[dict[str, Any]], end_ms: float) -> tuple[str, str | None, str | None, float]:
    start_ms = end_ms - WINDOW_MS
    hits = [r for r in ranges if r["start_ms"] < end_ms and start_ms < r["end_ms"]]
    if not hits:
        return "unknown", None, None, float("nan")
    families = {r["fault_family"] for r in hits}
    if len(families) > 1:
        return "ambiguous", None, None, float("nan")
    first = min(hits, key=lambda r: r["start_ms"])
    return "fault", first["fault_family"], first["fault"], (end_ms - first["start_ms"]) / 1000


def fingerprint(rows: list[list[float]]) -> str | None:
    """Same log uploaded twice gives identical first windows; None when too short to tell."""
    if len(rows) < 5:
        return None
    block = np.nan_to_num(np.round(np.asarray(rows[:20], dtype=np.float32), 3), nan=-9e9)
    return hashlib.sha256(block.tobytes()).hexdigest()


def label_window(flight: dict[str, Any], end_ms: float) -> tuple[str, str | None, str | None, float]:
    if flight["source"] == "alfa":
        return alfa_label(flight["segments"], end_ms)
    if flight["label"] == "normal":
        return "normal", None, None, float("nan")
    return range_label(flight.get("fault_ranges", []), end_ms)


def main() -> int:
    flights = json.loads((WORK / "flights.json").read_text())
    features: list[list[float]] = []
    meta: dict[str, list[Any]] = {key: [] for key in (
        "flight_id", "source", "family", "split", "group", "end_ms", "label", "fault_family", "fault", "seconds_after_onset")}
    names: list[str] | None = None
    missing = 0
    seen: dict[str, str] = {}
    for flight in flights:
        path = WORK / "windows" / f"{flight['flight_id']}.windows.csv"
        if not path.exists():
            missing += 1
            continue
        with path.open() as handle:
            reader = csv.reader(handle)
            header = next(reader)
            names = names or header[3:]
            if header[3:] != names:
                raise ValueError(f"{path}: feature columns differ from the first file")
            rows = [row for row in reader if row[1] == "flying"]
        vectors = [[float(value) if value else np.nan for value in row[3:]] for row in rows]
        digest = fingerprint(vectors)
        if digest in seen:
            print(f"duplicate of {seen[digest]}: dropped {flight['flight_id']}")
            continue
        if digest:
            seen[digest] = flight["flight_id"]
        for row, vector in zip(rows, vectors):
            end_ms = float(row[0])
            label, family, fault, after = label_window(flight, end_ms)
            features.append(vector)
            for key, value in (("flight_id", flight["flight_id"]), ("source", flight["source"]),
                               ("family", flight["family"]), ("split", flight["split"]), ("group", flight["group"]),
                               ("end_ms", end_ms), ("label", label), ("fault_family", family or ""),
                               ("fault", fault or ""), ("seconds_after_onset", after)):
                meta[key].append(value)
    if names is None:
        raise SystemExit("no windows found; run `npm run ml:extract` first")
    np.savez_compressed(
        WORK / "dataset.npz", X=np.asarray(features, dtype=np.float32), feature_names=np.asarray(names),
        **{key: np.asarray(values) for key, values in meta.items()})
    counts = Counter(zip(meta["source"], meta["label"], meta["fault"]))
    print(f"{len(features)} flying windows from {len(flights) - missing} flights ({missing} without windows)")
    for (source, label, fault), count in sorted(counts.items()):
        print(f"  {source:11s} {label:10s} {fault or '-':26s} {count}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
