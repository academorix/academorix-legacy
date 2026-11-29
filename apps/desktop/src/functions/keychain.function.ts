// Academorix file contract:
// Purpose: the session token and the "to be ended" marker in the OS keychain (via @napi-rs/keyring), never on disk.
// Boundary: over an injected entry factory (main passes AsyncEntry); no file, no log, no value ever leaves except to the caller.
// Runtime: Electron main process.
// Governing contract: ADR 0013 rule 4; AGENTS.md PII row "Desktop app on the device"; README "The auth seam".

import { ENDING_ACCOUNT, MAX_TOKEN_LENGTH, TOKEN_ACCOUNT } from "../constants/keychain.constant.ts";
import { hasControlOrBackslash } from "./classify-link.function.ts";

/** The part of @napi-rs/keyring's AsyncEntry this module uses. */
export interface SecretEntry {
  getPassword(): Promise<string | null>;
  setPassword(password: string): Promise<void>;
  deleteCredential(): Promise<boolean>;
}

export type EntryFactory = (service: string, account: string) => SecretEntry;

export interface SessionKeychain {
  token: {
    /** The token, or null when there is none or the keychain can't be read (locked, denied). */
    get(): Promise<string | null>;
    set(token: string): Promise<void>;
  };
  ending: {
    /** The marker is "1" (false when it can't be read: the settle's view, which must never loop). */
    get(): Promise<boolean>;
    set(on: boolean): Promise<void>;
    /**
     * The fail-closed view the token port uses: true unless the marker is surely absent or cleared (no entry, or the
     * cleared value). A marker that can't be read counts as held.
     */
    held(): Promise<boolean>;
    /**
     * A fresh sign-in's clear: deletes the marker; when the keychain refuses the delete, overwrites it with the cleared
     * value so the new token stays readable. Throws only when the keychain refuses both.
     */
    unmark(): Promise<void>;
  };
  /** Forgets the token and the marker together. */
  clear(): Promise<void>;
}

/** The marker's value while a session is to be ended. */
export const ENDING_SET = "1";
/** The value a fresh sign-in leaves when the keychain keeps the marker entry (it refused the delete). */
export const ENDING_CLEARED = "0";

/** A value that can be a session token: a non-empty printable string under the cap. */
export const isTokenShaped = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length > 0 &&
  value.length <= MAX_TOKEN_LENGTH &&
  !hasControlOrBackslash(value) &&
  value.trim() === value;

export function sessionKeychain(service: string, entry: EntryFactory): SessionKeychain {
  const token = entry(service, TOKEN_ACCOUNT);
  const ending = entry(service, ENDING_ACCOUNT);
  const forget = async (e: SecretEntry) => {
    await e.deleteCredential();
  };
  return {
    token: {
      get: async () => {
        try {
          const v = await token.getPassword();
          return isTokenShaped(v) ? v : null;
        } catch {
          return null;
        }
      },
      set: async (value) => {
        if (!isTokenShaped(value)) throw new Error("not a session token");
        await token.setPassword(value);
      },
    },
    ending: {
      get: async () => {
        try {
          return (await ending.getPassword()) === ENDING_SET;
        } catch {
          return false;
        }
      },
      set: async (on) => {
        if (on) await ending.setPassword(ENDING_SET);
        else await forget(ending);
      },
      held: async () => {
        try {
          const v = await ending.getPassword();
          return v !== null && v !== ENDING_CLEARED;
        } catch {
          return true;
        }
      },
      unmark: async () => {
        try {
          await forget(ending);
          return;
        } catch {
          // The keychain kept the entry: overwrite its value below, so the new token is readable.
        }
        await ending.setPassword(ENDING_CLEARED);
      },
    },
    clear: async () => {
      await forget(token);
      await forget(ending);
    },
  };
}
