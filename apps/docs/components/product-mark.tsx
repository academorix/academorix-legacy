import { PICTOGRAMS, UI_PICTOGRAMS, strokeForSize } from "@academorix/brand/pictograms";
import { createElement, type ReactNode } from "react";

import { productMark } from "@/lib/help-nav";
import { PRODUCT_GLYPHS, STROKE_MARKS, type GlyphShape } from "@/lib/product-glyphs";

type Shape = { readonly tag: string };

function shapes(list: readonly Shape[]): ReactNode[] {
  return list.map(({ tag, ...attrs }, i) => createElement(tag, { key: i, ...attrs }));
}

/**
 * A product's mark (Help canvas v3): its brand-family glyph, filled in `currentColor`; the brand
 * pictogram for Start here (`ui-home`) and Academorix (the symbol); the boards' line marks for the
 * App, More and Developers. Decorative: the product's name always sits beside it.
 */
export function ProductMark({
  product,
  size = 16,
  className,
}: {
  product: string;
  size?: number;
  className?: string;
}) {
  const mark = productMark(product);
  const box = { "aria-hidden": true, className, height: size, width: size, focusable: false };
  const line = {
    fill: "none",
    stroke: "currentColor",
    strokeWidth: strokeForSize(size),
    viewBox: "0 0 24 24",
  };
  switch (mark.kind) {
    case "glyph": {
      const glyph: readonly GlyphShape[] = PRODUCT_GLYPHS[mark.name];
      return (
        <svg {...box} fill="currentColor" viewBox="0 0 24 24">
          {shapes(glyph)}
        </svg>
      );
    }
    case "pictogram": {
      if (mark.name === "symbol") {
        const symbol: readonly Shape[] = PICTOGRAMS.symbol;
        return (
          <svg {...box} fill="currentColor" viewBox="0 0 64 64">
            {shapes(symbol)}
          </svg>
        );
      }
      const pictogram: readonly Shape[] = UI_PICTOGRAMS[mark.name];
      return (
        <svg {...box} {...line} strokeLinecap="square" strokeLinejoin="miter">
          {shapes(pictogram)}
        </svg>
      );
    }
    case "stroke":
      return (
        <svg {...box} {...line} strokeLinecap="square" strokeLinejoin="miter">
          <path d={STROKE_MARKS[mark.name]} />
        </svg>
      );
  }
}
