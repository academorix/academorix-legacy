/**
 * Purpose: `gs1CheckDigit`, the GS1 modulo-10 check digit of the digits before it (weights 3 and 1 from the right), so
 *          a misread EAN-13, UPC-A, GTIN or SSCC is refused before its value is trusted.
 * Boundary: pure. The digits are already checked to be digits.
 * Runtime: isomorphic
 * Governing contract: ACA-2792; ADR 0052 (copied from Stackra `core/functions/gs1-check-digit.function.ts`, see
 *                     NOTICE).
 */

/**
 * The check digit `body` needs.
 *
 * @example
 * gs1CheckDigit("211234501250"); // 6
 */
export function gs1CheckDigit(body: string): number {
  let sum = 0;
  for (let index = 0; index < body.length; index += 1) {
    const digit = Number(body.charAt(body.length - 1 - index));
    sum += index % 2 === 0 ? digit * 3 : digit;
  }
  return (10 - (sum % 10)) % 10;
}
