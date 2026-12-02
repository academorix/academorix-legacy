"""The tiled full-resolution ball pass (ACA-855): where the detector's one pass over the whole frame
finds no ball, look again at full resolution, one tile at a time.

Why: the detector shrinks a wide-angle frame to its model resolution (512 to 640 px), so a ball a
few pixels wide at the far touchline is smaller than the network can see. Cut into tiles about the
model's own size, the same ball keeps its pixels. This module is the pure half: the tile grid, which
tiles to look at, and putting a tile's boxes back into frame coordinates. The model call itself is
``RfDetrDetector.detect_ball_tiles`` (``rfdetr.py``); the tracker that decides what to keep and
fills the short gaps is ``stages/ball_track.py``.

Cost rule (the GPU-seconds budget, ``evaluation/compare.py``): the pass runs only on a frame whose
full-frame pass found no ball; with a recent ball position only the tiles around it are read; with
none, the whole grid is read on every ``COLD_EVERY``-th frame only; and the run stops asking once the
tile time has used ``BUDGET_SHARE`` of the full-frame detect time.

No frame or crop is stored or returned: a tile is a view into the frame being processed.
"""

from __future__ import annotations

from typing import Callable, Optional, Sequence

from .base import Detection

# A tile is about the detector's own input size, so a ball keeps its pixels (no down-scaling).
TILE_PX = 640
# Neighbouring tiles share this fraction of their width, so a ball on a seam is whole in one of them.
TILE_OVERLAP = 0.2
# With no recent ball position the whole grid is read on every Nth frame only (cost).
COLD_EVERY = 3
# The tile passes may use at most this share of the full-frame detect time (cost).
BUDGET_SHARE = 0.6
# Two tile detections whose centres are closer than this (pixels) are the same ball (an overlap seam).
SAME_BALL_PX = 8.0

Tile = tuple[int, int, int, int]
TilePredict = Callable[[Tile], Sequence[Detection]]


def _starts(length: int, tile: int, overlap: float) -> list[int]:
    """Left edges of the tiles along one axis: cover ``length`` with ``tile``-wide tiles, the last one
    pushed back to end exactly at ``length``."""
    if length <= tile:
        return [0]
    step = max(1, int(round(tile * (1.0 - overlap))))
    out = list(range(0, length - tile, step))
    out.append(length - tile)
    return out


def tile_grid(width: int, height: int, tile: int = TILE_PX, overlap: float = TILE_OVERLAP) -> list[Tile]:
    """The tiles (x1, y1, x2, y2) covering a ``width`` x ``height`` frame, row by row.

    A frame no bigger than a tile is one tile. Tiles never leave the frame.
    """
    if width <= 0 or height <= 0:
        return []
    xs = _starts(width, tile, overlap)
    ys = _starts(height, tile, overlap)
    return [(x, y, min(width, x + tile), min(height, y + tile)) for y in ys for x in xs]


def tiles_near(tiles: Sequence[Tile], centre: tuple[float, float], radius: float) -> list[Tile]:
    """The tiles that touch the square of half-side ``radius`` around ``centre``."""
    cx, cy = centre
    out = []
    for x1, y1, x2, y2 in tiles:
        if x2 >= cx - radius and x1 <= cx + radius and y2 >= cy - radius and y1 <= cy + radius:
            out.append((x1, y1, x2, y2))
    return out


def offset_detection(d: Detection, tile: Tile) -> Detection:
    """A detection found inside ``tile`` (tile pixels) as a detection in frame pixels."""
    ox, oy = tile[0], tile[1]
    x1, y1, x2, y2 = d.box
    return Detection(cls=d.cls, score=d.score, box=(x1 + ox, y1 + oy, x2 + ox, y2 + oy), kit_rgb=d.kit_rgb)


def _centre(d: Detection) -> tuple[float, float]:
    x1, y1, x2, y2 = d.box
    return ((x1 + x2) / 2.0, (y1 + y2) / 2.0)


def merge_same_ball(cands: Sequence[Detection], same_px: float = SAME_BALL_PX) -> list[Detection]:
    """Candidates from overlapping tiles with the duplicates of one ball removed (best score kept),
    best first."""
    kept: list[Detection] = []
    for d in sorted(cands, key=lambda c: -c.score):
        cx, cy = _centre(d)
        if all(abs(cx - _centre(k)[0]) > same_px or abs(cy - _centre(k)[1]) > same_px for k in kept):
            kept.append(d)
    return kept


def tiled_ball_candidates(tiles: Sequence[Tile], predict: TilePredict) -> list[Detection]:
    """Ball detections from reading every tile in ``tiles``, in frame pixels, duplicates merged.

    ``predict(tile)`` answers the tile's detections in tile pixels; only balls are kept.
    """
    found: list[Detection] = []
    for tile in tiles:
        found.extend(offset_detection(d, tile) for d in predict(tile) if d.cls == "ball")
    return merge_same_ball(found)


def wants_tiled_pass(
    full_frame_balls: int,
    frame_index: int,
    has_recent_ball: bool,
    tile_s: float,
    detect_s: float,
) -> bool:
    """Whether to read tiles on this frame: only when the full-frame pass found no ball, inside the
    time budget, and (with no recent ball position) only on every ``COLD_EVERY``-th frame."""
    if full_frame_balls > 0:
        return False
    if detect_s > 0 and tile_s > BUDGET_SHARE * detect_s:
        return False
    if not has_recent_ball and frame_index % COLD_EVERY != 0:
        return False
    return True


def crop_view(pixels, tile: Tile) -> Optional[object]:
    """A view (not a copy) of ``pixels`` (an H x W x 3 array) inside ``tile``, or None when empty."""
    x1, y1, x2, y2 = tile
    view = pixels[y1:y2, x1:x2]
    return view if view.shape[0] > 0 and view.shape[1] > 0 else None
