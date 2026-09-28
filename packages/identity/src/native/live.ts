import { createBetterAuthIdentityClient } from "../better-auth/client";
import type { IdentityClient, TokenStore } from "../core/client";

/*
 * @academorix/identity/native/live — Better Auth for the Expo app, bearer tokens in secure
 * storage (`secureTokenStore` from "@academorix/identity/native"). Kept out of the native entry
 * so the fixture build never pulls better-auth into Metro's bundle.
 */
export function createNativeIdentityClient(opts: {
  baseURL: string;
  apiBaseURL?: string;
  fetch?: typeof fetch;
  storage: TokenStore;
}): IdentityClient {
  return createBetterAuthIdentityClient({
    baseURL: opts.baseURL,
    ...(opts.apiBaseURL ? { apiBaseURL: opts.apiBaseURL } : {}),
    ...(opts.fetch ? { fetch: opts.fetch } : {}),
    bearer: opts.storage,
  });
}
