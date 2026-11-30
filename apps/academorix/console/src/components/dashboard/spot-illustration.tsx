import {
  ILLUSTRATION_CANVAS,
  ILLUSTRATION_LEAN,
  illustrationShapes,
  illustrationVar,
  type BrandIllustrationName,
} from "@academorix/brand/illustrations";
import { clsx } from "clsx";
import { createElement } from "react";

/**
 * A brand illustration (`@academorix/brand/illustrations`; rule in apps/academorix/docs/src/internal/standards/ui.md,
 * "Illustrations"): solid filled shapes leaning forward, the slanted-bar motif, one object.
 * Drawn inline so it takes the `--illustration-*` tokens of the theme it sits in (a nested
 * `.dark` stage included) and mirrors in right-to-left layouts. Decorative: the title next
 * to it carries the meaning.
 *
 *   empty-schedule  nothing scheduled        attendance  registers / attendance
 *   payment         payments, invoices       pennant-win all done, nothing overdue
 *   onboarding      first run, nothing yet   error       error boundary, 404
 *
 * plus one per onboarding step (security, plan, academy, sports, branding, structure, staff,
 * fees, sample-data, language, appearance, notifications, preferences) and the mobile set.
 */
export type SpotName = BrandIllustrationName;

export function SpotIllustration({ name, className }: { name: SpotName; className?: string }) {
  return (
    <svg
      aria-hidden
      className={clsx("block h-auto w-full rtl:-scale-x-100", className)}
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
