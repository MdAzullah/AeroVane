import unittest

from px4_review_logs import is_normal, select, summary


def entry(log_id, vehicle="v1", mav_type="Quadrotor", **overrides):
    base = {
        "log_id": log_id, "vehicle_uuid": vehicle, "mav_type": mav_type, "rating": "good",
        "error_labels": [], "num_logged_errors": 0, "sys_hw": "PX4_FMU_V5",
        "duration_s": 300, "log_date": "2024-01-01",
    }
    return base | overrides


class Px4ReviewSelectionTests(unittest.TestCase):
    def test_rejects_unrated_faulty_sitl_and_short_logs(self):
        self.assertTrue(is_normal(entry("a")))
        for overrides in ({"rating": ""}, {"rating": "crash_sw_hw"}, {"error_labels": [2]},
                          {"num_logged_errors": 1}, {"sys_hw": "PX4_SITL"}, {"duration_s": 30},
                          {"mav_type": "Ground Rover"}):
            self.assertFalse(is_normal(entry("a") | overrides), overrides)

    def test_round_robin_spreads_across_vehicles(self):
        pool = [entry(f"busy-{i}", "busy", log_date=f"2024-01-{i + 1:02d}") for i in range(10)]
        pool += [entry("quiet-0", "quiet")]
        chosen = select(pool, per_family=2)
        self.assertEqual(len({item["vehicle_group"] for item in chosen}), 2)

    def test_families_are_capped_independently(self):
        pool = [entry(f"mc-{i}", f"mc{i}") for i in range(5)]
        pool += [entry(f"fw-{i}", f"fw{i}", mav_type="Fixed Wing") for i in range(5)]
        pool += [entry("vt-0", "vt0", mav_type="VTOL Standard")]
        self.assertEqual(summary(select(pool, per_family=3)), {
            "fixed_wing": {"logs": 3, "vehicles": 3},
            "multicopter": {"logs": 3, "vehicles": 3},
            "vtol_hybrid": {"logs": 1, "vehicles": 1},
        })

    def test_manifest_records_hold_no_raw_vehicle_uuid(self):
        chosen = select([entry("a", "00060000000033353537323351020030003f")], per_family=1)
        self.assertNotIn("00060000000033353537323351020030003f", str(chosen))


if __name__ == "__main__":
    unittest.main()
