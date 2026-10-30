#!/usr/bin/env python3
"""Write the Python/TypeScript parity fixture for the v2 fault models.

Scores real validation windows with the Python reference scorers, using the
same JSON files the app bundles, and stores inputs and expected outputs in
apps/live-viewer/src/analysis/__tests__/fixtures/ml-v2-parity.json.
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np

from eda import load
from portable_export import apply_isotonic, boosted_probabilities, isolation_score

ROOT = Path(__file__).resolve().parents[2]
MODELS = ROOT / "ml" / "models" / "v2"
FIXTURE = ROOT / "apps" / "live-viewer" / "src" / "analysis" / "__tests__" / "fixtures" / "ml-v2-parity.json"
PER_FAMILY = 12


def normal_inputs(model: dict, x: np.ndarray) -> np.ndarray:
    filled = np.full(len(x), np.nan)
    for position, index in enumerate(model["normal_model"]["feature_indices"]):
        filled[index] = model["normal_model"]["imputation"][position] if np.isnan(x[index]) else x[index]
    return filled


def classifier_inputs(model: dict, x: np.ndarray) -> np.ndarray:
    masked = np.full(len(x), np.nan)
    indices = model["classifier"]["feature_indices"]
    masked[indices] = x[indices]
    return masked


def main() -> int:
    d = load()
    rng = np.random.default_rng(7)
    cases = []
    for path in (MODELS / f"{family}.json" for family in ("fixed_wing", "multicopter", "vtol_hybrid")):
        model = json.loads(path.read_text())
        rows = np.flatnonzero((d["family"] == model["family"]) & (d["split"] == "validation"))
        # Mix of fault and normal windows, including ones with missing features.
        faults = rows[d["label"][rows] == "fault"]
        picks = np.concatenate([rng.choice(faults, min(len(faults), PER_FAMILY // 2), replace=False) if len(faults) else [],
                                rng.choice(rows, PER_FAMILY - min(len(faults), PER_FAMILY // 2), replace=False)]).astype(int)
        for i in picks:
            x = d["X"][i].astype(np.float64)
            case = {"model": path.name, "features": [None if np.isnan(v) else float(v) for v in x],
                    "anomaly": isolation_score(model["normal_model"], normal_inputs(model, x))}
            if "classifier" in model:
                probabilities = boosted_probabilities(model["classifier"], classifier_inputs(model, x))
                normal = model["classifier"]["classes"].index("normal")
                case["probabilities"] = probabilities.tolist()
                case["fault_probability"] = apply_isotonic(model["calibration"], 1.0 - probabilities[normal])
            cases.append(case)
    FIXTURE.parent.mkdir(parents=True, exist_ok=True)
    FIXTURE.write_text(json.dumps({"generated_by": "ml/pipeline/export_parity_fixture.py", "cases": cases}, indent=1) + "\n")
    print(f"wrote {len(cases)} cases to {FIXTURE.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
