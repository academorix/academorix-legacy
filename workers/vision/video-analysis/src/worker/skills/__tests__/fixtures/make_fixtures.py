"""Write the recorded keypoint clips the skills counters are tested on (deterministic).

    python -I src/worker/skills/__tests__/fixtures/make_fixtures.py

Each clip is what a pose source hands the counters: one player's COCO keypoints per frame (image
pixels, y down, a score each), the ball's centre / radius / score, and how many other people were
in view. No video, no frame and no person: the movements are scripted (keep-ups, wall passes,
dribbles, a cone dribble) with seeded noise, so the counters are tested against known answers in
``expected.json``. Regenerate only after a deliberate change, and update the answers with it.
"""

from __future__ import annotations

import json
import math
import random
from pathlib import Path

HERE = Path(__file__).parent
W, H_IMG = 1280, 720
BODY = 420  # nose to ankles, pixels
NOSE_Y = 200
ANKLE_Y = NOSE_Y + BODY
FLOOR_Y = ANKLE_Y + 0.04 * BODY
R = 22  # ball radius


def stand(cx: float, rng: random.Random, parts: tuple[str, ...]) -> dict[str, list[float]]:
    y = {
        "nose": NOSE_Y,
        "left_shoulder": NOSE_Y + 0.18 * BODY,
        "right_shoulder": NOSE_Y + 0.18 * BODY,
        "left_hip": NOSE_Y + 0.5 * BODY,
        "right_hip": NOSE_Y + 0.5 * BODY,
        "left_knee": NOSE_Y + 0.75 * BODY,
        "right_knee": NOSE_Y + 0.75 * BODY,
        "left_ankle": ANKLE_Y,
        "right_ankle": ANKLE_Y,
    }
    dx = {
        "nose": 0,
        "left_shoulder": -0.12,
        "right_shoulder": 0.12,
        "left_hip": -0.08,
        "right_hip": 0.08,
        "left_knee": -0.08,
        "right_knee": 0.08,
        "left_ankle": -0.09,
        "right_ankle": 0.09,
    }
    return {
        p: [cx + dx[p] * BODY + rng.gauss(0, 2), y[p] + rng.gauss(0, 2), round(rng.uniform(0.85, 0.95), 2)]
        for p in parts
    }


def frame(t: float, pose, ball, others: int = 0) -> dict:
    f: dict = {"tMs": round(t * 1000)}
    if pose is not None:
        f["pose"] = {k: [round(v[0]), round(v[1]), v[2]] for k, v in pose.items()}
    if ball is not None:
        f["ball"] = {"x": round(ball[0]), "y": round(ball[1]), "r": R, "score": ball[2]}
    if others:
        f["others"] = others
    return f


def clip(frames: list[dict]) -> dict:
    return {"fps": 15, "width": W, "height": H_IMG, "frames": frames}


ALL = (
    "nose",
    "left_shoulder",
    "right_shoulder",
    "left_hip",
    "right_hip",
    "left_knee",
    "right_knee",
    "left_ankle",
    "right_ankle",
)
SLIM = ("nose", "left_hip", "right_hip", "left_ankle", "right_ankle")


def times(duration: float, fps: int = 15):
    n = int(duration * fps)
    return [i / fps for i in range(n + 1)]


# --- keep-ups -----------------------------------------------------------------------------------


def keepups(seed: int, runs: list[int], drop_ball_ratio: float = 0.0, others_ratio: float = 0.0):
    """Runs of touches (feet / knees alternating), each ended by a drop and a short rest."""
    rng = random.Random(seed)
    cx = W / 2
    period = 0.7
    touches: list[tuple[float, str]] = []  # (time, part)
    segments: list[tuple[float, float]] = []  # (first touch, drop landing)
    t = 1.0
    for n in runs:
        first = t
        for i in range(n):
            part = ("right_ankle", "left_ankle", "right_knee", "left_ankle")[i % 4]
            touches.append((t, part))
            t += period
        segments.append((first, t))  # the ball lands where the next touch would have been
        t += 1.5
    duration = t
    contact_y = {"right_ankle": ANKLE_Y - 0.18 * BODY, "left_ankle": ANKLE_Y - 0.18 * BODY,
                 "right_knee": NOSE_Y + 0.62 * BODY}
    apex_y = NOSE_Y + 0.3 * BODY
    out = []
    for tt in times(duration):
        pose = stand(cx, rng, ALL)
        ball = None
        # Where is the ball? Before the first touch of a run it rises from the floor; between
        # touches it flies a parabola; after the last touch it falls to the floor and rests.
        prev = [x for x in touches if x[0] <= tt]
        nxt = [x for x in touches if x[0] > tt]
        seg = next((s for s in segments if s[0] - 0.6 <= tt <= s[1]), None)
        if seg is None:
            bx, by = cx + 40, FLOOR_Y - R
        else:
            if not prev or prev[-1][0] < seg[0]:
                # Flicked up from the floor to the first touch.
                u = (tt - (seg[0] - 0.6)) / 0.6
                y0, y1 = FLOOR_Y - R, contact_y[nxt[0][1]] - R
                bx, by = cx + 30, y0 + (y1 - y0) * u - 4 * (y1 - apex_y) * u * (1 - u)
            else:
                t0, p0 = prev[-1]
                y0 = contact_y[p0] - R
                if nxt and nxt[0][0] <= seg[1] - 1e-9:
                    t1, p1 = nxt[0]
                    y1 = contact_y[p1] - R
                else:
                    t1, y1 = seg[1], FLOOR_Y - R
                u = (tt - t0) / (t1 - t0)
                lift = (min(y0, y1) - apex_y)
                by = y0 + (y1 - y0) * u - 4 * lift * u * (1 - u)
                bx = cx + 30 + 10 * math.sin(tt)
            if tt > seg[1]:
                by = FLOOR_Y - R
        # The touching part meets the ball around each touch.
        for t0, part in touches:
            if abs(tt - t0) <= 0.12:
                pose[part] = [bx + rng.gauss(0, 3), by + R + 4, pose[part][2]]
        score = round(rng.uniform(0.82, 0.95), 2)
        if drop_ball_ratio and rng.random() < drop_ball_ratio:
            ball = None
        else:
            ball = (bx + rng.gauss(0, 1), by + rng.gauss(0, 1), score)
        others = 1 if others_ratio and rng.random() < others_ratio else 0
        out.append(frame(tt, pose, ball, others))
    return clip(out)


# --- wall passes --------------------------------------------------------------------------------


def wall_passes(seed: int, n: int, first: float, period: float):
    rng = random.Random(seed)
    px, wall = 300.0, 1150.0
    duration = first + period * n + 1.0
    out = []
    for tt in times(duration):
        pose = stand(px, rng, SLIM)
        k = math.floor((tt - (first - period / 2)) / period)
        phase = (tt - (first - period / 2)) - k * period
        if tt < first - period / 2 or k >= n:
            bx = px + 35
        elif phase <= period / 2:
            bx = px + 35 + (wall - R - px - 35) * (phase / (period / 2))
        else:
            bx = wall - R - (wall - R - px - 35) * ((phase - period / 2) / (period / 2))
        ball = (bx + rng.gauss(0, 1.5), FLOOR_Y - R + rng.gauss(0, 1), round(rng.uniform(0.8, 0.93), 2))
        out.append(frame(tt, pose, ball))
    return clip(out)


# --- bounces ------------------------------------------------------------------------------------


def bounces(seed: int, first: float, period: float, duration: float):
    rng = random.Random(seed)
    cx = 640.0
    hand = NOSE_Y + 0.55 * BODY
    out = []
    for tt in times(duration):
        pose = stand(cx, rng, SLIM)
        if tt < first - period / 2:
            by = hand
        else:
            phase = ((tt - first) % period) / period  # 0 at the bounce
            d = phase if phase <= 0.5 else 1 - phase  # 0 at the floor, 0.5 at the hand
            by = (FLOOR_Y - R) - (FLOOR_Y - R - hand) * (d / 0.5)
        ball = (cx + 60 + rng.gauss(0, 1.5), by + rng.gauss(0, 1), round(rng.uniform(0.8, 0.93), 2))
        out.append(frame(tt, pose, ball))
    return clip(out)


# --- cone dribble -------------------------------------------------------------------------------


def cone_dribble(seed: int, lose_from: float | None = None, lose_to: float | None = None):
    rng = random.Random(seed)
    x0, x1, t0, run = 0.05 * W, 0.95 * W, 0.5, 16.0
    duration = t0 + run + 1.0
    out = []
    for tt in times(duration):
        u = min(1.0, max(0.0, (tt - t0) / run))
        hx = x0 + (x1 - x0) * u
        pose = stand(hx, rng, SLIM)
        bx = hx + 0.09 * BODY + 40
        if lose_from is not None and lose_from <= tt <= (lose_to or 0):
            bx = hx + 520
        ball = (bx + rng.gauss(0, 2), FLOOR_Y - R + rng.gauss(0, 1), round(rng.uniform(0.82, 0.94), 2))
        out.append(frame(tt, pose, ball))
    return clip(out)


def no_person(seed: int):
    c = keepups(seed, [6])
    rng = random.Random(seed + 1)
    for f in c["frames"]:
        if rng.random() < 0.7:
            f.pop("pose", None)
    return c


FIXTURES = {
    "keepups.json": lambda: keepups(11, [7, 12]),
    "keepups-ball-lost.json": lambda: keepups(12, [10], drop_ball_ratio=0.45),
    "keepups-sibling.json": lambda: keepups(13, [8], others_ratio=0.5),
    "wall-passes.json": lambda: wall_passes(21, 20, 1.4, 1.8),
    "bounces.json": lambda: bounces(31, 0.75, 0.52, 32.0),
    "cone-dribble.json": lambda: cone_dribble(41),
    "cone-dribble-ball-lost.json": lambda: cone_dribble(42, 6.0, 11.0),
    "no-person.json": lambda: no_person(51),
}


def main() -> None:
    for name, make in FIXTURES.items():
        (HERE / name).write_text(json.dumps(make(), separators=(",", ":")) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
