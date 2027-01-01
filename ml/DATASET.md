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
| UAV-SEAD batches 031-034 (`manifests/uav-sead-774a336a-batch-03*.json`) | multicopter | 15 flights locked for the final test; 5 share a group with reviewed v1 and follow it | expert time ranges |
| Own fleet (`data/realdronelogs/`, private, never committed) | multicopter, VTOL | locked: counts false warnings only | assumed normal by the owner |

Current data checks: `experiments/2027-01-01-v3-eda.md`. Previous models:
`experiments/2026-10-30-v2-results.md`.

## Available but not used yet

- **More UAV-SEAD flights** (index checked 2027-01-01): 251 more flights with marked
  fault times, 2.0 GB (external position 138, altitude 50, global position 33,
  mechanical 32; some have two), and 828 more normal flights, 8.6 GB. Nearly all
  fault flights are from recording days already in use, so they must follow that
  day's group; a new locked test means holding out whole days or one aircraft. See
  `acquisition/README.md` and `acquisition/UAV_SEAD_LABEL_FITNESS.md`.
- **UAV-FD** (Zenodo 7648996, CC BY 4.0): 18 real hexarotor flights, 12 with
  chipped propellers. Approved in the registry; download it again to use it.
- **BASiC** (Zenodo 8199999, CC BY 4.0): 70 simulated flights with sensor faults,
  in `data/raw/basic/`. Simulated data must never be the final test.

There is no approved real VTOL fault data. Location, identifiers, filenames and
absolute timestamps are never model inputs.

Records of retired experiments (reports, batch plans, old gates) were removed on
2027-01-01; they remain in Git history.
