/**
 * Purpose: `containsCardNumber`, whether text holds what looks like a full payment card number: a run of 13 to 19
 *          digits (single spaces or hyphens allowed between them) that starts like a card (2 to 6) and passes the Luhn
 *          check. Receipts, labels and the customer display refuse such text.
 * Boundary: pure. A masked number (`•••• 4242`), a short reference or a longer digit run is not a card number. A
 *           13-digit barcode can pass Luhn by chance, so a line holding one is refused too: card data never reaches
 *           our printers or displays, at the cost of a rare false refusal.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 (card data never in our code); PCI DSS 3.4 (no full PAN shown).
 */

/** A maximal run of 13 to 19 digits with single separators. */
const DIGIT_RUN = /(?<![\d])\d(?:[ -]?\d){12,18}(?![ -]?\d)/g;

/** Whether `digits` pass the Luhn check. */
function passesLuhn(digits: string): boolean {
  let sum = 0;
  for (let index = 0; index < digits.length; index += 1) {
    let digit = Number(digits.charAt(digits.length - 1 - index));
    if (index % 2 === 1) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
  }
  return sum % 10 === 0;
}

/**
 * True when `text` holds a full card number.
 *
 * @example
 * containsCardNumber("Card 4242 4242 4242 4242"); // true
 * containsCardNumber("Card •••• 4242"); // false
 */
export function containsCardNumber(text: string): boolean {
  for (const match of text.matchAll(DIGIT_RUN)) {
    const digits = match[0].replace(/[ -]/g, "");
    const first = digits.charAt(0);
    if (first >= "2" && first <= "6" && passesLuhn(digits)) return true;
  }
  return false;
}
