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
  ending: { get(): Promise<boolean>; set(on: boolean): Promise<void> };
  /** Forgets the token and the marker together. */
  clear(): Promise<void>;
}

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
          return (await ending.getPassword()) === "1";
        } catch {
          return false;
        }
      },
      set: async (on) => {
        if (on) await ending.setPassword("1");
        else await forget(ending);
      },
    },
    clear: async () => {
      await forget(token);
      await forget(ending);
    },
  };
}
