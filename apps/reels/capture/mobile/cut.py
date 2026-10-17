#!/usr/bin/env python3
"""Purpose: cut a raw simulator recording into a reel clip. Scope: apps/reels capture (rec.sh).
Owner: marketing. Secrets: forbidden.

Usage: cut.py <raw.mp4> <out.mp4> [hold=1.2] [max_still=2.0]
The raw (simctl, variable frame rate) is made constant 30 fps, then still stretches (freezedetect,
>= 1 s) are cut: the one from 0 (Maestro starting) down to `hold` s before the first motion, the
one running to the end (Maestro stopping) down to `hold` s, and any in between (waiting on the
network) down to `max_still` s. Frames showing the dev client's white "Loading from Metro…" bar
(a reload, e.g. after a language switch) are dropped: a release build shows no such bar.
H.264, yuv420p, faststart, no audio."""
import re
import subprocess
import sys
import tempfile

FF = "/opt/homebrew/bin/ffmpeg"


def run(*a):
    return subprocess.run([FF, "-hide_banner", "-loglevel", "info", *a], capture_output=True, text=True)


def segments(freezes, dur, hold, max_still):
    """Kept [start, end) ranges after shortening the still stretches."""
    keep, t = [], 0.0
    for s, e in freezes:
        if s < 0.2:  # lead-in
            t = max(0.0, e - hold)
            continue
        if e is None:  # tail
            keep.append((t, min(dur, s + hold)))
            return keep
        if e - s > max_still:
            keep.append((t, s + max_still / 2))
            t = e - max_still / 2
    keep.append((t, dur))
    return keep


def banner_ranges(cfr):
    """[start, end) times where the top strip is the dev client's white loading bar."""
    r = run("-i", cfr, "-vf", "crop=iw:ih*0.03:0:ih*0.045,signalstats,metadata=print:key=lavfi.signalstats.YAVG",
            "-an", "-f", "null", "-")
    times = re.findall(r"pts_time:([\d.]+)", r.stderr)
    lumas = re.findall(r"YAVG=([\d.]+)", r.stderr)
    out, start = [], None
    for t, y in zip(map(float, times), map(float, lumas)):
        if y > 170 and start is None:
            start = t
        elif y <= 170 and start is not None:
            out.append((start, t))
            start = None
    if start is not None:
        out.append((start, float(times[-1]) + 0.04))
    return out


def subtract(keep, drops):
    """`keep` ranges minus the `drops` ranges."""
    for a, b in drops:
        nxt = []
        for s, e in keep:
            if b <= s or a >= e:
                nxt.append((s, e))
                continue
            if a > s:
                nxt.append((s, a))
            if b < e:
                nxt.append((b, e))
        keep = nxt
    return [(s, e) for s, e in keep if e - s > 0.05]


def main():
    raw, out = sys.argv[1], sys.argv[2]
    hold = float(sys.argv[3]) if len(sys.argv) > 3 else 1.2
    max_still = float(sys.argv[4]) if len(sys.argv) > 4 else 2.0
    with tempfile.TemporaryDirectory() as d:
        cfr = f"{d}/cfr.mp4"
        r = run("-y", "-i", raw, "-an", "-vf", "fps=30", "-c:v", "libx264", "-preset", "ultrafast", "-crf", "10", cfr)
        assert r.returncode == 0, r.stderr[-800:]
        r = run("-i", cfr, "-vf", "freezedetect=n=0.003:d=1", "-an", "-f", "null", "-")
        dur = float(re.findall(r"time=(\d+):(\d+):([\d.]+)", r.stderr)[-1][2]) + 60 * float(
            re.findall(r"time=(\d+):(\d+):([\d.]+)", r.stderr)[-1][1]
        )
        freezes, cur = [], None
        for k, v in re.findall(r"freeze_(start|end): ([\d.]+)", r.stderr):
            if k == "start":
                cur = float(v)
            else:
                freezes.append((cur, float(v)))
                cur = None
        if cur is not None:
            freezes.append((cur, None))
        keep = subtract(segments(freezes, dur, hold, max_still), banner_ranges(cfr))
        parts = "".join(
            f"[0:v]trim=start={a:.3f}:end={b:.3f},setpts=PTS-STARTPTS[v{i}];" for i, (a, b) in enumerate(keep)
        )
        graph = parts + "".join(f"[v{i}]" for i in range(len(keep))) + f"concat=n={len(keep)}:v=1:a=0[v]"
        r = run("-y", "-i", cfr, "-filter_complex", graph, "-map", "[v]", "-c:v", "libx264", "-preset", "slow",
                "-crf", "20", "-pix_fmt", "yuv420p", "-movflags", "+faststart", out)
        assert r.returncode == 0, r.stderr[-800:]
        print(" + ".join(f"{a:.1f}-{b:.1f}" for a, b in keep))


if __name__ == "__main__":
    if sys.argv[1:2] == ["--self-test"]:
        # lead 0-10, a 6 s network wait 12-18, tail from 20 (raw 30 s long)
        assert segments([(0, 10), (12, 18), (20, None)], 30, 1, 2) == [(9, 13), (17, 21)]
        assert segments([(0, 5)], 8, 1, 2) == [(4, 8)]
        assert subtract([(0, 10)], [(3, 4), (9, 12)]) == [(0, 3), (4, 9)]
        print("ok")
    else:
        main()
