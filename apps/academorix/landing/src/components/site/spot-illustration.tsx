import {
  ILLUSTRATION_CANVAS,
  ILLUSTRATION_LEAN,
  ILLUSTRATION_MOTIF,
  illustrationShapes,
  illustrationVar,
  type BrandIllustrationName,
  type IllustrationShape,
} from "@academorix/brand/illustrations";
import { cn } from "@heroui/styles";
import { createElement } from "react";

/**
 * A brand illustration (`@academorix/brand/illustrations`; rule in apps/academorix/docs/src/internal/standards/ui.md,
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

/**
 * The band of the canvas that holds the object (x 78–206, y 44–206 of 280 × 240), with a margin: a
 * thumbnail shows it whole on its panel (About's fact cards, ACA-2945).
 */
const THUMB_VIEWBOX = "0 26 280 190";

/**
 * Flips the object back in right to left, inside the mirrored drawing (`matrix(-1 0 0 1 280 0)` is
 * `ILLUSTRATION_MIRROR`): the motif and the lean still follow the row, the symbol reads as itself.
 */
const UPRIGHT_IN_RTL = "rtl:[transform:matrix(-1,0,0,1,280,0)]";

function shapeElement(shape: IllustrationShape, key: number) {
  return createElement(shape.tag, {
    key,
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
  });
}

/** Any drawing of the set by its brand name (a sport's comes from `sport(key).illustration`). */
export function BrandIllustration({
  name,
  className,
  thumb,
  upright,
}: {
  name: BrandIllustrationName;
  className?: string;
  /** A thumbnail: the panel painted behind the drawing, the canvas cropped to the object's band. */
  thumb?: boolean;
  /**
   * The object is a symbol that never mirrors in right to left (the shield's tick); the motif and
   * the lean still do.
   */
  upright?: boolean;
}) {
  const shapes = illustrationShapes(name);
  const motif = shapes.slice(0, ILLUSTRATION_MOTIF.length);
  const object = shapes.slice(ILLUSTRATION_MOTIF.length);
  const { width, height } = ILLUSTRATION_CANVAS;
  return (
    <svg
      aria-hidden
      className={cn("block h-auto w-full rtl:-scale-x-100", className)}
      focusable="false"
      height={thumb ? 190 : height}
      viewBox={thumb ? THUMB_VIEWBOX : `0 0 ${width} ${height}`}
      width={width}
    >
      {thumb ? (
        <rect height={height} style={{ fill: illustrationVar("panel") }} width={width} />
      ) : null}
      <g transform={ILLUSTRATION_LEAN}>
        {upright ? (
          <>
            {motif.map((shape, i) => shapeElement(shape, i))}
            <g className={UPRIGHT_IN_RTL}>{object.map((shape, i) => shapeElement(shape, i))}</g>
          </>
        ) : (
          shapes.map((shape, i) => shapeElement(shape, i))
        )}
      </g>
    </svg>
  );
}
