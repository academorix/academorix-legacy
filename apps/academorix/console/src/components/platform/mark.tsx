import type { ComponentProps, CSSProperties } from "react";

/*
 * Mark — a dot, a stripe, a speed bar or a legend swatch drawn in a colour (apps/academorix/help/src/internal/standards/ui.md,
 * "Radius roles": the mark role, 2 px). Its corner comes from the theme (`--radius-mark`), never
 * from a class, so a screen draws a mark with this part and its size and colour only:
 *
 *   <Mark className="size-2.5" style={{ background: series.color }} />
 *   <Mark className="block h-4 w-1.5 -skew-x-12 bg-accent" />
 *
 * Decorative by default (`aria-hidden`): the words beside it carry the meaning, since colour is
 * never the only signal. A bar that shows an amount is `FillMeter`, not a mark.
 */

/** The mark corner as a style, for an element that cannot be this part (a `motion.span`). */
export const MARK_CORNER: CSSProperties = { borderRadius: "var(--radius-mark)" };

export function Mark({ style, ...rest }: ComponentProps<"span">) {
  return <span aria-hidden {...rest} style={{ ...MARK_CORNER, ...style }} />;
}
