"""Kit colour from a player's box: the mean colour of the shirt area, pitch green left out.

Only a colour (three numbers) leaves this function; the pixels it looks at are a view into the
frame being processed and are never copied, stored or returned. No face: the area is the torso
(below the head, above the shorts).
"""

from __future__ import annotations

from typing import Optional

import numpy as np

# The shirt area as shares of the box: across 25-75 %, down 18-50 % (below the head).
TORSO_X = (0.25, 0.75)
TORSO_Y = (0.18, 0.50)
MIN_PIXELS = 12


def torso_view(pixels: np.ndarray, box: tuple[float, float, float, float]) -> Optional[np.ndarray]:
    """A view (not a copy) of the shirt area, or None when the box is too small."""
    h, w = pixels.shape[:2]
    x1, y1, x2, y2 = box
    bw, bh = x2 - x1, y2 - y1
    a = int(max(0, x1 + TORSO_X[0] * bw))
    b = int(min(w, x1 + TORSO_X[1] * bw))
    c = int(max(0, y1 + TORSO_Y[0] * bh))
    d = int(min(h, y1 + TORSO_Y[1] * bh))
    if b - a < 2 or d - c < 2:
        return None
    return pixels[c:d, a:b]


def _not_green(rgb: np.ndarray) -> np.ndarray:
    """Mask of pixels that are not pitch green (green clearly above red and blue, not dark)."""
    r = rgb[..., 0].astype(int)
    g = rgb[..., 1].astype(int)
    b = rgb[..., 2].astype(int)
    green = (g > r + 15) & (g > b + 10) & (g > 50)
    return ~green


def kit_colour(pixels: np.ndarray, box: tuple[float, float, float, float]) -> Optional[tuple[int, int, int]]:
    """The median kit colour (RGB) in a player's torso, grass pixels left out; None when too small."""
    view = torso_view(pixels, box)
    if view is None:
        return None
    flat = view.reshape(-1, 3)
    keep = flat[_not_green(flat)]
    if len(keep) < MIN_PIXELS:
        keep = flat
    if len(keep) == 0:
        return None
    m = np.median(keep, axis=0)
    return (int(m[0]), int(m[1]), int(m[2]))
