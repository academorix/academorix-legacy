/**
 * The Academorix wordmark, drawn inline so it follows the theme without swapping files:
 * the mark takes `--mark` (grass volt on paper, volt on night) and the name takes the
 * ambient foreground (LOGO.md — the two never share one colour rule). The name is set in
 * the page's Barlow Condensed 900 italic; an <img> of the SVG file cannot reach the page
 * fonts and would fall back to a system face. Geometry is the brand file's
 * (`public/brand/wordmark.*.svg`), unchanged. Never render below 96px wide.
 */
export function Wordmark({
  className,
  title = "Academorix",
}: {
  className?: string;
  title?: string;
}) {
  return (
    <svg
      aria-label={title}
      className={className}
      role="img"
      viewBox="0 0 420 64"
      xmlns="http://www.w3.org/2000/svg"
    >
      <g aria-hidden="true" style={{ fill: "var(--mark)" }}>
        <path d="M4 56 L26 8 H38 L16 56 Z" />
        <path d="M26 8 H38 L50 56 H38 Z" />
        <path d="M0 42 L3.21 35 H40 V42 Z" />
        <path d="M44 18 L46.75 12 H62 L59.25 18 Z" />
        <polygon points="80,4 108.875,4 100.55,59 71.675,59" />
      </g>
      <text
        aria-hidden="true"
        fontSize="56"
        fontStyle="italic"
        fontWeight="900"
        letterSpacing="-0.28"
        style={{ fill: "var(--foreground)", fontFamily: "var(--font-display)" }}
        x="120"
        y="49"
      >
        ACADEMORIX
      </text>
    </svg>
  );
}
