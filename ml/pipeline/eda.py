#!/usr/bin/env python3
"""Phase 3 exploratory data analysis of data/interim/v3/dataset.npz.

Checks, per source and vehicle family:
  coverage  which features are present (share of non-missing windows)
  quality   flight durations, extreme values, constant features
  balance   windows per label / fault, per split
  leakage   no group appears in more than one split
  duplicates  flights whose feature windows are identical (same log twice)
Writes a Markdown report (default ml/experiments/2027-01-01-v3-eda.md) and
exits non-zero when a leakage or duplicate check fails.
"""

from __future__ import annotations

import argparse
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np
from scipy.stats import mannwhitneyu

from build_dataset import fingerprint

ROOT = Path(__file__).resolve().parents[2]
DATASET = ROOT / "data" / "interim" / "v3" / "dataset.npz"


def load(path: Path = DATASET) -> dict[str, np.ndarray]:
    with np.load(path, allow_pickle=False) as data:
        return {key: data[key] for key in data.files}


def coverage_table(d: dict[str, np.ndarray]) -> list[str]:
    names = list(d["feature_names"])
    keys = sorted(set(zip(d["source"], d["family"])))
    lines = ["| feature | " + " | ".join(f"{s}<br>{f}" for s, f in keys) + " |",
             "|---|" + "---:|" * len(keys)]
    present = ~np.isnan(d["X"])
    masks = {key: (d["source"] == key[0]) & (d["family"] == key[1]) for key in keys}
    for j, name in enumerate(names):
        cells = [f"{100 * present[masks[k], j].mean():.0f}%" for k in keys]
        lines.append(f"| `{name}` | " + " | ".join(cells) + " |")
    return lines


def balance_table(d: dict[str, np.ndarray]) -> list[str]:
    counts = Counter(zip(d["family"], d["label"], d["fault"], d["split"]))
    rows = sorted({(f, l, fa) for f, l, fa, _ in counts})
    lines = ["| family | label | fault | train | validation | test | locked |", "|---|---|---|---:|---:|---:|---:|"]
    for family, label, fault in rows:
        cells = [str(counts.get((family, label, fault, s), 0)) for s in ("train", "validation", "test", "locked")]
        lines.append(f"| {family} | {label} | {fault or '–'} | " + " | ".join(cells) + " |")
    return lines


def flights_table(d: dict[str, np.ndarray]) -> list[str]:
    lines = ["| source | family | flights | groups | flying hours | median windows/flight |", "|---|---|---:|---:|---:|---:|"]
    for source, family in sorted(set(zip(d["source"], d["family"]))):
        mask = (d["source"] == source) & (d["family"] == family)
        per_flight = Counter(d["flight_id"][mask])
        hours = mask.sum() * 2.5 / 3600  # windows overlap: each adds one 2.5 s stride
        lines.append(f"| {source} | {family} | {len(per_flight)} | {len(set(d['group'][mask]))} | {hours:.1f} | {int(np.median(list(per_flight.values())))} |")
    return lines


def quality_lines(d: dict[str, np.ndarray]) -> list[str]:
    names = list(d["feature_names"])
    lines = ["| feature | median | p1 | p99 | max | std = 0 |", "|---|---:|---:|---:|---:|---|"]
    X = d["X"]
    for j, name in enumerate(names):
        column = X[:, j][~np.isnan(X[:, j])]
        if column.size == 0:
            lines.append(f"| `{name}` | – | – | – | – | all missing |")
            continue
        p1, p50, p99 = np.percentile(column, [1, 50, 99])
        lines.append(f"| `{name}` | {p50:.3g} | {p1:.3g} | {p99:.3g} | {column.max():.3g} | {'yes' if column.std() == 0 else ''} |")
    return lines


def separation_table(d: dict[str, np.ndarray]) -> list[str]:
    """How well each feature alone separates a fault from normal flight *of the same source*
    (AUC folded to 50-100%), so that differences between fleets do not count as signal."""
    columns = [(s, f) for s, f in sorted(set(zip(d["source"], d["fault"]))) if f]
    rows = []
    for j, name in enumerate(d["feature_names"]):
        x, cells = d["X"][:, j], []
        for source, fault in columns:
            same = (d["source"] == source) & ~np.isnan(x)
            normal, faulty = x[same & (d["label"] == "normal")], x[same & (d["fault"] == fault)]
            if min(len(normal), len(faulty)) < 20:
                cells.append(float("nan"))
                continue
            auc = mannwhitneyu(faulty, normal).statistic / (len(normal) * len(faulty))
            cells.append(100 * max(auc, 1 - auc))
        rows.append((name, cells))
    rows.sort(key=lambda row: -np.nanmax([0, *row[1]]))
    return ["| feature | " + " | ".join(f for _, f in columns) + " |", "|---|" + "---:|" * len(columns),
            *(f"| `{name}` | " + " | ".join("–" if np.isnan(c) else f"{c:.0f}%" for c in cells) + " |" for name, cells in rows)]


def leakage(d: dict[str, np.ndarray]) -> list[str]:
    splits_by_group: dict[str, set[str]] = defaultdict(set)
    for group, split in zip(d["group"], d["split"]):
        splits_by_group[group].add(split)
    return [f"group {g} is in {sorted(s)}" for g, s in splits_by_group.items() if len(s) > 1]


def duplicates(d: dict[str, np.ndarray]) -> list[str]:
    """Flights whose first 20 flying windows are identical (same log twice)."""
    prints: dict[str, list[str]] = defaultdict(list)
    for flight in sorted(set(d["flight_id"])):
        digest = fingerprint(d["X"][d["flight_id"] == flight].tolist())
        if digest:
            prints[digest].append(flight)
    return [", ".join(flights) for flights in prints.values() if len(flights) > 1]


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=ROOT / "ml" / "experiments" / "2027-01-01-v3-eda.md")
    args = parser.parse_args()
    d = load()
    leaks, dupes = leakage(d), duplicates(d)
    report = [
        "# v3 dataset EDA", "",
        "Generated by `ml/pipeline/eda.py` from `data/interim/v3/dataset.npz`. Only windows in the `flying` phase.", "",
        "## Flights", "", *flights_table(d), "",
        "## Label balance (windows)", "",
        "`unlabelled`/`unknown`/`ambiguous` windows are never used for training or scoring.", "",
        *balance_table(d), "",
        "## Feature coverage (share of windows where the feature is present)", "",
        "A feature missing for a whole source cannot be learned from that source; the models treat it as missing, not zero.", "",
        *coverage_table(d), "",
        "## How well each feature alone separates faults from normal flight", "",
        "50% = no better than chance, 100% = perfect. Windows of one source only.", "", *separation_table(d), "",
        "## Value ranges (all windows)", "", *quality_lines(d), "",
        "## Leakage check (a group must live in exactly one split)", "",
        *(f"- ❌ {line}" for line in leaks), *([] if leaks else ["- ✅ no group spans two splits"]), "",
        "## Duplicate flights (identical first 20 windows)", "",
        *(f"- ❌ {line}" for line in dupes), *([] if dupes else ["- ✅ no duplicate flights"]), "",
    ]
    args.out.write_text("\n".join(report) + "\n")
    print(f"wrote {args.out}; leaks={len(leaks)} duplicates={len(dupes)}")
    return 1 if leaks or dupes else 0


if __name__ == "__main__":
    raise SystemExit(main())
