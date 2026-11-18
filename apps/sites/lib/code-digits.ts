/*
 * The digits of a typed or pasted code. A parent on an Arabic or Persian keyboard types Arabic-Indic
 * (٠-٩) or Extended Arabic-Indic / Persian (۰-۹) digits, and some phones write full-width ones (０-９):
 * each is mapped to 0-9 first, then everything that is not a digit is dropped. Pure, so the code field
 * (client), the form action (server) and a node test share the one rule.
 */
export function codeDigits(raw: string, length = 6): string {
  return raw
    .replace(/[٠-٩۰-۹０-９]/g, (c) => {
      const n = c.charCodeAt(0);
      return String(n >= 0xff10 ? n - 0xff10 : n >= 0x06f0 ? n - 0x06f0 : n - 0x0660);
    })
    .replace(/\D/g, "")
    .slice(0, length);
}
