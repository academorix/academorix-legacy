/**
 * Figentra file contract:
 * Purpose: a faithful port of the kit's logo animation (motion/<lang>/logo-animation.html, 3314 ms): two speed-bar
 *          sweeps swap in the symbol, then the lockup; the skewed underline settles; the endorsement fades in; an exit
 *          sweep at 0.7× clears it. The marks only ever swap behind the bar — they never draw on, morph or bounce.
 * Scope: apps/reels components.
 * Owner: docs-governance
 * Secrets: forbidden
 */
import { AbsoluteFill, interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import { BrandSymbol, Lockup } from "../brand/marks";
import { DUR, EASE, EXIT_RATIO, LOGO_ANIMATION, leanSkew } from "../brand/motion";
import { C, useLang } from "../brand/theme";
import { SweepBar } from "./Sweep";

/** Kit keyframes (ms) — derived from motion.json, which the kit's CSS percentages were generated from. */
const T = {
  total: LOGO_ANIMATION.totalMs, // 3314
  sweep1: LOGO_ANIMATION.intro[0]?.at ?? 0, // 0
  sweep2: LOGO_ANIMATION.intro[1]?.at ?? 920, // 920
  underline: LOGO_ANIMATION.intro[2]?.at ?? 1340, // 1340
  endorse: LOGO_ANIMATION.intro[3]?.at ?? 1540, // 1540
  outro: LOGO_ANIMATION.outroStartMs, // 2820
} as const;
const EXIT_MS = DUR.sweep * EXIT_RATIO; // 294
// The kit swaps the symbol in at 210 ms (6.337 %), the lockup at 1130 ms (34.098 %) and out at 2967 ms (89.529 %).
const SYMBOL_IN = T.sweep1 + DUR.sweep / 2;
const LOCK_IN = T.sweep2 + DUR.sweep / 2;
const LOCK_OUT = T.outro + EXIT_MS / 2;

/** Total frames of the faithful sequence at `fps`. */
export const logoRevealFrames = (fps: number, hold = false): number =>
  Math.ceil(((hold ? T.endorse + DUR.sprint : T.total) / 1000) * fps);

/**
 * The logo reveal. `hold` keeps the final lockup on screen (no outro) for end frames; `transparentAfterExit` lets the
 * next scene show through once the exit sweep has swapped the lockup out.
 */
export function LogoReveal({
  symbolSize = 360,
  lockupHeight = 141,
  hold = false,
  transparentAfterExit = false,
  background = C.background,
}: {
  symbolSize?: number;
  lockupHeight?: number;
  hold?: boolean;
  transparentAfterExit?: boolean;
  /** Ground behind the marks; pass "transparent" to show a pattern underneath. */
  background?: string;
}) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const { dir } = useLang();
  const t = (frame / fps) * 1000;

  const bar = (start: number, ms: number, ease: (n: number) => number) =>
    t < start || t > start + ms ? null : ease((t - start) / ms);
  const p =
    bar(T.sweep1, DUR.sweep, EASE.sweep) ??
    bar(T.sweep2, DUR.sweep, EASE.sweep) ??
    (hold ? null : bar(T.outro, EXIT_MS, EASE.drive));

  const out = !hold && t >= LOCK_OUT;
  const showSymbol = t >= SYMBOL_IN && t < LOCK_IN;
  const showLock = t >= LOCK_IN && !out;
  const underline = interpolate(t, [T.underline, T.underline + DUR.snap], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: EASE.burst,
  });
  const endorse = interpolate(t, [T.endorse, T.endorse + DUR.sprint], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: EASE.burst,
  });

  return (
    <AbsoluteFill style={{ background: out && transparentAfterExit ? "transparent" : background }}>
      {showSymbol ? (
        <AbsoluteFill style={{ alignItems: "center", justifyContent: "center" }}>
          <BrandSymbol size={symbolSize} />
        </AbsoluteFill>
      ) : null}
      {showLock ? (
        <AbsoluteFill style={{ alignItems: "center", justifyContent: "center" }}>
          <div style={{ display: "grid", justifyItems: "start", gap: lockupHeight * 0.2 }}>
            <Lockup height={lockupHeight} endorsement={endorse} />
            <span
              aria-hidden
              style={{
                display: "block",
                width: "100%",
                height: Math.max(4, lockupHeight * 0.03),
                background: C.volt,
                transform: `${leanSkew(dir)} scaleX(${underline})`,
                transformOrigin: dir === 1 ? "left center" : "right center",
              }}
            />
          </div>
        </AbsoluteFill>
      ) : null}
      {p !== null ? <SweepBar progress={p} /> : null}
    </AbsoluteFill>
  );
}
