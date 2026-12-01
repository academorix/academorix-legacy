import { PICTOGRAMS, UI_PICTOGRAMS } from "@academorix/brand/pictograms";
import { createElement, type ReactNode } from "react";

import { productMark } from "@/src/functions/help-nav";
import { PRODUCT_GLYPHS, STROKE_MARKS, type GlyphShape } from "@/src/functions/product-glyphs";

type Shape = { readonly tag: string };

function shapes(list: readonly Shape[]): ReactNode[] {
  return list.map(({ tag, ...attrs }, i) => createElement(tag, { key: i, ...attrs }));
}

/**
 * A product's mark (Help canvas v3): its brand-family glyph, filled in `currentColor`; the brand
 * pictogram for Start here (`ui-home`) and Academorix (the symbol); the boards' line marks for the
 * App, More and Developers. Decorative: the product's name always sits beside it. Its size, and a
 * line mark's stroke (stepped with size, as the brand's `strokeForSize`), live in the help
 * stylesheet (`.help-mark` and the part it sits in).
 */
export function ProductMark({ product, className }: { product: string; className?: string }) {
  const mark = productMark(product);
  const box = {
    "aria-hidden": true,
    className: ["help-mark", className].filter(Boolean).join(" "),
    focusable: false,
  };
  const line = { fill: "none", stroke: "currentColor", viewBox: "0 0 24 24", "data-line": true };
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
