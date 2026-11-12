import {
  PICTOGRAMS,
  UI_PICTOGRAMS,
  strokeForSize,
  type PictogramName,
  type UiPictogramName,
} from "@academorix/brand/pictograms";
import { createElement } from "react";

/**
 * A brand pictogram (Academorix pictogram system v2), drawn inline so it takes
 * `currentColor`. Square caps, miter joins, stroke stepped with size per the brand's
 * size/stroke table. Decorative by default — pair it with a text label.
 */
export function Pictogram({
  name,
  size = 16,
  className,
  label,
}: {
  /** A pictogram, or one of the brand's `ui-*` status / navigation marks (e.g. `ui-info`). */
  name: PictogramName | UiPictogramName;
  size?: number;
  className?: string;
  /** Accessible name; omit when the pictogram sits next to its own text. */
  label?: string;
}) {
  const shapes: readonly { tag: string }[] =
    name in PICTOGRAMS ? PICTOGRAMS[name as PictogramName] : UI_PICTOGRAMS[name as UiPictogramName];
  // The symbol is a filled mark on a 64 canvas; every other pictogram is stroke-only.
  const isSymbol = name === "symbol";
  const viewBox = isSymbol ? "0 0 64 64" : "0 0 24 24";
  return (
    <svg
      aria-hidden={label ? undefined : true}
      aria-label={label}
      className={className}
      fill={isSymbol ? "currentColor" : "none"}
      height={size}
      role={label ? "img" : undefined}
      stroke={isSymbol ? "none" : "currentColor"}
      strokeLinecap="square"
      strokeLinejoin="miter"
      strokeWidth={strokeForSize(size)}
      viewBox={viewBox}
      width={size}
    >
      {shapes.map(({ tag, ...attrs }, i) => createElement(tag, { key: i, ...attrs }))}
    </svg>
  );
}

export type { PictogramName };
