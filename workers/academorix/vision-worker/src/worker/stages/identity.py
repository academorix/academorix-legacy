"""Identity stage: team from kit colour, shirt number from OCR. **No face recognition.**

- Team: two-cluster k-means over the kit colours of players and goalkeepers; the cluster nearest
  the home kit hint is home (referees are their own side, ``unknown``).
- Shirt number: every observation's OCR read (``ShirtNumberReader``); the track's number is the
  confidence-weighted majority, and its confidence the winner's share of the weight times the mean
  read confidence.
- Fragments of one player (lost behind another, picked up again) are joined when they share team
  and number and never overlap in time.

Who a track *is* (which athlete) is never decided here: the coach confirms it in the app, and only
athletes with a current video-analysis consent can be assigned (ADR 0041).
"""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass
from typing import Callable, Optional, Sequence

import numpy as np

from ..detectors.base import ShirtNumberReader
from .track import RawTrack


@dataclass
class IdentifiedTrack:
    """One person after identity: their raw tracks joined, side, role and shirt number."""

    raw: list[RawTrack]
    team_side: str
    role: str
    shirt_number: Optional[int]
    shirt_number_confidence: float

    @property
    def observations(self):
        """Every observation of the joined tracks, in frame order."""
        obs = [o for r in self.raw for o in r.observations]
        obs.sort(key=lambda o: o.frame.index)
        return obs


def _kmeans2(points: np.ndarray, iterations: int = 10) -> np.ndarray:
    """Labels 0/1 for two clusters; deterministic start (darkest red vs bluest point)."""
    c0 = points[np.argmax(points[:, 0] - points[:, 2])]
    c1 = points[np.argmax(points[:, 2] - points[:, 0])]
    centres = np.stack([c0, c1]).astype(float)
    labels = np.zeros(len(points), dtype=int)
    for _ in range(iterations):
        d = np.linalg.norm(points[:, None, :] - centres[None, :, :], axis=2)
        labels = np.argmin(d, axis=1)
        for k in (0, 1):
            if np.any(labels == k):
                centres[k] = points[labels == k].mean(axis=0)
    return labels


def kmeans2_farthest(points: np.ndarray, iterations: int = 20) -> np.ndarray:
    """Two-cluster k-means for any pair of kits: starts from the two most different colours.

    The skeleton's ``_kmeans2`` seeds with the reddest and the bluest point, which suits its
    scripted red v blue match; real kits (white v navy, yellow v green) need a neutral start.
    Deterministic: the farthest pair is unique up to ties, broken by index.
    """
    if len(points) < 2:
        return np.zeros(len(points), dtype=int)
    d = np.linalg.norm(points[:, None, :] - points[None, :, :], axis=2)
    i, j = np.unravel_index(int(np.argmax(d)), d.shape)
    centres = np.stack([points[min(i, j)], points[max(i, j)]]).astype(float)
    labels = np.zeros(len(points), dtype=int)
    for _ in range(iterations):
        dist = np.linalg.norm(points[:, None, :] - centres[None, :, :], axis=2)
        labels = np.argmin(dist, axis=1)
        for k in (0, 1):
            if np.any(labels == k):
                centres[k] = points[labels == k].mean(axis=0)
    return labels


def identify(
    tracks: list[RawTrack],
    reader: ShirtNumberReader,
    home_kit: Optional[tuple[int, int, int]],
    min_frames: int,
    cluster: Callable[[np.ndarray], np.ndarray] = _kmeans2,
    team_roles: Sequence[str] = ("player", "goalkeeper"),
) -> list[IdentifiedTrack]:
    """Team by kit colour (``cluster`` over the ``team_roles`` tracks), number by OCR majority."""
    kept = [t for t in tracks if len(t.observations) >= min_frames]
    people = [t for t in kept if t.cls in team_roles and t.kit_rgb is not None]
    side: dict[int, str] = {t.key: "unknown" for t in kept}
    if people:
        pts = np.array([t.kit_rgb for t in people], dtype=float)
        labels = cluster(pts)
        means = [pts[labels == k].mean(axis=0) if np.any(labels == k) else np.zeros(3) for k in (0, 1)]
        home_label = 0
        if home_kit is not None:
            hk = np.array(home_kit, dtype=float)
            home_label = int(np.argmin([np.linalg.norm(m - hk) for m in means]))
        for t, lab in zip(people, labels):
            side[t.key] = "home" if lab == home_label else "away"

    numbered: list[tuple[RawTrack, Optional[int], float]] = []
    for t in kept:
        if t.cls == "referee":
            numbered.append((t, None, 0.0))
            continue
        weight: dict[int, float] = defaultdict(float)
        confs: list[float] = []
        for o in t.observations:
            n, c = reader.read(o.frame, o.detection)
            if n is not None:
                weight[n] += c
                confs.append(c)
        if not weight:
            numbered.append((t, None, 0.0))
            continue
        best = max(sorted(weight), key=lambda k: weight[k])
        share = weight[best] / sum(weight.values())
        conf = share * (sum(confs) / len(confs))
        numbered.append((t, best, conf))

    # Join fragments: same side + number, no overlap in time.
    groups: dict[tuple[str, int], list[tuple[RawTrack, float]]] = defaultdict(list)
    out: list[IdentifiedTrack] = []
    for t, n, c in numbered:
        if n is None:
            out.append(IdentifiedTrack([t], side[t.key], t.cls, None, 0.0))
        else:
            groups[(side[t.key], n)].append((t, c))
    for (s, n), members in sorted(groups.items()):
        members.sort(key=lambda m: m[0].observations[0].frame.index)
        current: list[tuple[RawTrack, float]] = []
        for m in members:
            if current and m[0].observations[0].frame.index <= current[-1][0].last.frame.index:
                out.append(_merge(current, s, n))
                current = []
            current.append(m)
        if current:
            out.append(_merge(current, s, n))
    return out


def _merge(members: list[tuple[RawTrack, float]], side: str, number: int) -> IdentifiedTrack:
    frames = [len(t.observations) for t, _ in members]
    conf = sum(c * f for (_t, c), f in zip(members, frames)) / max(1, sum(frames))
    role = members[0][0].cls
    return IdentifiedTrack([t for t, _ in members], side, role, number, conf)
