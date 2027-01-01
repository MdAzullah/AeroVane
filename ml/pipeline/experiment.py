#!/usr/bin/env python3
"""Compare, train and finally test fault models for one aircraft family.

  python3 ml/pipeline/experiment.py compare --family multicopter   # 5-fold comparison, repeat freely
  python3 ml/pipeline/experiment.py train   --family multicopter   # fit the chosen models on all development flights
  python3 ml/pipeline/experiment.py test    --family multicopter   # the locked flights: once, at the very end

Models
  trees-old  gradient-boosted trees on the 29 v2 features (the baseline to beat)
  trees      the same trees on all features, including position and control-error ones
  cnn        1D residual network on the last 10 s of raw 5 Hz signals (GPU)
  ensemble   mean of trees and cnn

Each fold holds out whole groups: an aircraft (PX4 Flight Review), a recording
session (ALFA) or a recording day (UAV-SEAD). Three folds fit the model, one sets
calibration and alert threshold, one is scored. UAV-SEAD has only 4 flight
controllers, so its faults are scored on new days, not on new aircraft.
"""

from __future__ import annotations

import argparse
import csv
import json
import sys
import time
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import torch
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.isotonic import IsotonicRegression
from sklearn.metrics import average_precision_score
from sklearn.model_selection import StratifiedGroupKFold
from torch import nn

from eda import load
from evaluate import score_detector
from train import alerts, balanced_features, previous_window, source_balanced_weights, threshold_for_false_warning

ROOT = Path(__file__).resolve().parents[2]
WORK = ROOT / "data" / "interim" / "v3"
OUT = WORK / "experiments"
SEED = 20270101
FOLDS = 5
STEPS = 50  # 10 s at 5 Hz, ending at the window end
OLD_FEATURES = 29
DEVICE = "cuda" if torch.cuda.is_available() else "cpu"
TREE_PARAMS = {"max_depth": 4, "learning_rate": 0.05, "max_iter": 250, "min_samples_leaf": 50, "l2_regularization": 1.0}
SCALARS = ["accel", "gyro", "roll", "pitch", "rollError", "pitchError", "rateError", "climb", "groundSpeed", "airspeed",
           "ekfVelocity", "ekfPosition", "ekfHeight", "ekfCompass", "positionError", "heightError",
           "actuator_mean", "actuator_min", "actuator_max"]
CHANNELS = [*SCALARS, "sag", "stepNorth", "stepEast", "stepDown"]


# --- data -----------------------------------------------------------------

def flight_channels(path: Path) -> tuple[np.ndarray, np.ndarray]:
    """5 Hz signals of one flight. Positions become unexplained movement per step, never coordinates."""
    with path.open() as handle:
        reader = csv.reader(handle)
        header = next(reader)
        rows = [[float(v) if v else np.nan for k, v in enumerate(row) if k != 1] for row in reader]
    table = np.asarray(rows, dtype=np.float64).reshape(-1, len(header) - 1)
    column = {name: table[:, j] for j, name in enumerate(name for k, name in enumerate(header) if k != 1)}
    def step(position: str, velocity: str) -> np.ndarray:
        mean_velocity = (column[velocity][1:] + column[velocity][:-1]) / 2
        return np.concatenate([[np.nan], np.diff(column[position]) - mean_velocity * 0.2])
    voltage = column["voltage"]
    resting = np.fmax.accumulate(voltage) if len(voltage) else voltage
    extra = [voltage / np.where(resting > 0, resting, np.nan), step("north", "velocityNorth"), step("east", "velocityEast"), step("down", "velocityDown")]
    return column["t_ms"], np.stack([*(column[name] for name in SCALARS), *extra], axis=1).astype(np.float32)


def sequences(d: dict[str, np.ndarray]) -> np.ndarray:
    """[windows, STEPS, channels], NaN = missing; cached next to the dataset."""
    cache = WORK / "sequences.npy"
    dataset = WORK / "dataset.npz"
    if cache.exists() and cache.stat().st_mtime > max(dataset.stat().st_mtime, Path(__file__).stat().st_mtime):
        return np.load(cache)
    result = np.full((len(d["label"]), STEPS, len(CHANNELS)), np.nan, dtype=np.float32)
    for flight in np.unique(d["flight_id"]):
        times, values = flight_channels(WORK / "windows" / f"{flight}.grid.csv")
        for i in np.flatnonzero(d["flight_id"] == flight):
            end = np.searchsorted(times, d["end_ms"][i])  # grid points strictly before the window end
            start = np.searchsorted(times, d["end_ms"][i] - STEPS * 200 - 1)
            part = values[max(start, end - STEPS):end]
            if len(part):
                result[i, -len(part):] = part
    np.save(cache, result)
    return result


def targets(d: dict[str, np.ndarray], family: str) -> np.ndarray:
    names = d["fault_family"] if family == "multicopter" else d["fault"]
    return np.where(d["label"] == "fault", names, "normal").astype(str)


# --- models ---------------------------------------------------------------

class Trees:
    def __init__(self, width: int | None = None):
        self.width = width

    def fit(self, data, train, val, target, quick):
        d, X = data["d"], data["X"]
        allowed = range(self.width or X.shape[1])
        self.features = [j for j in balanced_features(d, X, train) if j in allowed]
        params = TREE_PARAMS | ({"max_iter": 40} if quick else {})
        self.model = HistGradientBoostingClassifier(**params, early_stopping=False, random_state=SEED)
        self.model.fit(X[train][:, self.features], target[train], sample_weight=source_balanced_weights(target[train], d["source"][train]))
        self.classes = list(self.model.classes_)
        return self

    def predict(self, data, rows):
        return self.model.predict_proba(data["X"][rows][:, self.features])


class Residual(nn.Module):
    def __init__(self, width: int, dilation: int):
        super().__init__()
        self.body = nn.Sequential(nn.Conv1d(width, width, 3, padding=dilation, dilation=dilation), nn.BatchNorm1d(width), nn.ReLU(),
                                  nn.Dropout(0.2), nn.Conv1d(width, width, 3, padding=dilation, dilation=dilation), nn.BatchNorm1d(width))

    def forward(self, x):
        return torch.relu(x + self.body(x))


def network(channels: int, classes: int, width: int = 64) -> nn.Module:
    class Net(nn.Module):
        def __init__(self):
            super().__init__()
            self.stem = nn.Sequential(nn.Conv1d(channels, width, 3, padding=1), nn.BatchNorm1d(width), nn.ReLU(),
                                      *[Residual(width, dilation) for dilation in (1, 2, 4, 8)])
            self.head = nn.Sequential(nn.Dropout(0.3), nn.Linear(2 * width, classes))

        def forward(self, x):
            x = self.stem(x)
            return self.head(torch.cat([x.mean(2), x.amax(2)], 1))
    return Net()


class Cnn:
    """Three seeds averaged; each stops at the epoch with the best validation score."""
    seeds = 3

    def prepare(self, data, rows) -> torch.Tensor:
        x = (data["S"][rows][:, :, self.channels] - self.median) / self.scale
        # Signed log keeps huge estimator ratios and position jumps finite without clipping their order.
        return torch.from_numpy(np.nan_to_num(np.sign(x) * np.log1p(np.abs(x))).astype(np.float32).transpose(0, 2, 1))

    def fit(self, data, train, val, target, quick):
        d, S = data["d"], data["S"]
        present = ~np.isnan(S).all(axis=1)
        self.channels = balanced_features(d, np.where(present, 1.0, np.nan), train)
        block = S[train][:, :, self.channels]
        self.median = np.nan_to_num(np.nanmedian(block, axis=(0, 1)))
        q1, q3 = np.nanpercentile(block, [25, 75], axis=(0, 1))
        self.scale = np.where(q3 - q1 > 1e-6, (q3 - q1) / 1.349, 1.0)
        self.classes = sorted(set(target[train]))
        code = {name: k for k, name in enumerate(self.classes)}
        x, xv = self.prepare(data, train).to(DEVICE), self.prepare(data, val).to(DEVICE)
        y = torch.tensor([code[t] for t in target[train]], device=DEVICE)
        weight = torch.tensor(source_balanced_weights(target[train], d["source"][train]), dtype=torch.float64)
        faulty, normal = target[val] != "normal", code["normal"]
        epochs, size = (2 if quick else 30), 256
        per_epoch = max(1, min(len(y), 12_000) // size)
        self.states, self.epochs = [], []
        for seed in range(1 if quick else self.seeds):
            torch.manual_seed(SEED + seed)
            net = network(len(self.channels), len(self.classes)).to(DEVICE)
            optimiser = torch.optim.AdamW(net.parameters(), lr=1e-3, weight_decay=0.05)
            schedule = torch.optim.lr_scheduler.OneCycleLR(optimiser, 2e-3, total_steps=epochs * per_epoch)
            best = (-1.0, None, 0)
            for epoch in range(epochs):
                net.train()
                picks = torch.multinomial(weight, per_epoch * size, replacement=True).to(DEVICE)
                for batch in picks.split(size):
                    xb = x[batch]
                    # Hide whole signals at random, so no single sensor (or its absence) decides.
                    xb = xb * (torch.rand(len(xb), xb.shape[1], 1, device=DEVICE) > 0.1) * (1 + 0.1 * torch.randn(len(xb), xb.shape[1], 1, device=DEVICE))
                    loss = nn.functional.cross_entropy(net(xb), y[batch], label_smoothing=0.05)
                    optimiser.zero_grad()
                    loss.backward()
                    optimiser.step()
                    schedule.step()
                score = average_precision_score(faulty, 1 - self._run(net, xv)[:, normal])
                if score > best[0]:
                    best = (score, {k: v.detach().cpu().clone() for k, v in net.state_dict().items()}, epoch + 1)
            self.states.append(best[1])
            self.epochs.append(best[2])
        return self

    @staticmethod
    def _run(net, x) -> np.ndarray:
        net.eval()
        with torch.no_grad():
            return torch.cat([net(part.to(DEVICE)).softmax(1) for part in x.split(4096)]).cpu().numpy()

    def predict(self, data, rows):
        x = self.prepare(data, rows)
        total = 0
        for state in self.states:
            net = network(len(self.channels), len(self.classes)).to(DEVICE)
            net.load_state_dict(state)
            total = total + self._run(net, x)
        return total / len(self.states)


MODELS = {"trees-old": lambda: Trees(OLD_FEATURES), "trees": Trees, "cnn": Cnn}


# --- protocol -------------------------------------------------------------

def prepare(family: str) -> dict[str, Any]:
    d = load()
    keep = d["family"] == family
    d = {key: value if key == "feature_names" else value[keep] for key, value in d.items()}
    full = load()
    data = {"d": d, "X": d["X"].astype(np.float64), "S": sequences(full)[keep], "target": targets(d, family)}
    data["usable"] = np.isin(d["label"], ["normal", "fault"])
    data["development"] = data["usable"] & (d["split"] != "locked")
    return data


def folds(data) -> np.ndarray:
    fold = np.full(len(data["target"]), -1)
    rows = np.flatnonzero(data["development"])
    splitter = StratifiedGroupKFold(FOLDS, shuffle=True, random_state=SEED)
    # The same stratification for every model, so they are compared on identical folds.
    strata = np.char.add(data["target"][rows], data["d"]["source"][rows].astype(str))
    for k, (_, held_out) in enumerate(splitter.split(rows, strata, data["d"]["group"][rows])):
        fold[rows[held_out]] = k
    return fold


def decide(data, raw: np.ndarray, val: np.ndarray):
    """Calibration and alert threshold from validation windows only."""
    d, faulty = data["d"], data["target"] != "normal"
    isotonic = IsotonicRegression(out_of_bounds="clip", y_min=0.0, y_max=1.0).fit(raw[val], faulty[val])
    # Calibrated steps create ties; a trace of the raw score keeps the order for the threshold.
    score = lambda values: isotonic.predict(values) + 1e-3 * values
    threshold = threshold_for_false_warning(score(raw[val]), d["flight_id"][val], d["end_ms"][val], ~faulty[val], sources=d["source"][val])
    return isotonic, score, threshold


def name_fault(probabilities: np.ndarray, classes: list[str]) -> np.ndarray:
    hidden = probabilities.copy()
    hidden[:, classes.index("normal")] = -1
    return np.asarray(classes)[hidden.argmax(1)]


def summarise(name, data, rows, alert, probability, predicted) -> dict[str, Any]:
    result = score_detector(data["d"], rows, alert & rows, probability, predicted)
    labelled = rows & data["usable"]
    faulty = data["target"][labelled] != "normal"
    result["average_precision"] = float(average_precision_score(faulty, probability[labelled])) if faulty.any() else float("nan")
    events = sum(f["events"] for f in result["faults"].values())
    caught = sum(f["detected"] for f in result["faults"].values())
    print(f"\n{name}: caught {caught}/{events} faults | false-warning time {100 * result['false_warning']:.1f}% "
          f"({result['false_alerts_per_hour']:.1f}/h) | AP {result['average_precision']:.3f} | ECE {result.get('ece', float('nan')):.3f}")
    for fault, stats in result["faults"].items():
        low, high = stats["recall_95ci"]
        print(f"    {fault:26s} {stats['detected']:3d}/{stats['events']:<3d} {100 * stats['recall']:3.0f}% [{100 * low:.0f}-{100 * high:.0f}%]  first warning {stats['median_ttw_s']:.1f} s")
    print("    false-warning time by source: " + ", ".join(f"{s} {100 * v:.1f}%" for s, v in result["false_warning_by_source"].items()))
    return result


def compare(family: str, names: list[str], quick: bool) -> dict[str, Any]:
    data = prepare(family)
    d, fold, target = data["d"], folds(data), data["target"]
    previous = previous_window(d["flight_id"], d["end_ms"])
    shape = len(target)
    keys = names + (["ensemble"] if {"trees", "cnn"} <= set(names) else [])
    output = {k: {"alert": np.zeros(shape, bool), "probability": np.full(shape, np.nan), "predicted": np.full(shape, "", object)} for k in keys}
    for k in range(FOLDS):
        held_out, val = fold == k, fold == (k + 1) % FOLDS
        train = data["development"] & ~held_out & ~val
        rows = held_out | val
        raw: dict[str, np.ndarray] = {}
        for name in names:
            started = time.time()
            model = MODELS[name]().fit(data, train, val, target, quick)
            raw[name] = model.predict(data, rows)
            classes = model.classes
            print(f"fold {k + 1}/{FOLDS} {name}: {time.time() - started:.0f} s", file=sys.stderr, flush=True)
        if "ensemble" in keys:
            raw["ensemble"] = (raw["trees"] + raw["cnn"]) / 2
        for name in keys:
            probabilities = np.full((shape, len(classes)), np.nan)
            probabilities[rows] = raw[name]
            fault = 1 - probabilities[:, classes.index("normal")]
            isotonic, score, threshold = decide(data, fault, val)
            scores = np.full(shape, -1.0)
            scores[held_out] = score(fault[held_out])
            output[name]["alert"] |= alerts(scores, previous, threshold)
            output[name]["probability"][held_out] = isotonic.predict(fault[held_out])
            output[name]["predicted"][held_out] = name_fault(probabilities[held_out], classes)
    print(f"\n=== {family}: {FOLDS}-fold comparison on development flights{' (QUICK CHECK, not a result)' if quick else ''} ===")
    return {name: summarise(name, data, data["development"], o["alert"], o["probability"], o["predicted"].astype(str)) for name, o in output.items()}


def train_final(family: str, quick: bool) -> None:
    data = prepare(family)
    fold, target = folds(data), data["target"]
    val = fold == 0
    bundle: dict[str, Any] = {"family": family, "models": {}, "quick": quick}
    raw = {}
    for name in ("trees", "cnn"):
        model = MODELS[name]().fit(data, data["development"] & ~val, val, target, quick)
        raw[name] = model.predict(data, val)
        bundle["models"][name] = model
        classes = model.classes
    raw["ensemble"] = (raw["trees"] + raw["cnn"]) / 2
    bundle["decisions"] = {}
    for name, probabilities in raw.items():
        fault = np.full(len(target), np.nan)
        fault[val] = 1 - probabilities[:, classes.index("normal")]
        isotonic, _, threshold = decide(data, fault, val)
        bundle["decisions"][name] = {"isotonic": isotonic, "threshold": threshold}
    path = OUT / f"{family}{'-quick' if quick else ''}.joblib"
    joblib.dump(bundle, path)
    print(f"saved {path.relative_to(ROOT)}")


def test_final(family: str, quick: bool) -> dict[str, Any]:
    bundle = joblib.load(OUT / f"{family}{'-quick' if quick else ''}.joblib")
    data = prepare(family)
    d = data["d"]
    rows = d["split"] == "locked"
    if not rows.any():
        raise SystemExit(f"no locked flights for {family}; use `compare`, which already scores unseen aircraft")
    previous = previous_window(d["flight_id"], d["end_ms"])
    raw = {name: model.predict(data, rows) for name, model in bundle["models"].items()}
    raw["ensemble"] = (raw["trees"] + raw["cnn"]) / 2
    classes = bundle["models"]["trees"].classes
    print(f"=== {family}: locked flights, never used in training ===")
    report = {}
    for name, probabilities in raw.items():
        fault = 1 - probabilities[:, classes.index("normal")]
        decision = bundle["decisions"][name]
        probability, scores = np.full(len(rows), np.nan), np.full(len(rows), -1.0)
        predicted = np.full(len(rows), "", object)
        probability[rows] = decision["isotonic"].predict(fault)
        scores[rows] = probability[rows] + 1e-3 * fault
        predicted[rows] = name_fault(probabilities, classes)
        report[name] = summarise(name, data, rows, alerts(scores, previous, decision["threshold"]), probability, predicted.astype(str))
    return report


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("action", choices=["compare", "train", "test"])
    parser.add_argument("--family", choices=["multicopter", "fixed_wing"], required=True)
    parser.add_argument("--models", nargs="+", choices=list(MODELS), default=list(MODELS))
    parser.add_argument("--quick", action="store_true", help="tiny run that only checks that everything works")
    args = parser.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)
    print(f"device: {torch.cuda.get_device_name(0) if DEVICE == 'cuda' else 'CPU'}", file=sys.stderr)
    if args.action == "train":
        train_final(args.family, args.quick)
        return 0
    report = compare(args.family, args.models, args.quick) if args.action == "compare" else test_final(args.family, args.quick)
    path = OUT / f"{args.action}-{args.family}{'-quick' if args.quick else ''}.json"
    path.write_text(json.dumps(report, indent=1) + "\n")
    print(f"\nwrote {path.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
