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
