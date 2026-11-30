/**
 * Purpose: `Gs1Identifier`, how one GS1 application identifier and its value are laid out: the identifier's digits,
 *          the value's (maximum) length, whether that length is fixed and whether the value may hold letters.
 * Boundary: a type only; the row shape of `GS1_APPLICATION_IDENTIFIERS`.
 * Runtime: isomorphic
 * Governing contract: the GS1 General Specifications; ADR 0052 (copied from Stackra
 *                     `core/constants/gs1-application-identifiers.constant.ts`, see NOTICE).
 */

/** How one application identifier and its value are laid out. */
export interface Gs1Identifier {
  /** Digits of the identifier itself (`01` has 2, `3103` has 4). */
  readonly digits: 2 | 3 | 4;
  /** The value's length when `isFixed`, otherwise its maximum. */
  readonly length: number;
  /** True for a predefined length: no separator follows the value. */
  readonly isFixed: boolean;
  /** True when the value may hold letters (a batch, a serial); otherwise digits only. */
  readonly isText: boolean;
}
