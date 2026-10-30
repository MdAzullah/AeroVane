import unittest

from release import decide


def entry(events: int, detected: int) -> dict:
    """One family whose model passes every model-level gate."""
    fault = {"events": events, "detected": detected, "median_ttw_s": 1.0}
    return {
        "classifier": {"false_warning": 0.01, "ece": 0.01, "faults": {"engine_failure": fault}},
        "rules": {"faults": {"engine_failure": {"detected": 0}}, "false_alerts_per_hour": 1.0},
        "rules_plus_ml": {"faults": {"engine_failure": {"detected": detected}}, "false_alerts_per_hour": 1.0},
    }


class DecideTest(unittest.TestCase):
    def test_approves_a_class_with_enough_events_and_recall(self):
        decision = decide(entry(events=10, detected=9))
        self.assertEqual(decision["approved_faults"], ["engine_failure"])

    def test_refuses_a_class_with_too_few_test_events(self):
        decision = decide(entry(events=9, detected=9))
        self.assertFalse(decision["approved"])
        self.assertFalse(decision["per_fault"]["engine_failure"]["passed"])
        self.assertTrue(any("only 9 test events" in reason for reason in decision["reasons"]))

    def test_refuses_low_recall(self):
        self.assertFalse(decide(entry(events=20, detected=10))["approved"])


if __name__ == "__main__":
    unittest.main()
