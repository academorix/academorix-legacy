"""Pass-network numbers (ADR 0080 decision 5): worked out here, in the worker, from the edges.

A match's pass network is small (at most a squad's tracks, a few hundred edges): plain Python over
an edges list, no graph database. Per track: passes made and received, distinct partners and
betweenness (how often the track sits on the shortest passing route between two team-mates,
directed and unweighted, normalised to 0..1). Per team: the tracks, the passes, the density of the
directed network and its reciprocity.
"""

from __future__ import annotations

from collections import deque
from dataclasses import dataclass
from typing import Iterable, Sequence

NODE_METRICS = ("passes_made", "passes_received", "partners", "betweenness")
TEAM_METRICS = ("tracks", "passes", "density", "reciprocity")


@dataclass(frozen=True)
class Edge:
    source: str
    target: str
    count: int


def betweenness(nodes: Sequence[str], edges: Iterable[Edge]) -> dict[str, float]:
    """Brandes' betweenness on the directed, unweighted network, normalised by (n-1)(n-2)."""
    adj: dict[str, list[str]] = {v: [] for v in nodes}
    for e in edges:
        if e.source in adj and e.target in adj and e.source != e.target and e.count > 0:
            if e.target not in adj[e.source]:
                adj[e.source].append(e.target)
    for v in adj:
        adj[v].sort()
    cb = {v: 0.0 for v in nodes}
    for s in sorted(nodes):
        stack: list[str] = []
        pred: dict[str, list[str]] = {v: [] for v in nodes}
        sigma = {v: 0.0 for v in nodes}
        dist = {v: -1 for v in nodes}
        sigma[s], dist[s] = 1.0, 0
        q: deque[str] = deque([s])
        while q:
            v = q.popleft()
            stack.append(v)
            for w in adj[v]:
                if dist[w] < 0:
                    dist[w] = dist[v] + 1
                    q.append(w)
                if dist[w] == dist[v] + 1:
                    sigma[w] += sigma[v]
                    pred[w].append(v)
        delta = {v: 0.0 for v in nodes}
        while stack:
            w = stack.pop()
            for v in pred[w]:
                delta[v] += sigma[v] / sigma[w] * (1.0 + delta[w])
            if w != s:
                cb[w] += delta[w]
    n = len(nodes)
    scale = 1.0 / ((n - 1) * (n - 2)) if n > 2 else 0.0
    return {v: round(cb[v] * scale, 4) for v in nodes}


def node_numbers(nodes: Sequence[str], edges: Sequence[Edge]) -> dict[str, dict[str, float]]:
    """Each track's passes made / received, distinct partners and betweenness."""
    out = {v: {"passes_made": 0.0, "passes_received": 0.0, "partners": 0.0, "betweenness": 0.0} for v in nodes}
    partners: dict[str, set[str]] = {v: set() for v in nodes}
    for e in edges:
        if e.source not in out or e.target not in out or e.source == e.target:
            continue
        out[e.source]["passes_made"] += e.count
        out[e.target]["passes_received"] += e.count
        partners[e.source].add(e.target)
        partners[e.target].add(e.source)
    bc = betweenness(nodes, edges)
    for v in nodes:
        out[v]["partners"] = float(len(partners[v]))
        out[v]["betweenness"] = bc[v]
    return out


def team_numbers(nodes: Sequence[str], edges: Sequence[Edge]) -> dict[str, float]:
    """The team's tracks, passes, directed density and reciprocity (0 when there is nothing)."""
    pairs = {(e.source, e.target) for e in edges if e.source != e.target and e.count > 0}
    pairs = {(a, b) for a, b in pairs if a in nodes and b in nodes}
    n = len(nodes)
    possible = n * (n - 1)
    mutual = sum(1 for a, b in pairs if (b, a) in pairs)
    return {
        "tracks": float(n),
        "passes": float(sum(e.count for e in edges if (e.source, e.target) in pairs)),
        "density": round(len(pairs) / possible, 4) if possible else 0.0,
        "reciprocity": round(mutual / len(pairs), 4) if pairs else 0.0,
    }
