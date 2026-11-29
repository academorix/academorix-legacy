/**
 * Purpose: `EmbeddedValue`, what the value digits of an in-store barcode (a GS1 restricted circulation number, prefix
 *          2x) carry: a weight or a price.
 * Boundary: a frozen value plus the type of the same name; the `kind` of a barcode layout row.
 * Runtime: isomorphic
 * Governing contract: ACA-2792; ADR 0052 (copied from Stackra `core/enums/embedded-value.enum.ts`, see NOTICE).
 */

/** The value an in-store barcode carries. */
export const EmbeddedValue = Object.freeze({
  /** A net weight, in the layout's unit. */
  Weight: "weight",
  /** A price, in the layout's currency. */
  Price: "price",
});

/** One of the codes above. */
export type EmbeddedValue = (typeof EmbeddedValue)[keyof typeof EmbeddedValue];
