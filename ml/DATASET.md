# AeroVane training data

Every source needs an approved entry in `manifests/dataset_registry.json`
before training. Payloads live under the Git-ignored `data/raw/`.

## Used by `pipeline/prepare_flights.py`

| Source | Aircraft | Use | Labels |
|---|---|---|---|
| PX4 Flight Review (`manifests/px4_review_normal_v1.json`) | multicopter, fixed-wing, VTOL | normal flight | weak (owner rating) |
| UAV-SEAD reviewed v1 (`manifests/uav-sead-reviewed-v1-*.json`) | multicopter | faults + normal | expert time ranges |
| ALFA | fixed-wing | faults + normal | ground-truth fault time |
| PinPoint | VTOL | validation / test only | none |

Results and data checks: `experiments/2026-10-30-v2-eda.md` and
`experiments/2026-10-30-v2-results.md`.

## Available but not used yet

- **UAV-SEAD batches 031–034** (`manifests/uav-sead-774a336a-batch-03*.json`):
  20 labelled flights, 12 with faults, already in `data/raw/uav-sead/`. They were
  the test set of a retired model. Before use, approve them in the registry, and
  keep the 5 flights that share a collection group with reviewed v1 in that
  group's split.
- **More UAV-SEAD flights**: 1,396 exist, 175 are downloaded. See
  `acquisition/README.md` and `acquisition/UAV_SEAD_LABEL_FITNESS.md`.
- **UAV-FD** (Zenodo 7648996, CC BY 4.0): 18 real hexarotor flights, 12 with
  chipped propellers. Approved in the registry; download it again to use it.
- **BASiC** (Zenodo 8199999, CC BY 4.0): 70 simulated flights with sensor faults,
  in `data/raw/basic/`. Simulated data must never be the final test.

There is no approved real VTOL fault data. Location, identifiers, filenames and
absolute timestamps are never model inputs.

Records of retired experiments (reports, batch plans, old gates) were removed on
2027-01-01; they remain in Git history.
