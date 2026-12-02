"""Pitch stage: a homography from pitch keypoints maps pixels to metres.

Production detects pitch keypoints per camera (per frame if the camera moves). The fake camera is
a fixed top-down view, so its keypoints are the four pitch corners. The maths is the real thing:
a direct linear transform solved with an SVD, applied in homogeneous coordinates. Pitch size comes
from the job spec (the backend reads it from ``sport(key)`` and the academy's pitch record).
"""

from __future__ import annotations

import numpy as np


def homography_from_points(src: np.ndarray, dst: np.ndarray) -> np.ndarray:
    """3x3 H with dst ~ H @ src, from at least four point pairs (DLT)."""
    if src.shape != dst.shape or src.shape[0] < 4:
        raise ValueError("need at least four matching points")
    rows = []
    for (x, y), (u, v) in zip(src, dst):
        rows.append([-x, -y, -1, 0, 0, 0, u * x, u * y, u])
        rows.append([0, 0, 0, -x, -y, -1, v * x, v * y, v])
    _, _, vt = np.linalg.svd(np.asarray(rows, dtype=float))
    h = vt[-1].reshape(3, 3)
    return h / h[2, 2]


def apply_homography(h: np.ndarray, points: np.ndarray) -> np.ndarray:
    """Map Nx2 pixel points to Nx2 metres."""
    pts = np.hstack([points, np.ones((points.shape[0], 1))])
    out = pts @ h.T
    return out[:, :2] / out[:, 2:3]


def fake_camera_homography(width_px: int, height_px: int, length_m: float, width_m: float) -> np.ndarray:
    """The fake camera's homography: the frame's corners onto the pitch's corners."""
    corners_px = np.array([[0, 0], [width_px, 0], [width_px, height_px], [0, height_px]], dtype=float)
    corners_m = np.array([[0, 0], [length_m, 0], [length_m, width_m], [0, width_m]], dtype=float)
    return homography_from_points(corners_px, corners_m)


def homography_from_calibration(
    points: list[tuple[float, float, float, float]], width_px: int, height_px: int
) -> np.ndarray:
    """H from a coach's venue calibration: (u, v, x_m, y_m) per marked landmark.

    ``u``/``v`` are shares of the frame (0..1), so one calibration fits any resolution of the
    same camera position. At least four points, no three on one line (the service checks that
    before saving; the SVD would give a meaningless H otherwise).
    """
    if len(points) < 4:
        raise ValueError("a calibration needs at least four points")
    src = np.array([[u * width_px, v * height_px] for u, v, _x, _y in points], dtype=float)
    dst = np.array([[x, y] for _u, _v, x, y in points], dtype=float)
    return homography_from_points(src, dst)
