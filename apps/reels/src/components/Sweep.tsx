/**
 * Figentra file contract:
 * Purpose: the speed-bar sweep — THE motion device. A volt bar at the 12° lean crosses the frame from the reading-start
 *          edge (mirrored in RTL); scenes swap behind it at mid-sweep. Used by LogoReveal and SweepTransition.
 * Scope: apps/reels components.
 * Owner: docs-governance
 * Secrets: forbidden
 */
import type { ReactNode } from "react";
import { AbsoluteFill, interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import { DUR, EASE, EXIT_RATIO, leanSkew, msToFrames } from "../brand/motion";
import { C, useLang } from "../brand/theme";

/** Bar position for progress p (0 = behind reading start, 1 = past reading end), kit geometry. */
export function SweepBar({ progress }: { progress: number }) {
  const { dir } = useLang();
  if (progress <= 0 || progress >= 1) return null;
  const x = (-150 + 300 * progress) * dir;
  return (
    <div
      aria-hidden
      style={{
        position: "absolute",
        top: "-10%",
        bottom: "-10%",
        insetInlineStart: "-20%",
        width: "140%",
        background: C.volt,
        transform: `translateX(${x}%) ${leanSkew(dir)}`,
      }}
    />
  );
}

/** Progress of a sweep that starts at `start` (frame) and lasts `ms`, with the brand easing for enter or exit. */
export function sweepProgress(
  frame: number,
  start: number,
  ms: number,
  kind: "sweep" | "drive" = "sweep",
): number {
  const len = msToFrames(ms);
  if (frame < start || frame > start + len) return frame < start ? 0 : 1;
  return interpolate(frame, [start, start + len], [0, 1], {
    easing: kind === "drive" ? EASE.drive : EASE.sweep,
  });
}

/** Frames from the start of a sweep to its midpoint — where the scenes swap. */
export const sweepMidFrames = (ms: number = DUR.sweep): number => Math.round(msToFrames(ms) / 2);

/**
 * Cut from `from` to `to` behind one volt sweep starting at frame `at`. `exit` uses ease-drive at 0.7× (a scene
 * leaving); the default is ease-sweep at the full motion-sweep duration (a scene arriving).
 */
export function SweepTransition({
  at,
  from,
  to,
  exit = false,
}: {
  at: number;
  from: ReactNode;
  to: ReactNode;
  exit?: boolean;
}) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const ms = exit ? DUR.sweep * EXIT_RATIO : DUR.sweep;
  const mid = at + Math.round(msToFrames(ms, fps) / 2);
  return (
    <AbsoluteFill>
      {frame < mid ? from : to}
      <SweepBar progress={sweepProgress(frame, at, ms, exit ? "drive" : "sweep")} />
    </AbsoluteFill>
  );
}

/**
 * One sweep centred on each cut frame, drawn above the scenes: lay scenes out back-to-back with <Sequence> and pass
 * the cut frames here so every swap happens behind the bar.
 */
export function CutSweeps({ cuts }: { cuts: number[] }) {
  const frame = useCurrentFrame();
  const half = sweepMidFrames();
  const active = cuts.find((c) => frame >= c - half && frame <= c + half);
  if (active === undefined) return null;
  return <SweepBar progress={sweepProgress(frame, active - half, DUR.sweep)} />;
}
