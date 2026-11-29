/**
 * Purpose: `EmbeddedBarcode`, an in-store barcode read through its layout: the item code to look up, and the weight or
 *          price it carries as an exact decimal in its unit.
 * Boundary: a type only. `value` is a decimal string, so a conversion to minor units keeps every digit.
 * Runtime: isomorphic
 * Governing contract: ACA-2792; ADR 0052 (copied from Stackra `core/types/embedded-barcode.type.ts`, see NOTICE).
 */
import type { EmbeddedValue } from "../enums/embedded-value.enum";

/** A parsed in-store barcode. */
export interface EmbeddedBarcode {
  /** The scanned code, as read. */
  readonly code: string;

  /** The layout prefix that matched. */
  readonly prefix: string;

  /** The item code the desk looks the product up by. */
  readonly itemCode: string;

  /** Weight or price. */
  readonly kind: EmbeddedValue;

  /** The value as a decimal string in `unit` (`"1.250"`). */
  readonly value: string;

  /** `kg` or a currency code, from the layout. */
  readonly unit: string;
}
