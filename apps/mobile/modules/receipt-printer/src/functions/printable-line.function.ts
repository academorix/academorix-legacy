/**
 * Purpose: `printableLine`, a receipt line as a text receipt prints it: printable ASCII kept, every other character
 *          (control characters, Arabic, accents, currency signs) turned into `?`.
 * Boundary: pure; the rule of `escposReceipt` in @academorix/peripherals, so a phone's text receipt reads like the
 *           desktop's and no line can carry a printer command or depend on a vendor font's shaping. Arabic receipts
 *           print as a raster instead (`receipt.raster`; `isEscposText` tells the caller which it needs). Stackra
 *           dropped control characters and passed every other character to the vendor font; Academorix does not.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 wave h4 (Stackra prints text only; Arabic through the h1 raster path);
 *                     packages/academorix/peripherals/AGENTS.md (printable ASCII or a raster, never raw text).
 */

/** `?`, printed for a character a text receipt cannot show. */
const UNPRINTABLE = "?";

/**
 * `line` with everything outside printable ASCII as `?`.
 *
 * @example
 * printableLine("Total 12.00\u001bp"); // "Total 12.00?p"
 * printableLine("شكرا"); // "????"
 */
export function printableLine(line: string): string {
  let out = "";
  for (const character of line) {
    const code = character.codePointAt(0) ?? 0;
    out += code >= 0x20 && code <= 0x7e ? character : UNPRINTABLE;
  }
  return out;
}
