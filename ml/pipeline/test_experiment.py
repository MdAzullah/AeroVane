import tempfile
import unittest
from pathlib import Path

import numpy as np

from experiment import CHANNELS, FOLDS, flight_channels, folds


class ExperimentTests(unittest.TestCase):
    def test_position_jump_is_kept_but_coordinates_are_not(self):
        names = ["voltage", "accel", "gyro", "roll", "pitch", "rollError", "pitchError", "rateError", "climb", "groundSpeed", "airspeed",
                 "ekfVelocity", "ekfPosition", "ekfHeight", "ekfCompass", "positionError", "heightError", "actuator_mean", "actuator_min", "actuator_max",
                 "north", "east", "down", "velocityNorth", "velocityEast", "velocityDown"]
        rows = []
        for i in range(10):
            values = dict.fromkeys(names, 0.0) | {"voltage": 12.0, "velocityNorth": 5.0, "north": 1000 + i * 1.0 + (4 if i >= 6 else 0)}
            rows.append(",".join([str(i * 200), "flying", *(str(values[n]) for n in names)]))
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "a.grid.csv"
            path.write_text("\n".join([",".join(["t_ms", "phase", *names]), *rows]) + "\n")
            times, channels = flight_channels(path)
        step = channels[:, CHANNELS.index("stepNorth")]
        self.assertEqual(len(times), 10)
        self.assertAlmostEqual(step[6], 4, places=5)
        np.testing.assert_allclose(np.delete(step, [0, 6]), 0, atol=1e-5)
        self.assertLess(np.nanmax(channels), 100)

    def test_an_aircraft_is_never_in_two_folds_and_locked_flights_are_in_none(self):
        group = np.repeat([f"g{i}" for i in range(30)], 10)
        target = np.where(np.arange(300) % 10 < 3, "fault", "normal")
        development = np.repeat(np.arange(30) < 25, 10)
        fold = folds({"target": target, "development": development, "d": {"source": np.full(300, "s"), "group": group}})
        self.assertTrue((fold[~development] == -1).all())
        self.assertEqual(set(fold[development]), set(range(FOLDS)))
        for name in set(group):
            self.assertEqual(len(set(fold[group == name])), 1)


if __name__ == "__main__":
    unittest.main()
