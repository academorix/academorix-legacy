/**
 * The product glyphs of the Help Centre's tab row, More grid, sidebar head and search tags: one ink
 * through `currentColor`, a 24 px canvas. Copied shape for shape from the Help canvas v3 boards
 * (help-canvas, 29 Nov 2026), which take them from the design repository's brand family
 * (`brand-family/svg/glyph-<product>-light.svg`); the brand package has no product glyphs yet. Never
 * redraw one here: change the brand family, then copy again. Start here and Academorix use the brand
 * pictograms (`ui-home`, `symbol`); the App, More and Developers marks are the boards' line icons
 * (`STROKE_MARKS`), drawn in the pictogram grammar (square caps, miter joins).
 */
export type GlyphShape =
  | { tag: "path"; d: string; fillRule?: "evenodd" }
  | { tag: "polygon"; points: string }
  | { tag: "circle"; cx: string; cy: string; r: string }
  | { tag: "rect"; x: string; y: string; width: string; height: string };

export const PRODUCT_GLYPHS = {
  pay: [
    {
      tag: "path",
      fillRule: "evenodd",
      d: "M3.49 5L23.49 5L20.51 19L0.51 19ZM5.06 7L21.06 7L18.94 17L2.94 17Z",
    },
    { tag: "polygon", points: "2.64,9 22.64,9 22.21,11 2.21,11" },
    { tag: "polygon", points: "5.79,13 11.79,13 11.36,15 5.36,15" },
    { tag: "polygon", points: "13.79,13 16.79,13 16.36,15 13.36,15" },
  ],
  shop: [
    {
      tag: "path",
      fillRule: "evenodd",
      d: "M10.41 3L23.41 3L19.59 21L6.59 21L2 12ZM11.01 5L20.99 5L18.01 19L8.03 19L4.47 12Z",
    },
    { tag: "polygon", points: "13.06,7 16.56,7 16.14,9 12.64,9" },
    { tag: "polygon", points: "12.21,11 17.21,11 16.79,13 11.79,13" },
    { tag: "polygon", points: "11.36,15 13.36,15 12.94,17 10.94,17" },
    { tag: "circle", cx: "8", cy: "12", r: "1.5" },
  ],
  sites: [
    {
      tag: "path",
      fillRule: "evenodd",
      d: "M4.41 3L23.41 3L19.59 21L0.59 21ZM5.56 7L20.56 7L18.01 19L3.01 19Z",
    },
    { tag: "polygon", points: "6.93,10 14.93,10 14.5,12 6.5,12" },
    { tag: "polygon", points: "6.07,14 11.07,14 10.65,16 5.65,16" },
  ],
  studio: [
    { tag: "polygon", points: "2.43,4 11.43,4 10.57,8 1.57,8" },
    { tag: "polygon", points: "6.43,10 18.43,10 17.57,14 5.57,14" },
    { tag: "polygon", points: "15.43,16 22.43,16 21.57,20 14.57,20" },
  ],
  desk: [
    {
      tag: "path",
      fillRule: "evenodd",
      d: "M14.41 3L23.41 3L20.86 15L11.86 15ZM15.99 5L20.99 5L19.29 13L14.29 13Z",
    },
    { tag: "polygon", points: "14.86,15 17.86,15 17.44,17 14.44,17" },
    { tag: "polygon", points: "1.44,17 20.44,17 19.59,21 0.59,21" },
    { tag: "polygon", points: "4.2,4 11.2,4 10.78,6 3.78,6" },
    { tag: "polygon", points: "3.35,8 8.35,8 7.93,10 2.93,10" },
    { tag: "polygon", points: "2.5,12 5.5,12 5.07,14 2.07,14" },
  ],
  care: [
    {
      tag: "path",
      fillRule: "evenodd",
      d: "M6.13 2L22.13 2L20 12L9.87 22L4 12ZM7.7 4L19.7 4L18.15 11.3L10.55 18.8L6.15 11.3Z",
    },
    { tag: "polygon", points: "5.28,6 21.28,6 20.85,8 4.85,8" },
    { tag: "polygon", points: "8.43,10 16.43,10 16,12 8,12" },
    { tag: "polygon", points: "10.07,14 13.07,14 12.65,16 9.65,16" },
  ],
  venue: [
    {
      tag: "path",
      fillRule: "evenodd",
      d: "M3.35 8L14.7 4L11.09 21L0.59 21ZM5.06 9.38L12.08 6.9L9.51 19L3.01 19Z",
    },
    { tag: "polygon", points: "15.7,4 22.56,7 19.59,21 12.09,21" },
    { tag: "polygon", points: "5.43,10 10.43,10 10,12 5,12" },
    { tag: "polygon", points: "4.79,13 8.29,13 7.86,15 4.36,15" },
    { tag: "polygon", points: "4.15,16 6.15,16 5.72,18 3.72,18" },
  ],
  competitions: [
    { tag: "polygon", points: "3.14,9 8.14,9 5.59,21 0.59,21" },
    { tag: "polygon", points: "11.41,3 16.41,3 12.59,21 7.59,21" },
    { tag: "polygon", points: "16.29,13 21.29,13 19.59,21 14.59,21" },
  ],
  community: [
    {
      tag: "path",
      fillRule: "evenodd",
      d: "M3.78 6L18.78 6L15.8 20L0.8 20ZM5.35 8L16.35 8L14.22 18L3.22 18Z",
    },
    { tag: "polygon", points: "7.03,9.5 14.03,9.5 13.61,11.5 6.61,11.5" },
    { tag: "polygon", points: "6.39,12.5 12.39,12.5 11.97,14.5 5.97,14.5" },
    { tag: "polygon", points: "5.76,15.5 8.76,15.5 8.33,17.5 5.33,17.5" },
    { tag: "polygon", points: "4.8,20 9.3,20 4.27,22.5" },
    { tag: "polygon", points: "10.63,2 23.63,2 20.86,15 18.86,15 21.2,4 10.2,4" },
  ],
  showcase: [
    {
      tag: "path",
      fillRule: "evenodd",
      d: "M4.41 3L23.41 3L20.65 16L1.65 16ZM5.99 5L20.99 5L19.07 14L4.07 14Z",
    },
    { tag: "polygon", points: "10.78,6 16.53,9.5 9.29,13" },
    { tag: "polygon", points: "1.01,19 9.01,19 8.59,21 0.59,21" },
    { tag: "polygon", points: "11.01,19 16.01,19 15.59,21 10.59,21" },
    { tag: "polygon", points: "18.01,19 20.01,19 19.59,21 17.59,21" },
  ],
  workforce: [
    {
      tag: "path",
      fillRule: "evenodd",
      d: "M6.56 7L19.56 7L16.37 22L3.37 22ZM8.14 9L17.14 9L14.8 20L5.8 20Z",
    },
    { tag: "polygon", points: "8.13,2 11.13,2 14.56,7 11.56,7" },
    { tag: "polygon", points: "20.13,2 17.13,2 11.56,7 14.56,7" },
    { tag: "polygon", points: "8.93,10 15.93,10 15.5,12 8.5,12" },
    { tag: "polygon", points: "8.29,13 13.29,13 12.86,15 7.86,15" },
    { tag: "polygon", points: "7.65,16 10.65,16 10.22,18 7.22,18" },
  ],
  vision: [
    {
      tag: "path",
      fillRule: "evenodd",
      d: "M4.2 4L18.2 4L14.8 20L0.8 20ZM5.78 6L15.78 6L13.22 18L3.22 18Z",
    },
    { tag: "polygon", points: "17.14,9 22.78,6 20.22,18 15.86,15" },
    { tag: "polygon", points: "7.56,7 13.56,7 13.14,9 7.14,9" },
    { tag: "polygon", points: "6.71,11 10.71,11 10.29,13 6.29,13" },
    { tag: "polygon", points: "5.86,15 7.86,15 7.44,17 5.44,17" },
  ],
  oversight: [
    { tag: "polygon", points: "4.41,3 10.41,3 9.99,5 5.99,5 5.14,9 3.14,9" },
    { tag: "polygon", points: "23.41,3 17.41,3 16.99,5 20.99,5 20.14,9 22.14,9" },
    { tag: "polygon", points: "19.59,21 13.59,21 14.01,19 18.01,19 18.86,15 20.86,15" },
    { tag: "polygon", points: "0.59,21 6.59,21 7.01,19 3.01,19 3.86,15 1.86,15" },
    { tag: "polygon", points: "8.06,7 15.06,7 14.64,9 7.64,9" },
    { tag: "polygon", points: "7.21,11 17.21,11 16.79,13 6.79,13" },
    { tag: "polygon", points: "6.36,15 11.36,15 10.94,17 5.94,17" },
  ],
} as const satisfies Record<string, readonly GlyphShape[]>;

export type GlyphProduct = keyof typeof PRODUCT_GLYPHS;

export function hasGlyph(product: string): product is GlyphProduct {
  return Object.hasOwn(PRODUCT_GLYPHS, product);
}

/** The boards' line marks (stroke, 24 px canvas): the App tab, the More tab and Developers. */
export const STROKE_MARKS = {
  app: "M7 2h10v20H7zM11 18h2",
  more: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z",
  developers: "M8 7l-5 5 5 5M16 7l5 5-5 5M14 4l-4 16",
} as const;

export type StrokeMark = keyof typeof STROKE_MARKS;
