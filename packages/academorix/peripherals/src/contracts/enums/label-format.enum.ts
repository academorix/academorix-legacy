/**
 * Purpose: `LabelFormat`, how a label reaches a label printer: a ZPL document (the printer lays it out) or a 1-bit
 *          raster image (any script, any layout, drawn by the caller; Arabic prints this way).
 * Boundary: a frozen value plus the type of the same name; the discriminant of `Label`.
 * Runtime: isomorphic
 * Governing contract: ACA-2792; ADR 0052 (copied from Stackra `contracts/enums/label-format.enum.ts`, see NOTICE).
 */

/** The forms of a label. */
export const LabelFormat = Object.freeze({
  /** A ZPL II document from a label template. */
  Zpl: "zpl",
  /** A 1-bit image the printer prints dot for dot. */
  Raster: "raster",
});

/** One of the codes above. */
export type LabelFormat = (typeof LabelFormat)[keyof typeof LabelFormat];
