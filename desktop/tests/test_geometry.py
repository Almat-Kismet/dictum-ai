"""Placement regression cases; no QApplication or widget construction required."""

import unittest

from dictum_agent.geometry import Rect, restore_placement


class PlacementTests(unittest.TestCase):
    def setUp(self) -> None:
        self.primary = Rect(0, 25, 1440, 850)

    def place(self, saved: Rect | None, *extra: Rect) -> Rect:
        return restore_placement(saved, [self.primary, *extra], self.primary)

    def test_first_launch_respects_work_area_and_margin(self) -> None:
        self.assertEqual(self.place(None), Rect(1056, 411, 360, 440))

    def test_connected_negative_coordinate_monitor_is_preserved(self) -> None:
        secondary = Rect(-1920, -100, 1920, 1080)
        saved = Rect(-500, 80, 360, 440)
        self.assertEqual(self.place(saved, secondary), saved)

    def test_disconnected_monitor_returns_to_primary_and_keeps_size(self) -> None:
        self.assertEqual(self.place(Rect(3000, 80, 400, 500)), Rect(1016, 351, 400, 500))

    def test_partial_overlap_is_fully_clamped_into_work_area(self) -> None:
        self.assertEqual(self.place(Rect(1300, -200, 400, 500)), Rect(1040, 25, 400, 500))

    def test_gap_between_monitors_is_not_treated_as_visible(self) -> None:
        secondary = Rect(2200, 25, 1920, 1080)
        self.assertEqual(self.place(Rect(1600, 100, 360, 440), secondary), self.place(None))

    def test_oversized_window_shrinks_to_available_area(self) -> None:
        self.assertEqual(self.place(Rect(0, 25, 3000, 2000)), self.primary)

    def test_below_minimum_geometry_is_repaired(self) -> None:
        self.assertEqual(self.place(Rect(100, 100, 50, 50)), Rect(100, 100, 320, 380))

    def test_invalid_size_uses_default(self) -> None:
        self.assertEqual(self.place(Rect(50, 50, -1, 0)), self.place(None))


if __name__ == "__main__":
    unittest.main()
