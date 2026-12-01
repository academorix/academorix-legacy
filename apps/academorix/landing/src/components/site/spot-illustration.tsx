import {
  ILLUSTRATION_CANVAS,
  ILLUSTRATION_LEAN,
  illustrationShapes,
  illustrationVar,
  type BrandIllustrationName,
} from "@academorix/brand/illustrations";
import { cn } from "@heroui/styles";
import { createElement } from "react";

/**
 * A brand illustration (`@academorix/brand/illustrations`; rule in apps/academorix/help/src/internal/standards/ui.md,
 * "Illustrations"): solid filled shapes leaning forward, the slanted-bar motif, one object.
 * Drawn inline so it takes the `--illustration-*` tokens of the local scope (a nested `.dark`
 * stage too) and mirrors in right-to-left layouts. Decorative: the heading next to it carries
 * the meaning. The keys are the content schema's names (Sanity `SpotName`).
 */
const SPOTS = {
  error: "error",
  onboarding: "onboarding",
  attendance: "attendance",
  payment: "payment",
  pennantWin: "pennant-win",
  emptySchedule: "empty-schedule",
  security: "security",
} as const satisfies Record<string, BrandIllustrationName>;

export function SpotIllustration({
  name,
  className,
}: {
  name: keyof typeof SPOTS;
  className?: string;
}) {
  return <BrandIllustration className={className} name={SPOTS[name]} />;
}

/** Any drawing of the set by its brand name (a sport's comes from `sport(key).illustration`). */
export function BrandIllustration({
  name,
  className,
}: {
  name: BrandIllustrationName;
  className?: string;
}) {
  return (
    <svg
      aria-hidden
      className={cn("block h-auto w-full rtl:-scale-x-100", className)}
      height={ILLUSTRATION_CANVAS.height}
      viewBox={`0 0 ${ILLUSTRATION_CANVAS.width} ${ILLUSTRATION_CANVAS.height}`}
      width={ILLUSTRATION_CANVAS.width}
    >
      <g transform={ILLUSTRATION_LEAN}>
        {illustrationShapes(name).map((shape, i) =>
          createElement(shape.tag, {
            key: i,
            ...shape.attrs,
            style: shape.cut
              ? {
                  fill: "none",
                  stroke: illustrationVar(shape.tone),
                  strokeWidth: shape.cut,
                  strokeLinejoin: "miter",
                  strokeLinecap: "butt",
                }
              : { fill: illustrationVar(shape.tone) },
          }),
        )}
      </g>
    </svg>
  );
}
