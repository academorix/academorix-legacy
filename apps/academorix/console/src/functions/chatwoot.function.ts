import { CHATWOOT_ATTRIBUTE_KEYS, type SupportChatIdentity } from "@academorix/api";
import { useEffect } from "react";

import {
  chatwootOrigin,
  chatwootScriptUrl,
  chatwootUser,
  pickChatwootAttributes,
  shouldLoadChatwoot,
  type ChatwootIdentityLike,
} from "./chatwoot-policy.function";

/*
 * The Chatwoot web widget for console staff (Figentra Desk at desk.figentra.com, self-hosted in the UAE).
 *
 *   - Loaded only while `shouldLoadChatwoot` holds (server says enabled, not a sensitive route, no
 *     impersonation). The SDK script is fetched from the Chatwoot server at run time, once.
 *   - The bubble stays hidden (`hideMessageBubble`) until the server-signed identity is set on
 *     `chatwoot:ready` (`setUser` with `identifier_hash`), then the allow-listed custom attributes
 *     and the console's language: nobody can start an anonymous conversation first.
 *   - Hidden and reset (Chatwoot forgets the contact on this browser) on a sensitive route, on
 *     impersonation and on sign-out (the shell unmounts, and console-session's `clear()` calls
 *     `resetChatwoot`).
 */

interface ChatwootApi {
  setUser(identifier: string, user: Record<string, string>): void;
  setCustomAttributes(attributes: Record<string, string>): void;
  setLocale(locale: string): void;
  toggleBubbleVisibility(state: "show" | "hide"): void;
  toggle(state?: "open" | "close"): void;
  reset(): void;
}

type ChatwootWindow = Window & {
  chatwootSettings?: Record<string, unknown>;
  chatwootSDK?: { run(config: { websiteToken: string; baseUrl: string }): void };
  $chatwoot?: ChatwootApi;
};

let loadedOrigin: string | null = null;
let ready = false;
let identified: string | null = null;
let pending: { identity: ChatwootIdentityLike; locale: string } | null = null;

function identify(identity: ChatwootIdentityLike, locale: string): void {
  const cw = (window as ChatwootWindow).$chatwoot;
  if (!cw) return;
  if (identified !== identity.identifierHash) {
    cw.setUser(identity.identifier, chatwootUser(identity));
    const attrs = pickChatwootAttributes(identity.attributes, CHATWOOT_ATTRIBUTE_KEYS);
    if (Object.keys(attrs).length > 0) cw.setCustomAttributes(attrs);
    cw.setLocale(locale);
    identified = identity.identifierHash;
  }
  // Only now, with the verified identity set.
  cw.toggleBubbleVisibility("show");
}

function onReady(): void {
  ready = true;
  if (pending) identify(pending.identity, pending.locale);
}

/** Load the SDK from the Chatwoot server and run it (once per origin). */
function load(identity: ChatwootIdentityLike, locale: string, rtl: boolean): void {
  const origin = chatwootOrigin(identity.baseUrl);
  if (!origin) return;
  pending = { identity, locale };
  if (loadedOrigin === origin) {
    if (ready) identify(identity, locale);
    return;
  }
  const w = window as ChatwootWindow;
  w.chatwootSettings = {
    // Shown by `identify` once the verified identity is set.
    hideMessageBubble: true,
    position: rtl ? "left" : "right",
    type: "standard",
    locale,
    darkMode: "auto",
  };
  window.addEventListener("chatwoot:ready", onReady);
  const s = document.createElement("script");
  s.async = true;
  s.defer = true;
  s.src = chatwootScriptUrl(origin);
  s.addEventListener("load", () =>
    w.chatwootSDK?.run({ websiteToken: identity.websiteToken, baseUrl: origin }),
  );
  document.head.appendChild(s);
  loadedOrigin = origin;
}

/** Hide the bubble and forget the contact on this browser. */
function shutdown(): void {
  pending = null;
  const cw = (window as ChatwootWindow).$chatwoot;
  if (!cw) return;
  cw.toggle("close");
  cw.toggleBubbleVisibility("hide");
  if (identified === null) return;
  cw.reset();
  identified = null;
}

/**
 * Sign-out (console-session `clear()`): forget the Chatwoot contact on this browser at once, so
 * the next person on this computer never sees the last one's conversation. A no-op when the
 * widget never loaded.
 */
export function resetChatwoot(): void {
  shutdown();
}

/** Mount once inside the signed-in shell (through `useSupportChat`). */
export function useChatwootWidget(input: {
  identity: SupportChatIdentity | null;
  pathname: string;
  impersonating: boolean;
  locale: string;
  rtl: boolean;
}): boolean {
  const { identity, pathname, impersonating, locale, rtl } = input;
  const allowed =
    identity !== null &&
    identity.provider === "chatwoot" &&
    shouldLoadChatwoot({
      enabled: identity.enabled,
      chatwoot: identity.chatwoot,
      pathname,
      impersonating,
      signedIn: true,
    });
  const chatwoot = allowed ? identity?.chatwoot : null;

  useEffect(() => {
    if (chatwoot) load(chatwoot, locale, rtl);
    else shutdown();
  }, [chatwoot, locale, rtl]);

  // Sign-out (the shell unmounts) ends the widget's session too.
  useEffect(() => () => shutdown(), []);

  return allowed;
}
