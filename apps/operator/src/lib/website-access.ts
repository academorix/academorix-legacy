/*
 * "Ask <name> for access" on the Website pages an operator without the capability reaches: the
 * mail that goes to a roster administrator. The words come from the catalogue (the page passes
 * them); this file only builds the address.
 */

export const accessMailto = (email: string, subject: string, body: string): string =>
  `mailto:${email.trim()}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
