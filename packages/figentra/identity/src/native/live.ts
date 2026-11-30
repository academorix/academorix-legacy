import { createBetterAuthIdentityClient, type NativePasskeyCeremony } from "../better-auth/client";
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
  /** The platform passkey API (the app passes react-native-passkey's `Passkey.create`). */
  nativePasskey?: NativePasskeyCeremony;
  /** The platform passkey assertion (the app passes react-native-passkey's `Passkey.get`). */
  nativePasskeyGet?: NativePasskeyCeremony;
  /** ACA-2770: this device's trusted-device token in secure storage (`secureTokenStore`). */
  trustedDevice?: TokenStore;
}): IdentityClient {
  return createBetterAuthIdentityClient({
    baseURL: opts.baseURL,
    ...(opts.apiBaseURL ? { apiBaseURL: opts.apiBaseURL } : {}),
    ...(opts.fetch ? { fetch: opts.fetch } : {}),
    bearer: opts.storage,
    ...(opts.nativePasskey ? { nativePasskey: opts.nativePasskey } : {}),
    ...(opts.nativePasskeyGet ? { nativePasskeyGet: opts.nativePasskeyGet } : {}),
    ...(opts.trustedDevice ? { trustedDevice: opts.trustedDevice } : {}),
  });
}
