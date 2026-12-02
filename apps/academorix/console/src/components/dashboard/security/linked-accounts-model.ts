import { historyMethodKey } from "./account-changes-model";

/*
 * The linked sign-ins list on the account page (ACA-2852, `/account` on the sign-in host). The pure
 * parts, tested without React:
 *
 *   linkedMethodKey    a provider id from the identity service → the catalogue key of its name
 *                      (the sign-in history's words: Password, Google, Apple, UAE PASS)
 *   canUnlinkAccount   whether the row offers Unlink: never the password row (it is changed in
 *                      Sign-in & security) and never the last method; the server refuses the last
 *                      one too and has the final word
 *   accountsInOrder    password first, then the rest by when they were linked
 */

/** The minimum a list row needs from `identity.listLinkedAccounts()`. */
export interface LinkedAccountRow {
  id: string;
  provider: string;
  createdAt: string;
}

/** The identity service's id for the password method. */
export const PASSWORD_PROVIDER = "credential";

/** The sign-in history's word for a provider id (`credential` is the password, `uaepass` is UAE PASS). */
function methodWord(provider: string): string {
  if (provider === PASSWORD_PROVIDER) return "password";
  if (provider === "uaepass") return "uae_pass";
  return provider;
}

/** The catalogue key of a linked method's name (`other` for a provider with no word of its own). */
export function linkedMethodKey(provider: string): string {
  return historyMethodKey(methodWord(provider));
}

/** Whether the row shows an Unlink button: a linked provider, while another sign-in method remains. */
export function canUnlinkAccount(row: LinkedAccountRow, all: readonly LinkedAccountRow[]): boolean {
  return row.provider !== PASSWORD_PROVIDER && all.length > 1;
}

/** The password first, then the rest by the date they were linked (a bad date sorts last). */
export function accountsInOrder(all: readonly LinkedAccountRow[]): LinkedAccountRow[] {
  const time = (r: LinkedAccountRow) => {
    const n = Date.parse(r.createdAt);
    return Number.isNaN(n) ? Number.POSITIVE_INFINITY : n;
  };
  return [...all].sort((a, b) => {
    if (a.provider === PASSWORD_PROVIDER) return b.provider === PASSWORD_PROVIDER ? 0 : -1;
    if (b.provider === PASSWORD_PROVIDER) return 1;
    return time(a) - time(b);
  });
}
