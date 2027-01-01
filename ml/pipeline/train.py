#!/usr/bin/env python3
"""Phase 4: train one portable fault model per vehicle family.

Per family:
  normal model  IsolationForest on normal windows from every source of the family.
  classifier    HistGradientBoosting on the family's *labelled* source only
                (ALFA for fixed-wing, UAV-SEAD for multicopter), so the source of
                a window can never be a shortcut for its label.
  calibration   isotonic regression of P(fault), fitted on validation windows.
  thresholds    chosen on validation so false warnings stay <= 2% of normal
                flight time after two-window persistence.
The test split is not read here; ml/pipeline/evaluate.py scores it once.

Writes ml/models/v3/<family>.json (portable, for the app) and
data/interim/v3/scores-<family>.npz (scores for evaluation).
"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any

import numpy as np
from sklearn.ensemble import HistGradientBoostingClassifier, IsolationForest
from sklearn.isotonic import IsotonicRegression
from sklearn.metrics import average_precision_score

from eda import load
from portable_export import export_hist_gradient_boosting, export_isolation_forest, export_isotonic

ROOT = Path(__file__).resolve().parents[2]
MODELS = ROOT / "ml" / "models" / "v3"
SCORES = ROOT / "data" / "interim" / "v3"
SEED = 20261030
STRIDE_MS = 2_500
PERSISTENCE = 2
TARGET_FALSE_WARNING = 0.02
MIN_SOURCE_COVERAGE = 0.4
MAX_COVERAGE_GAP = 0.45
MIN_SOURCE_WINDOWS = 100
LABELLED_SOURCE = {"fixed_wing": "alfa", "multicopter": "uav-sead"}
GRID = [
    {"max_depth": depth, "learning_rate": rate, "max_iter": 150, "min_samples_leaf": leaf}
    for depth in (3, 4) for rate in (0.05, 0.1) for leaf in (20, 50)
]


def previous_window(flights: np.ndarray, end_ms: np.ndarray) -> np.ndarray:
    """Index of the window one stride earlier in the same flight, or -1."""
    order = np.lexsort((end_ms, flights))
    previous = np.full(len(flights), -1)
    same = (flights[order[1:]] == flights[order[:-1]]) & (end_ms[order[1:]] - end_ms[order[:-1]] == STRIDE_MS)
    previous[order[1:][same]] = order[:-1][same]
    return previous


def alerts(scores: np.ndarray, previous: np.ndarray, threshold: float) -> np.ndarray:
    """Two-window persistence: this window and the one a stride earlier both meet the threshold."""
    above = scores >= threshold
    return above & (previous >= 0) & above[np.maximum(previous, 0)]


def threshold_for_false_warning(scores, flights, end_ms, normal_mask, target=TARGET_FALSE_WARNING, sources=None) -> float:
    """Lowest threshold whose persistent alerts cover <= target of normal windows,
    in every source with enough normal windows (a big fleet must not hide a small one)."""
    previous = previous_window(flights, end_ms)
    groups = [normal_mask] if sources is None else [
        normal_mask & (sources == s) for s in set(sources[normal_mask]) if (normal_mask & (sources == s)).sum() >= MIN_SOURCE_WINDOWS]
    candidates = np.unique(np.quantile(scores[normal_mask], np.linspace(0.80, 1.0, 401)))
    for threshold in candidates:
        active = alerts(scores, previous, threshold)
        if all(active[group].mean() <= target for group in groups):
            return float(threshold)
    return float(candidates[-1])


def source_balanced_weights(target: np.ndarray, sources: np.ndarray) -> np.ndarray:
    """Every class gets equal total weight, split equally between its sources."""
    weights = np.zeros(len(target))
    classes = np.unique(target)
    for cls in classes:
        in_class = target == cls
        present = np.unique(sources[in_class])
        for source in present:
            rows = in_class & (sources == source)
            weights[rows] = 1.0 / (len(classes) * len(present) * rows.sum())
    return weights * len(target)


def robust_reference(X: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Median and IQR/1.349 (a robust standard deviation) per feature."""
    median = np.nanmedian(X, axis=0)
    q1, q3 = np.nanpercentile(X, [25, 75], axis=0)
    scale = (q3 - q1) / 1.349
    fallback = np.nanstd(X, axis=0)
    scale = np.where(scale > 1e-9, scale, np.where(fallback > 1e-9, fallback, 1.0))
    return np.nan_to_num(median), scale


def train_family(d: dict[str, np.ndarray], family: str) -> dict[str, Any]:
    names = [str(n) for n in d["feature_names"]]
    in_family = d["family"] == family
    normal = in_family & (d["label"] == "normal")
    train, val = d["split"] == "train", d["split"] == "validation"
    X = d["X"].astype(np.float64)

    # Normal model: only features every source of this family actually reports.
    sources = sorted(set(d["source"][normal & train]))
    coverage = np.array([[(~np.isnan(X[normal & train & (d["source"] == s), j])).mean() for j in range(len(names))] for s in sources])
    normal_features = [j for j in range(len(names)) if coverage[:, j].min() >= MIN_SOURCE_COVERAGE]
    reference_median, reference_scale = robust_reference(X[normal & train])
    fill = reference_median[normal_features]
    def normal_inputs(rows: np.ndarray) -> np.ndarray:
        block = X[rows][:, normal_features]
        return np.where(np.isnan(block), fill, block)
    forest = IsolationForest(n_estimators=60, max_samples=128, random_state=SEED).fit(normal_inputs(normal & train))
    anomaly = np.full(len(X), np.nan)
    anomaly[in_family] = -forest.score_samples(normal_inputs(in_family))
    flights, end_ms = d["flight_id"], d["end_ms"]
    anomaly_threshold = threshold_for_false_warning(anomaly[in_family & val], flights[in_family & val], end_ms[in_family & val], (normal & val)[in_family & val])
    print(f"[{family}] normal model on {int((normal & train).sum())} windows from {sources}; "
          f"{len(normal_features)}/{len(names)} features; threshold {anomaly_threshold:.3f}", file=sys.stderr)

    model: dict[str, Any] = {
        "schema_version": "2.0.0", "model_kind": "aerovane-fault-model", "advisory_only": True,
        "version": f"v2-{family}-2026-10-30", "family": family, "features": names,
        "window": {"grid_ms": 200, "window_ms": 5000, "stride_ms": STRIDE_MS}, "persistence_windows": PERSISTENCE,
        "explanation": {"median": reference_median.tolist(), "scale": reference_scale.tolist()},
        "normal_model": {**export_isolation_forest(forest), "feature_indices": normal_features,
                         "imputation": fill.tolist(), "threshold": anomaly_threshold},
    }
    scores: dict[str, np.ndarray] = {"anomaly": anomaly}

    source = LABELLED_SOURCE.get(family)
    if source:
        model["classifier"], model["calibration"], model["decision_threshold"], fault_score, classes, predicted = \
            train_classifier(d, X, in_family, source, family)
        scores["fault_score"] = fault_score
        scores["classes"] = np.asarray(classes)
        scores["predicted"] = predicted
    MODELS.mkdir(parents=True, exist_ok=True)
    np.savez_compressed(SCORES / f"scores-{family}.npz", **scores)
    return model


def balanced_features(d, X, rows, max_gap: float = MAX_COVERAGE_GAP) -> list[int]:
    """Features whose availability is similar in every source, so that a missing
    value cannot reveal which dataset (and so which label) a window came from."""
    sources = [s for s in sorted(set(d["source"][rows])) if (rows & (d["source"] == s)).sum() >= 200]
    coverage = np.array([(~np.isnan(X[rows & (d["source"] == s)])).mean(axis=0) for s in sources])
    return [j for j in range(X.shape[1]) if coverage[:, j].max() - coverage[:, j].min() <= max_gap and coverage[:, j].min() > 0]


def train_classifier(d, X, family_rows, labelled_source, family):
    """Faults come from the labelled source; normal windows from every source of
    the family, so the classifier learns the deployment fleet's normal, not one lab's."""
    usable = family_rows & np.isin(d["label"], ["normal", "fault"])
    target = np.where(d["label"] == "fault", d["fault_family"] if family == "multicopter" else d["fault"], "normal")
    train = usable & (d["split"] == "train")
    val = usable & (d["split"] == "validation")
    features = balanced_features(d, X, train)
    names = [str(d["feature_names"][j]) for j in features]
    print(f"[{family}] classifier features ({len(features)}): dropped {sorted(set(map(str, d['feature_names'])) - set(names))}", file=sys.stderr)
    # Masking unused columns keeps one feature vector layout for every model part.
    Xc = np.full_like(X, np.nan)
    Xc[:, features] = X[:, features]
    best = None
    for params in GRID:
        clf = HistGradientBoostingClassifier(**params, l2_regularization=1.0, early_stopping=False, random_state=SEED)
        clf.fit(Xc[train], target[train], sample_weight=source_balanced_weights(target[train], d["source"][train]))
        p_fault = 1.0 - clf.predict_proba(Xc[val])[:, list(clf.classes_).index("normal")]
        ap = average_precision_score(target[val] != "normal", p_fault)
        if best is None or ap > best[0]:
            best = (ap, params, clf)
    ap, params, clf = best
    normal_index = list(clf.classes_).index("normal")
    print(f"[{family}] classifier {params}: validation average precision {ap:.3f}; classes {list(clf.classes_)}", file=sys.stderr)

    raw = np.full(len(X), np.nan)
    raw[family_rows] = 1.0 - clf.predict_proba(Xc[family_rows])[:, normal_index]
    # Calibrate on every labelled validation window of the family: it maps the raw
    # score to the fault rate actually observed in the fleet the app will see.
    isotonic = IsotonicRegression(out_of_bounds="clip", y_min=0.0, y_max=1.0).fit(raw[val], target[val] != "normal")
    calibrated = np.full(len(X), np.nan)
    calibrated[family_rows] = isotonic.predict(raw[family_rows])
    # The class an alert would name: the most likely non-normal class (as the app does).
    probabilities = clf.predict_proba(Xc[family_rows])
    probabilities[:, normal_index] = -1
    predicted = np.full(len(X), "", dtype=object)
    predicted[family_rows] = clf.classes_[probabilities.argmax(axis=1)]
    threshold = threshold_for_false_warning(calibrated[val], d["flight_id"][val], d["end_ms"][val], (d["label"] == "normal")[val],
                                            sources=d["source"][val])
    print(f"[{family}] alert threshold on calibrated P(fault): {threshold:.3f}", file=sys.stderr)
    exported = export_hist_gradient_boosting(clf) | {"feature_indices": features}
    return exported, export_isotonic(isotonic), threshold, calibrated, list(clf.classes_), predicted.astype(str)


def round_floats(value: Any, digits: int = 6) -> Any:
    """Shrinks the JSON: 6 significant digits is far below sensor noise."""
    if isinstance(value, float):
        return float(f"{value:.{digits}g}")
    if isinstance(value, list):
        return [round_floats(item, digits) for item in value]
    if isinstance(value, dict):
        return {key: round_floats(item, digits) for key, item in value.items()}
    return value


def main() -> int:
    d = load()
    for family in ("multicopter", "fixed_wing", "vtol_hybrid"):
        model = train_family(d, family)
        # Rounding must not move thresholds relative to scores: keep thresholds exact.
        exact = {"normal_threshold": model["normal_model"]["threshold"], "decision_threshold": model.get("decision_threshold")}
        model = round_floats(model)
        model["normal_model"]["threshold"] = exact["normal_threshold"]
        if exact["decision_threshold"] is not None:
            model["decision_threshold"] = exact["decision_threshold"]
        path = MODELS / f"{family}.json"
        path.write_text(json.dumps(model, separators=(",", ":"), allow_nan=False) + "\n")
        print(f"wrote {path.relative_to(ROOT)} ({path.stat().st_size // 1024} KB)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
