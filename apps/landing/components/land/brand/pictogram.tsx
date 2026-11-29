import { PICTOGRAMS, strokeForSize, type PictogramName } from "@academorix/brand/pictograms";
import { createElement } from "react";

/**
 * A brand pictogram (24 grid, square caps, miter joins, stroke stepped by size) in
 * currentColor. Decorative unless `title` is given.
 */
export function Pictogram({
  name,
  size = 24,
  className,
  title,
}: {
  name: PictogramName;
  size?: number;
  className?: string;
  title?: string;
}) {
  const shapes = PICTOGRAMS[name] as readonly Record<string, string>[];
  // The brand symbol is a filled mark on a 64 grid; everything else is a 24-grid stroke icon.
  const symbol = name === "symbol";
  const viewBox = symbol ? "0 0 64 64" : "0 0 24 24";
  return (
    <svg
      aria-hidden={title ? undefined : true}
      aria-label={title}
      className={className}
      fill={symbol ? "currentColor" : "none"}
      height={size}
      role={title ? "img" : undefined}
      stroke={symbol ? "none" : "currentColor"}
      strokeLinecap="square"
      strokeLinejoin="miter"
      strokeWidth={strokeForSize(size)}
      viewBox={viewBox}
      width={size}
      xmlns="http://www.w3.org/2000/svg"
    >
      {shapes.map(({ tag, ...attrs }, i) => createElement(tag!, { key: i, ...attrs }))}
    </svg>
  );
}
