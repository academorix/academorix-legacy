import {
  SPORT_PATTERN_VIEWBOX,
  SPORT_PATTERNS,
  type SportPatternKey,
} from "@academorix/brand/sport-patterns";

const { width: W, height: H } = SPORT_PATTERN_VIEWBOX;

/**
 * A sport's surface pattern (pitch, lanes, courts, mat, track, floor) from the brand's path
 * data — stroke-only in `currentColor`, decorative, hidden from assistive tech. The parent
 * sets the tint; the sport never changes the palette.
 */
export function SportSurface({
  pattern,
  className,
  strokeWidth = 1.25,
}: {
  pattern: SportPatternKey;
  className?: string;
  strokeWidth?: number;
}) {
  return (
    <svg
      aria-hidden
      className={className}
      fill="none"
      preserveAspectRatio="xMidYMid slice"
      stroke="currentColor"
      strokeLinecap="square"
      strokeLinejoin="miter"
      strokeWidth={strokeWidth}
      viewBox={`0 0 ${W} ${H}`}
    >
      {SPORT_PATTERNS[pattern].map((l, i) => (
        <path
          key={i}
          d={l.d}
          strokeDasharray={l.dash}
          strokeOpacity={l.opacity}
          vectorEffect="non-scaling-stroke"
        />
      ))}
    </svg>
  );
}

/**
 * The same pattern as a `data:` SVG, for CSS textures (the HoloCard pattern/shine layers).
 * `color` must be a literal colour (CSS variables don't resolve inside a data URI).
 */
export function sportPatternDataUri(pattern: SportPatternKey, color: string): string {
  const paths = SPORT_PATTERNS[pattern]
    .map(
      (l) =>
        `<path d="${l.d}"${l.dash ? ` stroke-dasharray="${l.dash}"` : ""}${l.opacity !== undefined ? ` stroke-opacity="${l.opacity}"` : ""}/>`,
    )
    .join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter">${paths}</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}
