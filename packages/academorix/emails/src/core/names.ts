/*
 * A person's name as an email may print it. An account made from an address alone (an invite
 * that was never given a name) carries the address's local part as its name
 * ("akouta66+oryxtest"); printing that reads as a mistake, and it shows part of an address to
 * someone else. Templates print a name only when it is one, and otherwise say who in words
 * ("Someone at <academy>") or greet without a name.
 */

/** Characters a name never has and an address's local part often does. */
const ADDRESS_MARK = /[@+_\d]/;
/** `first.last`: all lower case, joined by dots, no spaces. */
const DOTTED = /^[a-z]+(\.[a-z]+)+$/;

/**
 * Pure: the name to print, or null when there is none or it is an address (or the part of one
 * before the `@`). Pass `email` where the caller knows it, to catch a plain local part ("omar")
 * that no pattern can tell from a first name.
 */
export function personName(name: string | null | undefined, email?: string | null): string | null {
  const n = (name ?? "").trim();
  if (!n) return null;
  if (!/\s/.test(n) && (ADDRESS_MARK.test(n) || DOTTED.test(n))) return null;
  if (n.includes("@")) return null;
  const local = (email ?? "").trim().toLowerCase().split("@")[0];
  if (local && n.toLowerCase() === local) return null;
  return n;
}
