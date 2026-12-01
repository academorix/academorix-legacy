import type { SocialProvider } from "@academorix/identity";
import * as AppleAuthentication from "expo-apple-authentication";
import * as Crypto from "expo-crypto";
import { Platform, TurboModuleRegistry } from "react-native";

import { APP_ENV } from "./config.function";

/*
 * Native social sign-in (apps/academorix/help/src/internal/adr/0009): the provider's own sheet returns an ID token, which
 * identity verifies (Better Auth `signIn.social({ idToken })`) — no browser round trip, no
 * client secret on the device. Implicit sign-up is off on the server: an Apple / Google account
 * that isn't linked to an Academorix account is refused, never created.
 *
 *   Apple   expo-apple-authentication (iOS only; App Store guideline 4.8 whenever Google is
 *           offered). A random nonce is hashed into the request; the raw one goes to the server.
 *   Google  @react-native-google-signin/google-signin. The token is minted for the WEB client id
 *           (the server's audience); iOS also needs its own client id + URL scheme (owner step).
 *
 * A cancelled sheet resolves `null` — the screen stays quiet.
 */

export interface SocialToken {
  provider: Extract<SocialProvider, "apple" | "google">;
  idToken: { token: string; nonce?: string };
}

/** Public OAuth client ids (not secrets). The web ids match services/platform/service-kit/env-config.ts. */
const GOOGLE_WEB_CLIENT_ID: Record<string, string> = {
  production: "526761810384-n0pho34v4bt5habgumkv4ddak6elek49.apps.googleusercontent.com",
  staging: "689451457252-jhves0lc8uu512jfdtf73n1lck1iq1ul.apps.googleusercontent.com",
};

export const googleConfig = {
  webClientId: process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID ?? GOOGLE_WEB_CLIENT_ID[APP_ENV] ?? "",
  iosClientId: process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID ?? "",
};

/** The binary has the Google module and this build has the ids it needs on this platform. */
export function googleAvailable(): boolean {
  if (!googleConfig.webClientId) return false;
  if (Platform.OS === "ios" && !googleConfig.iosClientId) return false;
  if (Platform.OS !== "ios" && Platform.OS !== "android") return false;
  try {
    return TurboModuleRegistry.get("RNGoogleSignin") != null;
  } catch {
    return false;
  }
}

export async function appleAvailable(): Promise<boolean> {
  if (Platform.OS !== "ios") return false;
  try {
    return await AppleAuthentication.isAvailableAsync();
  } catch {
    return false;
  }
}

const isCancel = (e: unknown, codes: readonly string[]) =>
  typeof e === "object" && e !== null && codes.includes(String((e as { code?: unknown }).code));

export async function appleIdToken(): Promise<SocialToken | null> {
  const nonce = Crypto.randomUUID();
  const hashed = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, nonce);
  try {
    const c = await AppleAuthentication.signInAsync({
      requestedScopes: [
        AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
        AppleAuthentication.AppleAuthenticationScope.EMAIL,
      ],
      nonce: hashed,
    });
    if (!c.identityToken) throw new Error("Apple returned no identity token");
    return { provider: "apple", idToken: { token: c.identityToken, nonce } };
  } catch (e) {
    if (isCancel(e, ["ERR_REQUEST_CANCELED", "ERR_CANCELED"])) return null;
    throw e;
  }
}

let configured = false;

export async function googleIdToken(): Promise<SocialToken | null> {
  // Loaded on demand: the module throws at import in a binary built before it was added.
  const g = await import("@react-native-google-signin/google-signin");
  if (!configured) {
    g.GoogleSignin.configure({
      webClientId: googleConfig.webClientId,
      ...(googleConfig.iosClientId ? { iosClientId: googleConfig.iosClientId } : {}),
    });
    configured = true;
  }
  try {
    if (Platform.OS === "android")
      await g.GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
    const r = await g.GoogleSignin.signIn();
    if (r.type === "cancelled") return null;
    if (!r.data.idToken) throw new Error("Google returned no ID token");
    // The app keeps no Google session of its own: Academorix's session is the one that counts.
    void g.GoogleSignin.signOut().catch(() => undefined);
    return { provider: "google", idToken: { token: r.data.idToken } };
  } catch (e) {
    if (isCancel(e, [g.statusCodes.SIGN_IN_CANCELLED, g.statusCodes.IN_PROGRESS].map(String)))
      return null;
    throw e;
  }
}
