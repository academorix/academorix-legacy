import { SPORT_PATTERNS, SPORT_PATTERN_VIEWBOX } from "@academorix/brand/sport-patterns";
import { cn } from "@heroui/styles";

import type { PatternKey } from "@/src/constants/marketing/content/schema";

/**
 * Sport surface patterns — pitch lines, lane ropes, court lines, mat grid — drawn in the
 * pictogram grammar (24 grid, square caps, miter joins) on a 480×240 canvas. The path data
 * is shared with the console and the apps (`@academorix/brand/sport-patterns`); this only
 * renders it. Stroke-only in currentColor so the parent sets the tint; decorative and
 * hidden from assistive tech. The sport changes pattern, pictogram and wording — never the
 * palette.
 */
export function SportPattern({
  kind,
  className,
  strokeWidth = 2,
}: {
  kind: PatternKey;
  className?: string;
  strokeWidth?: number;
}) {
  const { width, height } = SPORT_PATTERN_VIEWBOX;
  return (
    <svg
      aria-hidden
      className={cn("pointer-events-none", className)}
      fill="none"
      preserveAspectRatio="xMidYMid slice"
      stroke="currentColor"
      strokeLinecap="square"
      strokeLinejoin="miter"
      strokeWidth={strokeWidth}
      vectorEffect="non-scaling-stroke"
      viewBox={`0 0 ${width} ${height}`}
      xmlns="http://www.w3.org/2000/svg"
    >
      {SPORT_PATTERNS[kind].map((layer, i) => (
        <path key={i} d={layer.d} strokeDasharray={layer.dash} strokeOpacity={layer.opacity} />
      ))}
    </svg>
  );
}
