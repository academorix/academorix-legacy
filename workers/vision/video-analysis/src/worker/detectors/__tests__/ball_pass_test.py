"""The tiled ball pass's pure parts (ACA-855): the tile grid, which tiles to read, tile boxes back in
frame pixels, duplicate removal on seams, and when the pass runs. No model, no pixels beyond a view."""

from __future__ import annotations

import numpy as np

from worker.detectors.ball_pass import (
    BUDGET_SHARE,
    COLD_EVERY,
    TILE_PX,
    crop_view,
    merge_same_ball,
    offset_detection,
    tile_grid,
    tiled_ball_candidates,
    tiles_near,
    wants_tiled_pass,
)
from worker.detectors.base import Detection


def ball(cx: float, cy: float, score: float = 0.5, r: float = 4.0, cls: str = "ball") -> Detection:
    return Detection(cls=cls, score=score, box=(cx - r, cy - r, cx + r, cy + r))  # type: ignore[arg-type]


def test_a_frame_no_bigger_than_a_tile_is_one_tile():
    assert tile_grid(640, 480) == [(0, 0, 640, 480)]
    assert tile_grid(0, 100) == []


def test_the_grid_covers_the_frame_and_never_leaves_it():
    w, h = 1920, 1080
    tiles = tile_grid(w, h)
    assert len(tiles) == 4 * 2  # 4 columns x 2 rows at 640 px with 20 % overlap
    assert all(0 <= x1 < x2 <= w and 0 <= y1 < y2 <= h for x1, y1, x2, y2 in tiles)
    assert all(x2 - x1 == TILE_PX for x1, _y1, x2, _y2 in tiles)
    covered = np.zeros((h, w), dtype=bool)
    for x1, y1, x2, y2 in tiles:
        covered[y1:y2, x1:x2] = True
    assert covered.all()


def test_neighbouring_tiles_overlap_so_a_seam_ball_is_whole_in_one():
    tiles = tile_grid(1920, 640)
    for a, b in zip(tiles, tiles[1:]):
        assert b[0] < a[2]  # the next tile starts before this one ends


def test_tiles_near_a_position_are_the_ones_it_can_reach():
    tiles = tile_grid(1920, 1080)
    near = tiles_near(tiles, (100, 100), 20)
    assert near == [(0, 0, 640, 640)]
    assert tiles_near(tiles, (1900, 1000), 10) == [t for t in tiles if t[2] == 1920 and t[3] == 1080]
    assert len(tiles_near(tiles, (960, 540), 5000)) == len(tiles)


def test_a_tile_box_goes_back_into_frame_pixels():
    d = offset_detection(ball(10, 20), (500, 300, 1140, 940))
    assert d.box == (506.0, 316.0, 514.0, 324.0)
    assert d.score == 0.5 and d.cls == "ball"


def test_one_ball_on_a_seam_is_kept_once_with_its_best_score():
    merged = merge_same_ball([ball(100, 100, 0.4), ball(103, 101, 0.7), ball(400, 300, 0.5)])
    assert [round(d.score, 1) for d in merged] == [0.7, 0.5]


def test_tiles_are_read_one_by_one_and_only_balls_are_kept():
    tiles = [(0, 0, 640, 640), (512, 0, 1152, 640)]
    seen: list = []

    def predict(tile):
        seen.append(tile)
        if tile == tiles[0]:
            return [ball(600, 100, 0.55), ball(50, 50, 0.9, cls="player")]
        return [ball(88, 100, 0.6)]  # the same ball (600 - 512 = 88) seen from the next tile

    out = tiled_ball_candidates(tiles, predict)
    assert seen == tiles
    assert len(out) == 1 and out[0].score == 0.6
    assert out[0].box == (596.0, 96.0, 604.0, 104.0)


def test_the_pass_runs_only_where_the_full_frame_found_no_ball():
    assert not wants_tiled_pass(1, 0, True, 0.0, 10.0)
    assert wants_tiled_pass(0, 0, True, 0.0, 10.0)


def test_with_no_recent_ball_the_whole_grid_is_read_on_every_nth_frame_only():
    runs = [i for i in range(12) if wants_tiled_pass(0, i, False, 0.0, 10.0)]
    assert runs == list(range(0, 12, COLD_EVERY))
    assert all(wants_tiled_pass(0, i, True, 0.0, 10.0) for i in range(12))


def test_the_pass_stops_when_it_has_used_its_share_of_the_detect_time():
    assert wants_tiled_pass(0, 0, True, BUDGET_SHARE * 10.0, 10.0)
    assert not wants_tiled_pass(0, 0, True, BUDGET_SHARE * 10.0 + 0.1, 10.0)


def test_a_crop_is_a_view_not_a_copy():
    px = np.zeros((100, 200, 3), dtype=np.uint8)
    v = crop_view(px, (10, 20, 60, 70))
    assert v is not None and v.shape == (50, 50, 3) and np.shares_memory(v, px)
    assert crop_view(px, (300, 0, 400, 50)) is None
