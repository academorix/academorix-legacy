import { clsx } from "clsx";

/*
 * The Academorix verified mark: the slanted brand shield with a check (the design canvas's
 * `sp-vm`), never a round tick. One small inline drawing from tokens: a ring in the colour of
 * the surface underneath keeps it off a face, the shield is the brand lime on dark and the
 * grass green on light (`--verified-mark`), the check is the ink that reads on it
 * (`--verified-mark-ink`). Right to left the slanted shield leans the other way (as the board
 * draws it) and the check never turns: it is flipped back inside the mirrored drawing, so it reads
 * as a check upright in every language. Colour is not the only signal: the shape and the name
 * say it.
 */

const SIZES = {
  /** On a photo up to 32 px. */
  sm: "size-3.5",
  /** On a photo of 40 to 72 px. */
  md: "size-4.5",
  /** On a photo of 96 px and up, or beside a title. */
  lg: "size-5.5",
} as const;

export function VerifiedMark({
  label,
  size = "sm",
  ring = "background",
  className,
}: {
  /** What is verified, for a screen reader and the tooltip. Left out when words stand beside it. */
  label?: string;
  size?: keyof typeof SIZES;
  /** The surface the mark sits on: its ring takes that colour. */
  ring?: "background" | "surface" | "overlay";
  className?: string;
}) {
  return (
    <svg
      aria-hidden={label ? undefined : true}
      aria-label={label}
      className={clsx(
        "verified-mark shrink-0 rtl:-scale-x-100",
        SIZES[size],
        ring === "background" && "text-background",
        ring === "surface" && "text-surface",
        ring === "overlay" && "text-overlay",
        className,
      )}
      role={label ? "img" : undefined}
      viewBox="0 0 100 100"
    >
      {label ? <title>{label}</title> : null}
      <polygon fill="currentColor" points="20,0 100,0 89,56 42,100 9,56" />
      <polygon
        fill="var(--verified-mark)"
        points="26.9,11.5 88.5,11.5 80,54.6 43.8,88.5 18.4,54.6"
      />
      <path
        className="origin-center [transform-box:fill-box] rtl:-scale-x-100"
        d="M36 43 L47.5 55 L68.5 31"
        fill="none"
        stroke="var(--verified-mark-ink)"
        strokeLinecap="square"
        strokeWidth="10"
      />
    </svg>
  );
}
