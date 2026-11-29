/**
 * A code, drawn by the landing itself (PAGE-TYPES 23, "every code moves"): a code being typed and a
 * code being shown. A server component: it writes attributes and `--i` per cell, and
 * src/styles/land/motion.css (section 6) plays them once the page's script (`MotionRuntime`) marks the
 * code in view:
 *
 * - the digits arrive one after another, 90 ms apart, each rising 10 px;
 * - a code being typed (`state="typing"`) shows a blinking caret in its next empty cell;
 * - a right code (`state="right"`) turns its cells to the success edge in a quick wave;
 * - a wrong code (`state="wrong"`) shakes once and takes the danger edge;
 * - a shown code (`state="shown"`: pickup, a pass) arrives once and its `expires` chip counts down
 *   by the minute (the script rewrites the numbers of the words it is given, in any language).
 *
 * The HTML always holds the whole code and the final state, so without JavaScript or under reduced
 * motion the settled state shows. Words (`label`, `expires`) come from the content document; the
 * code itself is a Geist Mono value (PAGE-TYPES 22) and is always left to right.
 *
 * The generated product screens draw codes of their own (`.axl .otp`); those are animated by the
 * same script and the rules under `.axl .otp` in motion.css, so every code on the landing moves.
 */
import { cn } from "@heroui/styles";
import type { CSSProperties } from "react";

export type OtpState = "shown" | "typing" | "right" | "wrong";

type Vars = CSSProperties & Record<`--${string}`, string | number | undefined>;

export function Otp({
  value,
  label,
  state = "shown",
  entered,
  expires,
  size = "md",
  className,
}: {
  /** The code, one character per cell ("482710"). */
  value: string;
  /** The code in words for a screen reader, e.g. "Pickup code 4 8 2 1 0 7". */
  label: string;
  state?: OtpState;
  /** Typing only: how many cells are filled; the rest are empty and the next one has the caret. */
  entered?: number;
  /** A shown code's chip, e.g. "Expires in 3 h 12 min" (words from the document). */
  expires?: string;
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  const cells = [...value];
  const filled =
    state === "typing" ? Math.max(0, Math.min(cells.length, entered ?? 0)) : cells.length;
  return (
    <div
      className={cn("ld-otp", `ld-otp-${size}`, className)}
      data-otp={state}
      data-otp-kit=""
      style={{ "--len": cells.length } as Vars}
    >
      <span aria-label={label} className="ld-otp-cells" dir="ltr" role="img">
        {cells.map((ch, i) => (
          <span
            key={i}
            aria-hidden="true"
            className="ld-otp-c"
            data-caret={state === "typing" && i === filled ? "" : undefined}
            data-empty={i >= filled ? "" : undefined}
            style={{ "--i": i } as Vars}
          >
            {i < filled ? ch : ""}
          </span>
        ))}
      </span>
      {expires ? <span className="ld-otp-exp ld-chip sm">{expires}</span> : null}
    </div>
  );
}
