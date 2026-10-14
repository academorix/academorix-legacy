import { createBetterAuthIdentityClient } from "../better-auth/client";
import type { IdentityClient, TokenStore } from "../core/client";

/*
 * @academorix/identity/web — the console (browser).
 *
 * Live: Better Auth over the HttpOnly session cookie; the page never holds a token.
 * Fixture: the demo token in localStorage so a reload keeps you signed in (the in-memory
 * fixture data itself resets on reload, which is expected).
 */

export function createWebIdentityClient(opts: {
  baseURL: string;
  apiBaseURL?: string;
  fetch?: typeof fetch;
}): IdentityClient {
  return createBetterAuthIdentityClient(opts); // no `bearer` → cookie sessions
}

/** localStorage-backed token store for the fixture session. Tolerates blocked storage. */
export function localStorageTokenStore(key: string): TokenStore {
  return {
    async get() {
      try {
        return window.localStorage.getItem(key);
      } catch {
        return null;
      }
    },
    async set(token) {
      try {
        window.localStorage.setItem(key, token);
      } catch {
        /* private mode / blocked storage — the session just won't survive a reload */
      }
    },
    async clear() {
      try {
        window.localStorage.removeItem(key);
      } catch {
        /* blocked storage */
      }
    },
  };
}
