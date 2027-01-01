#!/usr/bin/env python3
"""Build the v2 flight list: one row per flight with source, family, split and labels.

Outputs (under data/interim/v3/):
  flights.json  full metadata, including label segments, for build_dataset.py
  flights.tsv   "<flight_id>\\t<path>" for `npm run ml:extract`
  jsonl/        canonical samples for every ULog (PX4 has no parser in the app)

Splits are assigned per *group* (aircraft or recording session), never per
window, so one aircraft never appears in both training and test.
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import json
import struct
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT / "data" / "raw"
OUT = ROOT / "data" / "interim" / "v3"
sys.path.insert(0, str(ROOT / "ml" / "ingestion"))

OWN_FLEET = ROOT / "data" / "realdronelogs"
ULOG_RATE_HZ = 10.0
# Labelled flights no v2/v3 model has seen: the final check, scored once.
UAV_SEAD_LOCKED_BATCHES = ("031", "032", "033", "034")
# SHA-256 prefix -> why the owner should look at the flight first.
OWN_FLEET_NEEDS_REVIEW = {"88d1b6c642": "autopilot reported thrust loss (ERR 25/1) at the end of the flight"}
# UAV-SEAD source classes -> project taxonomy fault families.
UAV_SEAD_FAMILIES = {
    "External Position": "navigation_state_estimation",
    "Global Position": "navigation_state_estimation",
    "Altitude": "navigation_state_estimation",
    "Mechanical": "vibration_mechanical",
}
# ALFA failure_status topics -> (fault family, specific fault).
ALFA_FAULTS = {
    "engines": ("propulsion_actuator", "engine_failure"),
    "aileron": ("propulsion_actuator", "control_surface_failure"),
    "elevator": ("propulsion_actuator", "control_surface_failure"),
    "rudder": ("propulsion_actuator", "control_surface_failure"),
}


def hashed_split(key: str, test: float = 0.15, validation: float = 0.15) -> str:
    """Deterministic split from a group key, stable across reruns."""
    bucket = int(hashlib.sha256(key.encode()).hexdigest()[:8], 16) / 0xFFFFFFFF
    return "test" if bucket < test else "validation" if bucket < test + validation else "train"


def convert_ulog(job: tuple[str, str]) -> str:
    from ulog_adapter import parse_ulog
    source, target = job
    target_path = Path(target)
    if target_path.exists():
        return target
    samples = parse_ulog(Path(source), max_rate_hz=ULOG_RATE_HZ)
    partial = target_path.with_suffix(".part")
    with partial.open("w", encoding="utf-8") as handle:
        for sample in samples:
            handle.write(json.dumps(sample, separators=(",", ":"), allow_nan=False) + "\n")
    partial.rename(target_path)
    return target


def px4_review() -> list[dict[str, Any]]:
    manifest = json.loads((ROOT / "ml" / "manifests" / "px4_review_normal_v1.json").read_text())
    flights = []
    for item in manifest["records"]:
        path = RAW / "px4-review" / item["family"] / f"{item['log_id']}.ulg"
        if not path.exists() or not item.get("sha256"):
            continue
        flights.append({
            "flight_id": f"px4-{item['log_id'][:13]}", "source": "px4-review", "family": item["family"],
            "raw_path": str(path), "group": item["vehicle_group"], "split": hashed_split(item["vehicle_group"]),
            "label": "normal", "label_provenance": "owner_rating_weak",
        })
    return flights


def uav_sead() -> list[dict[str, Any]]:
    # Acquisition batches store payloads under pseudonymous names; the reviewed
    # labels pin each flight by SHA-256, so locate files by content hash.
    by_hash = {hashlib.sha256(path.read_bytes()).hexdigest(): path
               for path in (RAW / "uav-sead").rglob("*.ulg")}
    manifests = ROOT / "ml" / "manifests"
    def read(name: str) -> list[dict[str, Any]]:
        return json.loads((manifests / f"{name}.json").read_text())["records"]
    labels = {r["flight_id"]: r for r in read("uav-sead-reviewed-v1-labels")}
    splits = read("uav-sead-reviewed-v1-splits")
    known_groups = {r["group_id"]: r["split"] for r in splits}
    for batch in UAV_SEAD_LOCKED_BATCHES:
        labels |= {r["flight_id"]: r for r in read(f"uav-sead-774a336a-batch-{batch}-labels")}
        # A flight from a collection session we already use follows that session; the rest stay unseen.
        splits += [{**r, "split": known_groups.get(r["group_id"], "locked")}
                   for r in read(f"uav-sead-774a336a-batch-{batch}-groups")]
    flights = []
    for record in splits:
        label = labels.get(record["flight_id"])
        path = by_hash.get(record["sha256"])
        if record["split"] == "excluded" or not label or not label.get("training_eligible") or path is None:
            continue
        ranges = [{"start_ms": r["start"], "end_ms": r["end"], "fault_family": UAV_SEAD_FAMILIES[r["source_class"]],
                   "fault": r["source_class"].lower().replace(" ", "_")} for r in label.get("ranges_ms") or []]
        flights.append({
            "flight_id": f"sead-{record['flight_id']}", "source": "uav-sead", "family": "multicopter",
            "raw_path": str(path), "group": record["group_id"], "split": record["split"],
            "label": "normal" if label["window_label"] == "normal" else "anomalous",
            "label_provenance": "expert_review", "fault_ranges": ranges,
        })
    return flights


def own_fleet() -> list[dict[str, Any]]:
    """The owner's private logs: never trained on, only used to count false warnings on real aircraft."""
    flights = []
    for path in sorted([*OWN_FLEET.glob("*.bin"), *OWN_FLEET.glob("*.BIN")]):
        data = path.read_bytes()
        digest = hashlib.sha256(data).hexdigest()
        # shortcut: every ArduPlane aircraft in this fleet is a VTOL; read Q_ENABLE when a plain fixed-wing joins.
        family = "multicopter" if b"ArduCopter V" in data else "vtol_hybrid"
        flights.append({
            "flight_id": f"own-{digest[:10]}", "source": "own-fleet", "family": family, "raw_path": str(path),
            "group": f"own-fleet-{family}", "split": "locked",
            # A flight that may hold a real fault must not count as normal: its windows become "unknown".
            "label": "anomalous" if digest[:10] in OWN_FLEET_NEEDS_REVIEW else "normal",
            "label_provenance": "owner_assumed_normal",
        })
    return flights


def _tlog_records(path: Path) -> tuple[float, float, list[float]] | None:
    data = path.read_bytes()
    stamps, offset = [], 0
    while offset + 10 <= len(data):
        stx = data[offset + 8]
        if stx not in (0xFE, 0xFD):
            break
        stamps.append(struct.unpack(">Q", data[offset:offset + 8])[0] / 1e3)
        offset += 8 + (8 if stx == 0xFE else 12) + data[offset + 9]
    return (stamps[0], stamps[-1], stamps) if stamps else None


def alfa() -> list[dict[str, Any]]:
    """Map each labelled processed sequence onto the telemetry log that recorded it."""
    base = RAW / "alfa"
    tlogs = {p: r for p in sorted(base.glob("telemetry/*/*/flight.tlog")) if (r := _tlog_records(p))}
    segments: dict[Path, list[dict[str, Any]]] = {}
    overlapping: list[set[Path]] = []
    for directory in sorted(base.glob("processed/*/")):
        name = directory.name
        if "no_ground_truth" in name:
            continue
        times = [int(row["%time"]) for row in csv.DictReader(open(next(directory.glob("*-mavros-state.csv"))))]
        start_ms, end_ms = times[0] / 1e6, times[-1] / 1e6
        onset_ms, topic = None, None
        for status in directory.glob("*failure_status-*.csv"):
            rows = list(csv.DictReader(open(status)))
            if rows:
                onset_ms, topic = int(rows[0]["%time"]) / 1e6, status.stem.split("failure_status-")[1]
        candidates = [p for p, (first, last, _) in tlogs.items() if first <= start_ms and end_ms <= last + 1000]
        if not candidates:
            print(f"alfa: no telemetry log covers {name}; skipped", file=sys.stderr)
            continue
        # Several ground stations sometimes recorded the same flight: keep the
        # densest copy, and group all copies so they share one split.
        best = max(candidates, key=lambda p: sum(start_ms <= t <= end_ms for t in tlogs[p][2]))
        overlapping.append(set(candidates))
        family, fault = ALFA_FAULTS[topic] if topic else (None, None)
        segments.setdefault(best, []).append({
            "sequence": name, "start_ms": start_ms, "end_ms": end_ms, "onset_ms": onset_ms,
            "fault_family": family, "fault": fault,
        })
    groups = _merge(overlapping)
    flights = []
    for path, items in segments.items():
        group = "alfa-" + hashlib.sha256("|".join(sorted(str(p) for p in groups[path])).encode()).hexdigest()[:12]
        flights.append({
            "flight_id": "alfa-" + "-".join(path.parts[-3:-1]), "source": "alfa", "family": "fixed_wing",
            "raw_path": str(path), "group": group, "split": None,
            "label": "anomalous" if any(s["onset_ms"] for s in items) else "normal",
            "label_provenance": "dataset_ground_truth", "segments": items,
        })
    _assign_alfa_splits(flights)
    return flights


def _merge(sets: list[set[Path]]) -> dict[Path, set[Path]]:
    """Union-find over recordings that captured the same sequence."""
    merged: list[set[Path]] = []
    for item in sets:
        overlapping = [group for group in merged if group & item]
        union = set(item).union(*overlapping)
        merged = [group for group in merged if not group & item] + [union]
    return {path: group for group in merged for path in group}


def _assign_alfa_splits(flights: list[dict[str, Any]]) -> None:
    """Greedy stratified split by group: each fault type gets ~60/20/20 events."""
    by_group: dict[str, list[dict[str, Any]]] = {}
    for flight in flights:
        by_group.setdefault(flight["group"], []).append(flight)
    def counts(group: list[dict[str, Any]]) -> dict[str, int]:
        result: dict[str, int] = {}
        for flight in group:
            for segment in flight["segments"]:
                key = segment["fault"] or "normal"
                result[key] = result.get(key, 0) + 1
        return result
    targets = {"train": 0.6, "validation": 0.2, "test": 0.2}
    totals: dict[str, dict[str, int]] = {split: {} for split in targets}
    overall: dict[str, int] = {}
    for group in by_group.values():
        for key, value in counts(group).items():
            overall[key] = overall.get(key, 0) + value
    # Largest groups first so the small ones can fill the gaps.
    for _, group in sorted(by_group.items(), key=lambda item: (-sum(counts(item[1]).values()), item[0])):
        group_counts = counts(group)
        def deficit(split: str) -> float:
            return sum(targets[split] * overall[k] - totals[split].get(k, 0) for k in group_counts if group_counts[k])
        split = max(targets, key=lambda s: (deficit(s), targets[s]))
        for key, value in group_counts.items():
            totals[split][key] = totals[split].get(key, 0) + value
        for flight in group:
            flight["split"] = split
    print("alfa split events:", json.dumps(totals), file=sys.stderr)


def pinpoint() -> list[dict[str, Any]]:
    flights = []
    for path in sorted((RAW / "pinpoint").glob("flight*/*.BIN")):
        name = path.parent.name
        flights.append({
            "flight_id": f"pinpoint-{name}", "source": "pinpoint", "family": "vtol_hybrid",
            "raw_path": str(path), "group": f"pinpoint-{name}",
            # Two flights of one aircraft: never train on it, so it stays a cross-autopilot test.
            "split": "validation" if name == "flight01" else "test",
            "label": "normal", "label_provenance": "unlabelled_assumed_normal",
        })
    return flights


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--workers", type=int, default=8)
    args = parser.parse_args()
    (OUT / "jsonl").mkdir(parents=True, exist_ok=True)
    flights = px4_review() + uav_sead() + alfa() + pinpoint() + own_fleet()
    jobs = []
    for flight in flights:
        if flight["raw_path"].endswith(".ulg"):
            flight["extract_path"] = str(OUT / "jsonl" / f"{flight['flight_id']}.jsonl")
            jobs.append((flight["raw_path"], flight["extract_path"]))
        else:
            flight["extract_path"] = flight["raw_path"]
    failed = set()
    with ProcessPoolExecutor(args.workers) as pool:
        futures = {pool.submit(convert_ulog, job): job for job in jobs}
        for done, future in enumerate(futures, 1):
            try:
                future.result()
            except Exception as error:  # a corrupt log is dropped, not fatal
                failed.add(futures[future][1])
                print(f"ulog conversion failed: {futures[future][0]}: {error}", file=sys.stderr)
            if done % 50 == 0:
                print(f"converted {done}/{len(jobs)} ULogs", file=sys.stderr)
    flights = [f for f in flights if f["extract_path"] not in failed]
    (OUT / "flights.json").write_text(json.dumps(flights, indent=1) + "\n")
    (OUT / "flights.tsv").write_text("".join(f"{f['flight_id']}\t{f['extract_path']}\n" for f in flights))
    summary: dict[str, dict[str, int]] = {}
    for flight in flights:
        key = f"{flight['source']}/{flight['family']}"
        summary.setdefault(key, {}).setdefault(flight["split"], 0)
        summary[key][flight["split"]] += 1
    print(json.dumps(summary, indent=1))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
