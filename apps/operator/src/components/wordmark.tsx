import { ACADEMORIX_FONT_BASELINE } from "@academorix/brand/theme-definitions";

/*
 * The Academorix lockup, as in the console: the A mark in `--brand-mark` and the name in the
 * ambient foreground, drawn inline so the display face loads (an <img> SVG cannot).
 */
export function Wordmark({
  className = "",
  markOnly = false,
}: {
  className?: string;
  /** Just the A mark (a collapsed rail, a phone header). */
  markOnly?: boolean;
}) {
  return (
    <span
      aria-label="Academorix"
      className={`inline-flex items-center gap-[0.3em] text-foreground ${className}`}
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
          className="leading-none font-black tracking-[-0.005em] uppercase italic"
          style={{ fontSize: "0.95em", fontFamily: ACADEMORIX_FONT_BASELINE.display }}
        >
          Academorix
        </span>
      )}
    </span>
  );
}
