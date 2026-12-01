/**
 * Purpose: `hasControlCharacter`, whether text holds a C0 control character or DEL: the bytes a printer, a display or
 *          a keyboard-wedge reader could take as a command rather than as text.
 * Boundary: pure; checks code points, so it reads Arabic and emoji correctly. `allowGroupSeparator` lets the GS
 *           character (U+001D, FNC1) through for a scanned GS1 code.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 threat model (no printer command through text).
 */

/** The GS1 element separator. */
const GROUP_SEPARATOR = 0x1d;

/**
 * True when `text` holds a control character.
 *
 * @example
 * hasControlCharacter("Total\u001bp"); // true
 * hasControlCharacter("]C101095011015300031722\u001d10LOT", true); // false
 */
export function hasControlCharacter(text: string, allowGroupSeparator = false): boolean {
  for (const character of text) {
    const code = character.codePointAt(0) ?? 0;
    if (code === GROUP_SEPARATOR && allowGroupSeparator) continue;
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}
