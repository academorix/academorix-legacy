// Academorix file contract:
// Purpose: brand illustration, part of this unit.
// Boundary: what brand-illustration declares and nothing the rest of this unit owns.
// Runtime: isomorphic
// Governing contract: docs/plans/member-standard-2026-11.md

import {
  ILLUSTRATION_CANVAS,
  ILLUSTRATION_LEAN,
  illustrationShapes,
  illustrationVar,
  type BrandIllustrationName,
} from "@academorix/brand/illustrations";
import { createElement } from "react";

/**
 * A drawing of the brand illustration set (`@academorix/brand/illustrations`, the only source;
 * docs/standards/ui.md, "Illustrations"), drawn inline like the landing's `BrandIllustration`
 * so it takes the `--illustration-*` tokens of the theme and mirrors in right-to-left layouts.
 * Decorative: the heading next to it carries the meaning. `className` sizes the box around it.
 */
export function BrandIllustration({
  name,
  className,
}: {
  name: BrandIllustrationName;
  className?: string;
}) {
  return (
    <span aria-hidden className={["block", className].filter(Boolean).join(" ")}>
      <svg
        className="block h-auto w-full rtl:-scale-x-100"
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
    </span>
  );
}
