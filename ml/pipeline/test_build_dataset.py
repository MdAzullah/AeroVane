import math
import unittest

from build_dataset import alfa_label, range_label

SEGMENT = {"start_ms": 0, "end_ms": 60_000, "onset_ms": 30_000, "fault_family": "propulsion_actuator", "fault": "engine_failure"}


class AlfaLabelTests(unittest.TestCase):
    def test_windows_before_onset_are_normal(self):
        self.assertEqual(alfa_label([SEGMENT], 30_000)[0], "normal")

    def test_window_straddling_onset_is_ambiguous(self):
        self.assertEqual(alfa_label([SEGMENT], 32_000)[0], "ambiguous")

    def test_window_mostly_after_onset_is_the_fault(self):
        label, family, fault, after = alfa_label([SEGMENT], 32_500)
        self.assertEqual((label, family, fault), ("fault", "propulsion_actuator", "engine_failure"))
        self.assertAlmostEqual(after, 2.5)

    def test_outside_every_sequence_is_unlabelled(self):
        self.assertEqual(alfa_label([SEGMENT], 61_000)[0], "unlabelled")

    def test_no_failure_sequence_is_normal_throughout(self):
        label, _, _, after = alfa_label([SEGMENT | {"onset_ms": None}], 59_000)
        self.assertEqual(label, "normal")
        self.assertTrue(math.isnan(after))


class RangeLabelTests(unittest.TestCase):
    RANGES = [
        {"start_ms": 10_000, "end_ms": 20_000, "fault_family": "navigation_state_estimation", "fault": "altitude"},
        {"start_ms": 18_000, "end_ms": 25_000, "fault_family": "vibration_mechanical", "fault": "mechanical"},
    ]

    def test_overlap_with_one_range_takes_its_family(self):
        self.assertEqual(range_label(self.RANGES, 14_000)[1], "navigation_state_estimation")

    def test_overlap_with_two_families_is_ambiguous(self):
        self.assertEqual(range_label(self.RANGES, 20_000)[0], "ambiguous")

    def test_far_from_ranges_is_unknown_not_normal(self):
        self.assertEqual(range_label(self.RANGES, 40_000)[0], "unknown")


if __name__ == "__main__":
    unittest.main()
