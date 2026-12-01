/**
 * Purpose: `isEscposText`, whether every line prints as itself on a text receipt (printable ASCII only), so a caller
 *          knows when it must draw the receipt as a raster instead (Arabic, accented names, currency signs).
 * Boundary: pure; the rule is `escposReceipt`'s, which prints anything else as `?`.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 (Arabic receipts print as raster).
 */

/**
 * True when `lines` print unchanged as ESC/POS text.
 *
 * @example
 * isEscposText(["Total AED 120.00"]); // true
 * isEscposText(["المجموع"]); // false: draw a raster
 */
export function isEscposText(lines: readonly string[]): boolean {
  for (const line of lines)
    for (const character of line) {
      const code = character.codePointAt(0) ?? 0;
      if (code < 0x20 || code > 0x7e) return false;
    }
  return true;
}
