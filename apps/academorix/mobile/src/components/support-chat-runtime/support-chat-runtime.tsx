import type { IntercomIdentity } from "@academorix/api";
import { useEffect, useRef } from "react";
import { Platform } from "react-native";

import { mobileChatAttributes } from "../../functions/support-chat.function";
import { useMobileSupportChat } from "../../hooks/use-support-chat";

/*
 * The native Intercom Messenger runtime (spec 046, criterion 6.10, row 4.15). Nothing here
 * touches the SDK unless `useMobileSupportChat().load` is true (the server's answer + guardian + the member's
 * recorded consent + identity, no impersonation, no sensitive route). The SDK module is imported
 * lazily so no Intercom code is even loaded before that. The moment `load` turns false the
 * session is logged out and the Messenger hidden.
 *
 * Keys come from EXPO_PUBLIC_INTERCOM_IOS_API_KEY / EXPO_PUBLIC_INTERCOM_ANDROID_API_KEY (set
 * by a human in the EAS environment); the app id is the one the server returns with the identity.
 */

/** The slice of the SDK the runtime uses; the real module satisfies it, a test passes a fake. */
export interface IntercomDriver {
  initialize(apiKey: string, appId: string): Promise<unknown>;
  setUserJwt(jwt: string): Promise<unknown>;
  login(userId: string | null): Promise<unknown>;
  updateUser(customAttributes: Record<string, string>): Promise<unknown>;
  logout(): Promise<unknown>;
  hide(): Promise<unknown>;
  present(): Promise<unknown>;
}

/** The Intercom `user_id` claim of the server-signed JWT (only to pick the login form). */
export function jwtUserId(jwt: string): string | null {
  try {
    const part = jwt.split(".")[1];
    if (!part) return null;
    const b64 = part.replace(/-/g, "+").replace(/_/g, "/");
    const json = JSON.parse(globalThis.atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4)));
    return typeof json.user_id === "string" && json.user_id ? json.user_id : null;
  } catch {
    return null;
  }
}

let driverPromise: Promise<IntercomDriver> | null = null;

/** Lazy-loads the SDK on first use. */
export function nativeIntercomDriver(): Promise<IntercomDriver> {
  driverPromise ??= import("@intercom/intercom-react-native").then(({ default: Intercom }) => ({
    initialize: (apiKey, appId) => Intercom.initialize(apiKey, appId),
    setUserJwt: (jwt) => Intercom.setUserJwt(jwt),
    login: (userId) =>
      userId ? Intercom.loginUserWithUserAttributes({ userId }) : Intercom.loginUnidentifiedUser(),
    updateUser: (customAttributes) => Intercom.updateUser({ customAttributes }),
    logout: () => Intercom.logout(),
    hide: () => Intercom.hideIntercom(),
    present: () => Intercom.present(),
  }));
  return driverPromise;
}

/**
 * The platform's Intercom API key, or null while a human has not set it. Null too unless the build
 * carries all three keys: only then is the SDK linked (react-native.config.js, ACA-2375), so the
 * lazy import above is never reached in a build without it. Each key is read by name because Expo
 * inlines `process.env.EXPO_PUBLIC_*` only on direct access.
 */
export function intercomApiKey(): string | null {
  const ios = process.env.EXPO_PUBLIC_INTERCOM_IOS_API_KEY?.trim();
  const android = process.env.EXPO_PUBLIC_INTERCOM_ANDROID_API_KEY?.trim();
  const appId = process.env.EXPO_PUBLIC_INTERCOM_APP_ID?.trim();
  if (!ios || !android || !appId) return null;
  return Platform.OS === "ios" ? ios : android;
}

/**
 * One Messenger session's bookkeeping. Calls are serialised through `chain` so a quick
 * on/off/on never interleaves; `booted` is the JWT the SDK is currently logged in with.
 */
export interface IntercomRuntimeState {
  booted: string | null;
  initialized: boolean;
  chain: Promise<unknown>;
}

export const newRuntimeState = (): IntercomRuntimeState => ({
  booted: null,
  initialized: false,
  chain: Promise.resolve(),
});

/** Boot (load true, everything present) or tear down (anything else) the Messenger. */
export function syncIntercom(
  state: IntercomRuntimeState,
  input: { load: boolean; identity: IntercomIdentity | null; apiKey: string | null },
  getDriver: () => Promise<IntercomDriver> = nativeIntercomDriver,
): Promise<unknown> {
  const { load, identity, apiKey } = input;
  const run = async () => {
    if (load && identity && identity.appId && identity.intercomUserJwt && apiKey) {
      // The same identity is already booted: nothing to do.
      if (state.booted === identity.intercomUserJwt) return;
      const d = await getDriver();
      if (!state.initialized) {
        await d.initialize(apiKey, identity.appId);
        state.initialized = true;
      }
      await d.setUserJwt(identity.intercomUserJwt);
      await d.login(jwtUserId(identity.intercomUserJwt));
      const attrs = mobileChatAttributes(identity.attributes);
      if (Object.keys(attrs).length > 0) await d.updateUser(attrs as Record<string, string>);
      state.booted = identity.intercomUserJwt;
      return;
    }
    // Not allowed: log out only if something is booted, and load no SDK otherwise.
    if (state.booted === null) return;
    const d = await getDriver();
    state.booted = null;
    await d.hide();
    await d.logout();
  };
  // Failures never reach the UI (chat is optional); the next change retries.
  state.chain = state.chain.then(run).catch(() => undefined);
  return state.chain;
}

/** Mounted once in the root layout: keeps the Messenger in step with the gate. */
export function SupportChatRuntime(): null {
  const chat = useMobileSupportChat();
  // Only the Intercom provider boots a native SDK; Chatwoot opens its own screen (app/help/chat).
  const load = chat.load && chat.provider === "intercom";
  const identity = chat.identity;
  const state = useRef<IntercomRuntimeState>(newRuntimeState());
  const jwt = identity?.intercomUserJwt ?? null;

  useEffect(() => {
    void syncIntercom(state.current, { load, identity, apiKey: intercomApiKey() });
    // `identity` is read through `jwt`: a fresh token re-logs in, an unchanged one does not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load, jwt]);

  // Unmount (sign-out, tree teardown): same logout.
  useEffect(() => {
    const s = state.current;
    return () => {
      void syncIntercom(s, { load: false, identity: null, apiKey: null });
    };
  }, []);

  return null;
}

/** Opens the Messenger (the guardian's "Chat with support" row). */
export async function presentSupportChat(): Promise<void> {
  const d = await nativeIntercomDriver();
  await d.present();
}
