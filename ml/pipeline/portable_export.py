"""Export fitted scikit-learn models as portable JSON trees for the TypeScript scorer.

Each exported tree is a set of parallel arrays. Node i is a leaf when
feature[i] == -1; otherwise a sample goes left when x[feature] <= threshold
(or, when x is missing, when missing_left[i] is true).
The TypeScript side is apps/live-viewer/src/analysis/ml/portable-ensemble.ts.
"""

from __future__ import annotations

import math
from typing import Any

import numpy as np

EULER_GAMMA = 0.5772156649015329
MAX_DOUBLE = 1.7976931348623157e308


def average_path_length(n: float) -> float:
    """c(n): expected path length of an unsuccessful BST search over n points."""
    if n <= 1:
        return 0.0
    if n == 2:
        return 1.0
    return 2.0 * (math.log(n - 1.0) + EULER_GAMMA) - 2.0 * (n - 1.0) / n


def export_isolation_forest(model: Any) -> dict[str, Any]:
    """sklearn IsolationForest -> trees whose leaves store depth + c(leaf size)."""
    trees = []
    for estimator, features in zip(model.estimators_, model.estimators_features_):
        tree = estimator.tree_
        depth = np.zeros(tree.node_count)
        for node in range(tree.node_count):
            for child in (tree.children_left[node], tree.children_right[node]):
                if child != -1:
                    depth[child] = depth[node] + 1
        leaf = tree.children_left == -1
        trees.append({
            "feature": [int(features[f]) if not is_leaf else -1 for f, is_leaf in zip(tree.feature, leaf)],
            "threshold": [float(t) if not is_leaf else 0.0 for t, is_leaf in zip(tree.threshold, leaf)],
            "left": [int(v) for v in tree.children_left],
            "right": [int(v) for v in tree.children_right],
            # Path length credited at each leaf, exactly as sklearn's score_samples.
            "value": [float(depth[i] + average_path_length(tree.n_node_samples[i])) if leaf[i] else 0.0
                      for i in range(tree.node_count)],
        })
    return {"kind": "isolation-forest", "normaliser": average_path_length(model.max_samples_), "trees": trees}


def isolation_score(exported: dict[str, Any], x: np.ndarray) -> float:
    """Reference scorer, 0..1 (higher = more anomalous); mirrors -score_samples."""
    total = sum(_walk(tree, x) for tree in exported["trees"])
    return 2.0 ** (-(total / len(exported["trees"])) / exported["normaliser"])


def export_hist_gradient_boosting(model: Any) -> dict[str, Any]:
    """sklearn HistGradientBoostingClassifier -> per-class lists of regression trees."""
    classes = [str(c) for c in model.classes_]
    per_iteration = len(model._predictors[0])
    trees: list[list[dict[str, Any]]] = [[] for _ in range(per_iteration)]
    for iteration in model._predictors:
        for k, predictor in enumerate(iteration):
            nodes = predictor.nodes
            trees[k].append({
                "feature": [int(n["feature_idx"]) if not n["is_leaf"] else -1 for n in nodes],
                # sklearn uses +inf for "every observed value goes left"; JSON has no
                # infinity, and the largest double compares the same for finite inputs.
                "threshold": [min(float(n["num_threshold"]), MAX_DOUBLE) if not n["is_leaf"] else 0.0 for n in nodes],
                "missing_left": [bool(n["missing_go_to_left"]) for n in nodes],
                "left": [int(n["left"]) if not n["is_leaf"] else -1 for n in nodes],
                "right": [int(n["right"]) if not n["is_leaf"] else -1 for n in nodes],
                "value": [float(n["value"]) if n["is_leaf"] else 0.0 for n in nodes],
            })
    baseline = np.asarray(model._baseline_prediction, dtype=float).ravel().tolist()
    return {"kind": "gradient-boosted-trees", "classes": classes, "baseline": baseline,
            "link": "sigmoid" if per_iteration == 1 else "softmax", "trees": trees}


def boosted_probabilities(exported: dict[str, Any], x: np.ndarray) -> np.ndarray:
    """Reference scorer for export_hist_gradient_boosting; returns class probabilities."""
    raw = np.array([base + sum(_walk(tree, x) for tree in trees)
                    for base, trees in zip(exported["baseline"], exported["trees"])])
    if exported["link"] == "sigmoid":
        p = 1.0 / (1.0 + math.exp(-raw[0]))
        return np.array([1.0 - p, p])
    shifted = np.exp(raw - raw.max())
    return shifted / shifted.sum()


def export_isotonic(model: Any) -> dict[str, Any]:
    """sklearn IsotonicRegression -> piecewise-linear knots (clipped at both ends)."""
    return {"kind": "isotonic", "x": [float(v) for v in model.X_thresholds_], "y": [float(v) for v in model.y_thresholds_]}


def apply_isotonic(exported: dict[str, Any], score: float) -> float:
    return float(np.interp(score, exported["x"], exported["y"]))


def _walk(tree: dict[str, Any], x: np.ndarray) -> float:
    node = 0
    while tree["feature"][node] != -1:
        value = x[tree["feature"][node]]
        if math.isnan(value):
            go_left = tree.get("missing_left", [True] * len(tree["feature"]))[node]
        else:
            go_left = value <= tree["threshold"][node]
        node = tree["left"][node] if go_left else tree["right"][node]
    return tree["value"][node]
