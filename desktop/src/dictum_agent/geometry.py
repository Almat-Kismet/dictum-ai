"""Pure placement logic. Screen rectangles must use available, logical coordinates."""

from collections.abc import Sequence
from dataclasses import dataclass

from dictum_agent.ui.styles import INITIAL_SIZE, MINIMUM_SIZE, SCREEN_MARGIN


@dataclass(frozen=True)
class Rect:
    x: int
    y: int
    width: int
    height: int

    def overlap_area(self, other: "Rect") -> int:
        width = max(0, min(self.x + self.width, other.x + other.width) - max(self.x, other.x))
        height = max(0, min(self.y + self.height, other.y + other.height) - max(self.y, other.y))
        return width * height


def fit_to_screen(rect: Rect, screen: Rect) -> Rect:
    # Keep the minimum usable size even on an exceptionally small display.
    width = max(MINIMUM_SIZE[0], min(rect.width, screen.width))
    height = max(MINIMUM_SIZE[1], min(rect.height, screen.height))
    x = max(screen.x, min(rect.x, screen.x + screen.width - width))
    y = max(screen.y, min(rect.y, screen.y + screen.height - height))
    return Rect(x, y, width, height)


def restore_placement(saved: Rect | None, screens: Sequence[Rect], primary: Rect) -> Rect:
    """Keep visible saved geometry, clamp partial overlap, recover disconnected screens."""
    if saved is not None and saved.width > 0 and saved.height > 0:
        screen = max(screens or [primary], key=saved.overlap_area)
        if saved.overlap_area(screen) > 0:
            return fit_to_screen(saved, screen)
    width, height = INITIAL_SIZE if saved is None else (saved.width, saved.height)
    if width <= 0 or height <= 0:
        width, height = INITIAL_SIZE
    return fit_to_screen(
        Rect(
            primary.x + primary.width - width - SCREEN_MARGIN,
            primary.y + primary.height - height - SCREEN_MARGIN,
            width,
            height,
        ),
        primary,
    )
