#!/usr/bin/env python3
"""Select and download vehicle-diverse normal flights from PX4 Flight Review.

Normal = owner-rated good/great/BRAVO!, no error labels, no logged errors,
real hardware (not SITL), 60 s to 1 h long. Selection is round-robin across
vehicles so a few busy aircraft cannot dominate a family.

  python3 px4_review_logs.py select dbinfo.json manifest.json -n 150
  python3 px4_review_logs.py download manifest.json data/raw/px4-review
"""

from __future__ import annotations

import argparse
import gzip
import hashlib
import json
import time
import urllib.request
from collections import defaultdict
from pathlib import Path
from typing import Any, Iterable

FAMILIES = {
    "Quadrotor": "multicopter", "Hexarotor": "multicopter", "Octorotor": "multicopter",
    "Tricopter": "multicopter", "Coaxial helicopter": "multicopter",
    "Fixed Wing": "fixed_wing",
    "VTOL Standard": "vtol_hybrid", "Tiltrotor VTOL": "vtol_hybrid", "VTOL Tailsitter": "vtol_hybrid",
    "Two-rotor VTOL (Tailsitter)": "vtol_hybrid", "Quad-rotor VTOL (Tailsitter)": "vtol_hybrid",
}
NORMAL_RATINGS = {"good", "great", "BRAVO!"}
MIN_SECONDS, MAX_SECONDS = 60, 3600
DOWNLOAD_URL = "https://review.px4.io/download?log={log_id}"
DELAY_SECONDS = 6  # Flight Review blocks IPs that exceed ~10 requests/minute


def load_dbinfo(path: Path) -> list[dict[str, Any]]:
    raw = path.read_bytes()
    return json.loads(gzip.decompress(raw) if raw[:2] == b"\x1f\x8b" else raw)


def vehicle_group(entry: dict[str, Any]) -> str:
    # Hash the hardware UUID so the committed manifest carries no device identifier.
    uuid = entry.get("vehicle_uuid") or f"unknown-{entry['log_id']}"
    return "veh-" + hashlib.sha256(uuid.encode("utf-8")).hexdigest()[:16]


def is_normal(entry: dict[str, Any]) -> bool:
    return (
        entry.get("mav_type") in FAMILIES
        and entry.get("rating") in NORMAL_RATINGS
        and not entry.get("error_labels")
        and entry.get("num_logged_errors", 0) == 0
        and "SITL" not in str(entry.get("sys_hw", "")).upper()
        and MIN_SECONDS <= entry.get("duration_s", 0) <= MAX_SECONDS
    )


def select(entries: Iterable[dict[str, Any]], per_family: int) -> list[dict[str, Any]]:
    by_family: dict[str, dict[str, list[dict[str, Any]]]] = defaultdict(lambda: defaultdict(list))
    for entry in entries:
        if is_normal(entry):
            by_family[FAMILIES[entry["mav_type"]]][vehicle_group(entry)].append(entry)
    chosen = []
    for family in sorted(by_family):
        # Newest first within a vehicle; vehicles visited in a stable hashed order.
        queues = [sorted(logs, key=lambda e: (e["log_date"], e["log_id"]), reverse=True)
                  for _, logs in sorted(by_family[family].items())]
        picked: list[dict[str, Any]] = []
        while len(picked) < per_family and any(queues):
            for queue in queues:
                if queue and len(picked) < per_family:
                    picked.append(queue.pop(0))
        chosen.extend(record(entry) for entry in picked)
    return chosen


def record(entry: dict[str, Any]) -> dict[str, Any]:
    return {
        "log_id": entry["log_id"],
        "family": FAMILIES[entry["mav_type"]],
        "mav_type": entry["mav_type"],
        "airframe_type": entry.get("airframe_type", ""),
        "vehicle_group": vehicle_group(entry),
        "log_date": entry["log_date"],
        "duration_s": entry["duration_s"],
        "rating": entry["rating"],
        "sys_hw": entry.get("sys_hw", ""),
        "ver_sw_release": entry.get("ver_sw_release", ""),
        "flight_modes": entry.get("flight_modes", []),
        "sha256": None,
        "size_bytes": None,
    }


def summary(records: list[dict[str, Any]]) -> dict[str, Any]:
    families: dict[str, dict[str, int]] = {}
    for family in sorted({item["family"] for item in records}):
        items = [item for item in records if item["family"] == family]
        families[family] = {"logs": len(items), "vehicles": len({item["vehicle_group"] for item in items})}
    return families


def download(manifest_path: Path, out_dir: Path, delay: float = DELAY_SECONDS) -> int:
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    failures = 0
    for index, item in enumerate(manifest["records"], 1):
        target = out_dir / item["family"] / f"{item['log_id']}.ulg"
        if target.exists() and item.get("sha256"):
            continue
        target.parent.mkdir(parents=True, exist_ok=True)
        partial = target.with_suffix(".ulg.part")
        try:
            with urllib.request.urlopen(DOWNLOAD_URL.format(log_id=item["log_id"]), timeout=600) as response:
                partial.write_bytes(response.read())
            data = partial.read_bytes()
            if not data.startswith(b"ULog\x01\x12\x35"):
                raise ValueError("not a ULog file")
            partial.rename(target)
            item["sha256"] = hashlib.sha256(data).hexdigest()
            item["size_bytes"] = len(data)
            print(f"[{index}/{len(manifest['records'])}] {item['family']} {item['log_id']} {len(data)} B", flush=True)
        except Exception as error:  # keep going; a rerun retries the missing logs
            failures += 1
            partial.unlink(missing_ok=True)
            print(f"[{index}/{len(manifest['records'])}] FAILED {item['log_id']}: {error}", flush=True)
        manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
        time.sleep(delay)
    return failures


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    commands = parser.add_subparsers(dest="command", required=True)
    pick = commands.add_parser("select")
    pick.add_argument("dbinfo", type=Path, help="https://review.px4.io/dbinfo (gzip or plain JSON)")
    pick.add_argument("output", type=Path)
    pick.add_argument("-n", "--per-family", type=int, default=150)
    fetch = commands.add_parser("download")
    fetch.add_argument("manifest", type=Path)
    fetch.add_argument("out_dir", type=Path)
    fetch.add_argument("--delay", type=float, default=DELAY_SECONDS)
    args = parser.parse_args()

    if args.command == "select":
        raw = args.dbinfo.read_bytes()
        records = select(load_dbinfo(args.dbinfo), args.per_family)
        manifest = {
            "schema_version": "1.0.0",
            "source_id": "px4-public-flight-review",
            "dbinfo_sha256": hashlib.sha256(raw).hexdigest(),
            "selection": {"ratings": sorted(NORMAL_RATINGS), "min_seconds": MIN_SECONDS, "max_seconds": MAX_SECONDS,
                          "per_family": args.per_family, "excludes": ["error_labels", "num_logged_errors>0", "SITL"]},
            "summary": summary(records),
            "records": records,
        }
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
        print(json.dumps(manifest["summary"]))
        return 0
    return 1 if download(args.manifest, args.out_dir, args.delay) else 0


if __name__ == "__main__":
    raise SystemExit(main())
