# How AeroVane's flight-fault AI works: a learning guide

This guide follows the improvement plan (`ml/IMPROVEMENT_PLAN.md`) phase by
phase. Each part says **what** we did, **why**, and **how the algorithm
works**, with pointers to the code. Read it top to bottom once; later, use it
as a map.

---

## The big picture

```
 flight log (.bin .log .tlog .ulg)          live MAVLink telemetry
            │                                         │
            ▼                                         ▼
   parser + normalizer  ──────►  TelemetrySample (one shared format)
                                         │
                                         ▼
                          WindowFeatureExtractor (5 s windows)
                                         │
                       ┌─────────────────┴─────────────────┐
                       ▼                                   ▼
            normal-behaviour model                fault-family classifier
          "is this flight unusual?"            "which kind of fault is it?"
                       └─────────────────┬─────────────────┘
                                         ▼
                        calibration → persistence → alert text
```

Two questions, two models:

1. **Is something wrong?** Answered by a model that has only ever seen
   *normal* flights. It needs no fault labels, so it can use thousands of
   ordinary flights, and it can flag faults nobody labelled.
2. **What is wrong?** Answered by a classifier trained on the few datasets
   where someone recorded exactly when and which fault happened.

---

## Phase 1: Collecting data

**Rule 1: licence before download.** A model trained on data we may not use
commercially cannot ship. That is why RflyMAD (non-commercial) is excluded,
even though it is the biggest labelled multicopter set. We read the licence on
the *official* record (figshare, Zenodo, PX4 docs), not on a mirror, and write
the evidence into `ml/manifests/dataset_registry.json`.

**Rule 2: verify every byte.** Each archive is checked against the publisher's
MD5 or SHA-256 checksum. A truncated download silently changes your results.

**Rule 3: diversity beats volume.** From ~484,000 public PX4 logs we picked
431 with `ml/acquisition/px4_review_logs.py`, *round-robin across aircraft*.
If one owner uploaded 2,000 flights of the same quadcopter, a naive "first
150" would learn that one airframe. Round-robin gives 150 different aircraft.

| Source | What it gives us | Label quality |
|---|---|---|
| ALFA (CMU) | Real fixed-wing engine and control-surface failures, exact onset time | Ground truth |
| UAV-SEAD | Real PX4 multicopter flights with expert-marked anomaly time ranges | Expert review |
| PX4 Flight Review | Normal flights: multicopter, fixed-wing, VTOL | Weak (owner rated it "good") |
| PinPoint | Two ArduPilot VTOL flights | Unlabelled, assumed normal |

---

## Phase 2: One parser path, one feature definition

### Why training must use the app's own code

If Python training computes "roll error" slightly differently from the
TypeScript app, the model is tested on numbers it never saw. This is called
**training/serving skew**, and it is one of the most common reasons ML works in
a notebook and fails in production. Our fix: the features are computed by
exactly one implementation, `apps/live-viewer/src/analysis/ml/window-features.ts`.
Training calls it through a Node CLI (`scripts/ml/extract-windows.ts`,
`npm run ml:extract`); the app calls it live. There is nothing to drift.

### Resampling: why a 5 Hz grid

Different sources record at different rates:

| Source | IMU rate | Attitude rate |
|---|---|---|
| PX4 ULog | ~200 Hz | ~50 Hz |
| ArduPilot `.bin` | 25–400 Hz | 10–25 Hz |
| Live telemetry / `.tlog` | ~10 Hz | ~3 Hz |

A statistic like *standard deviation of acceleration* is larger at 200 Hz
(it sees vibration) than at 3 Hz (it does not). A model trained on 200 Hz
logs would then think every live stream is "abnormally calm". So every source
is resampled onto the same **5 Hz grid**: every 200 ms we read the *latest*
value of each signal (a "zero-order hold"). A value older than 1 s counts as
missing. The test `gives nearly the same features at 3 Hz and 200 Hz` in
`window-features.test.ts` proves the point.

### Windows

Every 2.5 s we summarise the last 5 s (25 grid points) into 29 numbers. Two
windows overlap by half, so a fault is seen by at least two windows; that
also lets us demand *two windows in a row* before alerting (fewer false
alarms, ~2.5 s extra delay).

### Feature design: relative, not absolute

| Instead of | We use | Because |
|---|---|---|
| battery voltage (V) | voltage slope as % per second; sag ratio | a 3S and a 6S pack have different "normal" voltages |
| roll angle | \|roll − target roll\| (tracking error) | big roll is normal in a turn; *not following the command* is not |
| servo/motor PWM | spread between outputs; share of outputs saturated | a failing motor makes the controller push the others to their limit |

Missing data stays **missing** (`null`, NaN in Python), never 0. Zero is a real
measurement; inventing it teaches the model a lie.

### Bugs found on the way (and why they matter)

Building one shared pipeline exposed real app problems:

1. **`.tlog` timestamps were read little-endian.** Standard `.tlog` files are
   big-endian, so every real `.tlog` got garbage times. Fixed, with backward
   compatibility for files the old app wrote (`tlog-codec.ts`).
2. **The app could not decode `EKF_STATUS_REPORT`** (it lives in the
   `ardupilotmega` dialect, which was not bundled), so its EKF rule never ran
   on ArduPilot. The app now bundles `ardupilotmega.xml`.
3. **0 V from `SYS_STATUS` was treated as a flat battery.** ArduPilot sends 0
   when no battery monitor is fitted, so a healthy ALFA flight raised
   "BATTERY_VOLTAGE_CRITICAL" (confidence 0.98). Now treated as "unknown".

Lesson: data work is also software QA. Looking at real logs from many sources
finds bugs that unit tests with hand-made samples do not.

### Labelling windows

| Window | Label |
|---|---|
| ALFA, ends before the fault onset | normal |
| ALFA, ≥ 2.5 s (half the window) after onset | the fault (engine / control surface) |
| ALFA, straddles the onset | dropped (ambiguous) |
| UAV-SEAD, overlaps an expert range | that fault family |
| UAV-SEAD anomalous flight, far from any range | dropped (annotations may be incomplete) |
| PX4 Flight Review, PinPoint | normal (weak label) |

### Splitting without leakage

**Leakage** is when the test set secretly contains information from training,
which makes the scores look better than reality. Windows from one flight
are nearly identical, so splitting *windows* randomly would put near-copies in
train and test. We split by **group**: an aircraft (PX4: hashed hardware ID),
a collection group (UAV-SEAD), or a recording session (ALFA, where several
ground stations recorded the same flight, so overlapping recordings are merged
into one group). A group lives in exactly one of train / validation / test.

---

## Phase 3: Exploratory data analysis (EDA)

`ml/pipeline/eda.py` writes `ml/experiments/2026-10-30-v2-eda.md`. EDA is
not optional decoration: it is where you find out what your model will
*actually* learn. Ours found three things:

1. **Duplicates.** Six PX4 logs were uploaded twice under different IDs. A
   *fingerprint* (hash of the first 20 feature windows) catches them; the
   copies are dropped in `build_dataset.py`.
2. **Imbalance.** ~41,000 normal windows vs ~200 fixed-wing fault windows.
   With so few positives we measure **per event** (did we catch *this*
   failure, and how fast?) and report **95% confidence intervals** (Wilson
   interval): "4/4 caught" is honestly "somewhere between 51% and 100%".
3. **A shortcut waiting to happen.** `throttle`, `vibration` and `HDOP` exist
   only in ArduPilot logs. All fixed-wing faults are ArduPilot (ALFA). A model
   could learn "throttle present → fault": a perfect score that measures the
   *file format*, not the aircraft. This is **shortcut learning**.

The coverage table in the EDA report is the tool that exposes shortcuts: any
feature whose *availability* differs a lot between sources is suspect.

---

## Phase 4: Models

### Algorithm 1: Isolation Forest (normal-behaviour model)

Build many random trees. Each tree repeatedly picks a random feature and a
random cut between its min and max, until every training point sits alone in
a leaf.

```
            random cut on "roll error"
           /                          \
     (most windows)              (1 odd window)  ← isolated after 1 cut
        ...many more cuts...
```

An anomaly is *easy to isolate*: few cuts. Normal points live in crowds and
need many. The score is `2^(−average path length / c(n))`, where `c(n)` is the
expected path length for `n` random points; ≈ 0.5 is typical, → 1 is
anomalous. It needs no fault labels at all.

*What we learned:* at a strict 2% false-warning budget it catches few of our
labelled faults. Generic "unusualness" is not specific enough; it is kept as
the fallback signal for vehicle types with no fault labels (VTOL).

### Algorithm 2: Gradient-boosted trees (fault classifier)

Start from a constant guess (the class frequencies). Then repeat 150 times:
fit a *small* tree (depth 3–4) to the current errors (the gradient of the
log-loss) and add a fraction (learning rate 0.05–0.1) of its prediction.

```
score(x) = baseline + 0.05·tree₁(x) + 0.05·tree₂(x) + … + 0.05·tree₁₅₀(x)
P(class) = softmax(score)
```

Many weak trees, each correcting the last, make a strong, smooth model.
`HistGradientBoostingClassifier` (scikit-learn's LightGBM-style version)
also learns, at every split, which side *missing* values should go to.

**Choosing settings honestly:** we tried 8 combinations (depth, learning rate,
leaf size) and picked the best **validation** average precision. The test set
was never looked at during this.

### The domain-shift lesson

First attempt: train the multicopter classifier on UAV-SEAD only. Result on
validation: 0% false warnings on UAV-SEAD, **20% on PX4 Flight Review**. It
had learned "what UAV-SEAD aircraft look like", not "what a fault looks like".
Two fixes, both standard practice:

* **Train on the deployment distribution.** Add normal windows from the other
  fleet (PX4 Flight Review, training split only) as `normal` examples.
* **Coverage-balanced features.** Drop features whose availability differs by
  > 45 percentage points between sources, so a missing value cannot reveal the
  source.

Validation false warnings fell from 20% to 1.2%, and recall went up, because
the threshold no longer had to be pushed to the maximum to stay quiet.

### Calibration: making "80%" mean 80%

A classifier's raw probability is a ranking, not a promise. **Isotonic
regression** fits the best *non-decreasing* step function from raw score to
the fraction of windows that really were faults, on validation data:

```
raw 0.30 → observed 5% faults     raw 0.70 → observed 40%     raw 0.95 → observed 92%
```

Measured by **ECE** (expected calibration error): bin predictions, compare the
average predicted probability with the observed fault rate in each bin,
average the gaps. The gate requires ECE ≤ 0.05, measured on *test*, because
on validation (where it was fitted) it is trivially ~0.

### Thresholds and persistence

The alert threshold is the *lowest* value that keeps persistent alerts (two
consecutive windows, ~2.5 s extra delay) on ≤ 2% of normal validation time.
2% leaves headroom below the 5% gate for the unseen test fleet.

### Explanations

Each alert lists the three features furthest from normal flight, measured as a
**robust z-score**: `|value − median| / (IQR / 1.349)`. Median and IQR are not
dragged around by the outliers we are trying to detect, unlike mean and
standard deviation.

### One model file, two languages

`portable_export.py` writes the trees as plain arrays in JSON. The app's
`portable-ensemble.ts` walks the same arrays. `ml-v2-parity.test.ts` scores
the same real windows in both languages and requires agreement to 9 decimal
places. One subtle bug found here: scikit-learn uses `+∞` as a split threshold,
and JSON has no infinity, so it is exported as the largest finite double.

---

## Phase 5: Evaluation, the release gate, and integration

### Three sets, three jobs

| Split | Used for | Touched |
|---|---|---|
| train | fitting the trees | every run |
| validation | choosing settings, calibration, thresholds; all debugging | as often as needed |
| test | the release decision | **once** |

Every choice you make while looking at a set "leaks" a little of that set into
the model. That is why the test set is opened once, after all choices are
frozen. Our validation results were noticeably better than test (fixed-wing
engine failures: 4/4 on validation, 1/2 on test), which is exactly the
optimism the test set exists to expose.

### Metrics that match what a pilot experiences

* **Event recall**: of the real failures, how many produced an alert while
  the failure was happening? (Not per-window accuracy: one caught failure is
  one caught failure, however many windows it spans.)
* **Time to warning**: seconds from the failure onset to the first alert.
* **False-warning time**: share of normal flight during which an alert is
  shown. **False alerts per hour** counts how often a pilot is interrupted.
* **ECE**: does "70%" mean 70%?
* **95% confidence intervals (Wilson)**: with 2 or 3 test events, "100%" can
  honestly mean "anywhere from 34% to 100%". Always show the interval.

### Detection is not identification

Our end-to-end test (the app's real detector replaying a real test flight)
found a bug in the *evaluation*: an alert was credited to a mechanical-fault
event although the model had named it a *navigation* fault. The app only
shows the class it predicts, so the honest metric must require the **right
name**. Fixing the measurement dropped multicopter mechanical recall from 3/3
to 2/3, which fails the gate. Lesson: make your evaluation do *exactly* what
the product does; the end-to-end test is what keeps it honest.

### Results on the test set

| Family | Fault | Caught | 95% CI | Median warning | Gate |
|---|---|---|---|---|---|
| multicopter | mechanical | 2/3 | 21–94% | 2.2 s | ❌ recall < 80% |
| multicopter | navigation (altitude, external position) | 6/28 | 10–40% | 10.8 s | ❌ |
| fixed-wing | engine failure | 1/2 | 9–91% | 6.4 s | ❌ |
| fixed-wing | control-surface failure | 0/2 | 0–66% | – | ❌ (rules caught 1/2) |
| VTOL | – | no labelled faults | – | – | ❌ cannot be measured |

False warnings on test normal flight were **0.0%** for both classifiers, with
calibration error 0.020 (multicopter) and 0.007 (fixed-wing), both well inside
the gate. The models are *quiet and well calibrated but not yet sensitive
enough*. That is the safe way to fail.

### Why nothing shipped, and why that is a good outcome

The plan's rule: *a model that fails stays out; the current models stay until
beaten.* `ml/pipeline/release.py` applies the gate and copies only approved
models into the app; today that list is empty, so the app's behaviour from the
ML side is unchanged. Everything else is in place: the shared feature
extractor, the scorer, the detector, the presentation text, and the release
step. When better data produces a model that passes, shipping it is
`python3 ml/pipeline/release.py <test report>`, with no code change.

What *did* improve the app today came from the data work, not from a model:
standard `.tlog` files now load with correct times, ArduPilot `EKF_STATUS_REPORT`
is decoded (the EKF rule can now fire), missing battery monitors no longer
raise a critical alarm, and ArduPlane's navigation targets now feed the
attitude-tracking rule (which caught 2/2 control-surface failures on validation).

### How to repeat the whole pipeline

```bash
python3 ml/acquisition/px4_review_logs.py download ml/manifests/px4_review_normal_v1.json data/raw/px4-review
python3 ml/pipeline/prepare_flights.py          # flight list, labels, splits, ULog → JSONL
npm run ml:extract -- --out-dir data/interim/v2/windows --list data/interim/v2/flights.tsv
python3 ml/pipeline/build_dataset.py            # windows + labels → dataset.npz (dedupes)
python3 ml/pipeline/eda.py                      # Phase 3 report; fails on leakage/duplicates
python3 ml/pipeline/train.py                    # Phase 4 models → ml/models/v2/
python3 ml/pipeline/evaluate.py --split validation
python3 ml/pipeline/evaluate.py --split test --out ml/models/v2/test-report.json   # once
python3 ml/pipeline/release.py ml/models/v2/test-report.json
python3 ml/pipeline/export_parity_fixture.py    # then run the app tests
```

Everything is seeded (`SEED = 20261030`) and splits are hashes of group IDs,
so a rerun gives the same numbers.
