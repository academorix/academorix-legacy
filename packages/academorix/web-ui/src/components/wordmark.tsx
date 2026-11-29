import { ACADEMORIX_FONT_BASELINE } from "@academorix/brand/theme-definitions";
import { clsx } from "clsx";

/**
 * The Academorix lockup: the A mark in `--brand-mark` (grass volt on paper, volt on night)
 * and the name in the ambient foreground, set in Barlow Condensed 900 italic.
 * The product logo never takes an academy's brand (row 20.4): `--mark` and `--font-display`
 * are tenant-owned, so the lockup reads the fixed `--brand-mark` (src/styles.css) and the
 * baseline display stack instead. The console's and Ops's one lockup (ACA-1252).
 * Drawn inline rather than via /brand/wordmark.*.svg — those set the name as SVG
 * <text>, which can't load the web font inside an <img> and falls back to a wider face.
 */
export function Wordmark({
  className,
  markOnly = false,
}: {
  className?: string;
  /** Just the A mark (a collapsed rail, a phone header). */
  markOnly?: boolean;
}) {
  return (
    <span
      aria-label="Academorix"
      className={clsx("inline-flex items-center gap-[0.3em] text-foreground", className)}
      role="img"
    >
      <svg
        aria-hidden
        className="h-full w-auto shrink-0"
        fill="var(--brand-mark)"
        viewBox="0 0 64 64"
      >
        <path d="M4 56 L26 8 H38 L16 56 Z" />
        <path d="M26 8 H38 L50 56 H38 Z" />
        <path d="M0 42 L3.21 35 H40 V42 Z" />
        <path d="M44 18 L46.75 12 H62 L59.25 18 Z" />
      </svg>
      {markOnly ? null : (
        <span
          aria-hidden
          className="font-display leading-none font-black tracking-[-0.005em] uppercase italic"
          style={{ fontSize: "0.95em", fontFamily: ACADEMORIX_FONT_BASELINE.display }}
        >
          Academorix
        </span>
      )}
    </span>
  );
}
