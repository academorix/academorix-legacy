export type StatusTone = "default" | "accent" | "success" | "warning" | "danger";
export type StatusDimension = "status" | "eligibility" | "attention";

/** A foreground/background pair of theme tokens (names as in @academorix/theming). */
export interface TokenPair {
  fg: string;
  bg: string;
  min: 4.5 | 3;
}

/** The colour pairs each status dimension paints; the contrast test gates every one. */
export function dimensionPair(dimension: StatusDimension, tone: StatusTone): TokenPair {
  if (tone === "default") {
    // HeroUI paints .chip--default.chip--soft as default-soft-foreground (= default-foreground) on default-soft (default at 50% over the card).
    if (dimension === "status") return { fg: "default-foreground", bg: "default-soft", min: 4.5 };
    return {
      fg: "default-foreground",
      bg: dimension === "eligibility" ? "surface" : "default",
      min: 4.5,
    };
  }
  if (dimension === "attention") return { fg: `${tone}-foreground`, bg: tone, min: 4.5 };
  if (dimension === "eligibility") {
    return { fg: `${tone}-soft-foreground`, bg: "surface", min: 4.5 };
  }
  return { fg: `${tone}-soft-foreground`, bg: `${tone}-soft`, min: 4.5 };
}

/**
 * Toasts paint the tone's soft pair (`.toast--*`, theming console-look.ts); info (HeroUI's accent
 * toast) stays on the overlay with its own text colour: there is no info colour.
 */
export function toastPair(tone: Exclude<StatusTone, "default">): TokenPair {
  if (tone === "accent") return { fg: "overlay-foreground", bg: "overlay", min: 4.5 };
  return { fg: `${tone}-soft-foreground`, bg: `${tone}-soft`, min: 4.5 };
}

/**
 * The colour pairs `Notice` paints (components/platform/notice.tsx): each kind's soft surface with
 * its own foreground. Info, the tip, Academorix AI and loading are the neutral secondary surface.
 */
export function noticePair(
  kind: "tip" | "info" | "success" | "warning" | "danger" | "ai" | "loading",
): TokenPair {
  if (kind === "success" || kind === "warning" || kind === "danger")
    return { fg: `${kind}-soft-foreground`, bg: `${kind}-soft`, min: 4.5 };
  return { fg: "surface-secondary-foreground", bg: "surface-secondary", min: 4.5 };
}

/**
 * The colour pair an AI status chip paints (components/platform/ai-status.tsx; mobile
 * components/ui/ai-status.tsx): the status chip's soft pair of the state's tone
 * (`AI_STATE_SPEC` in `@academorix/brand/ai-states`). Words and an icon carry the state too.
 */
export function aiStatusPair(tone: "default" | "success" | "warning" | "danger"): TokenPair {
  return dimensionPair("status", tone);
}
