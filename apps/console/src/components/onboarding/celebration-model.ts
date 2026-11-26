/*
 * When a finish page celebrates (docs/standards/ui.md 5c): once, and only when the run completed in
 * this session. Opening the finished journey again, or coming back to the page after "Finish now",
 * shows it still. Pure so a test can hold it.
 */

const SEEN = "academorix.console.onboarding.celebrated.";

/** The storage key that remembers a run has had its burst on this tab. */
export const burstSeenKey = (runId: string): string => `${SEEN}${runId}`;

/** Whether to throw the confetti: fresh completion, not seen before for this run, motion allowed. */
export function shouldBurst(input: {
  fresh: boolean;
  seen: boolean;
  reducedMotion: boolean;
}): boolean {
  return input.fresh && !input.seen && !input.reducedMotion;
}

/** What one confetti piece does: a deterministic spread (no random in render), as fractions. */
export interface ConfettiPiece {
  /** Horizontal travel, in percent of the width, negative towards the start edge. */
  dx: number;
  /** Fall distance in px. */
  fall: number;
  /** Final rotation in degrees. */
  spin: number;
  /** Start delay in seconds (under 0.25). */
  delay: number;
  tone: "accent" | "success" | "warning" | "foreground";
}

/**
 * Accent-led (ACA-2333): half the pieces are the accent (Academorix lime, or the academy's own
 * accent), the rest the other brand tokens ui.md 5c allows.
 */
const TONES = ["accent", "success", "accent", "warning", "accent", "foreground"] as const;

/**
 * A piece is the brand's slanted speed bar (the mark's bars, the slash-field pattern: a bar about
 * 11 degrees off upright), never a generic dot or square: a parallelogram as a CSS clip path over
 * a 2 : 5 box. Shared with the test so the shape cannot drift.
 */
export const SPEED_BAR_CLIP = "polygon(38% 0, 100% 0, 62% 100%, 0 100%)";

/** `count` pieces spread evenly either side of the centre, the same every time. */
export function confettiPieces(count = 28): ConfettiPiece[] {
  return Array.from({ length: count }, (_, i) => {
    const side = i % 2 === 0 ? 1 : -1;
    const ring = Math.floor(i / 2) + 1;
    return {
      dx: side * Math.round((ring / (count / 2)) * 46 + ((i * 7) % 5)),
      fall: 150 + ((i * 37) % 120),
      spin: side * (180 + ((i * 53) % 360)),
      delay: ((i * 13) % 25) / 100,
      tone: TONES[i % TONES.length]!,
    };
  });
}
