import { INTERCOM_ATTRIBUTE_KEYS, type IntercomIdentity } from "@academorix/api";
import { useIntercomIdentity, useSupportSession } from "@academorix/api/react";
import { useEffect } from "react";
import { useLocation } from "react-router";

import { useI18n } from "./i18n";
import {
  intercomBootSettings,
  isIntercomAppId,
  isSensitiveRoute,
  shouldLoadIntercom,
} from "./intercom-policy";
import { SUPPORT_SESSION_AT_LOAD } from "./support-session";

/*
 * The Intercom Messenger for console staff (spec 046, criteria 6.7–6.11). One of the two chat
 * providers (`support.chat.provider`); it stays working but loads only while the provider is
 * "intercom" (Chatwoot is chatwoot.ts).
 *
 *   - Loaded only when the server says chat is on for this staff member
 *     (`intercomIdentity().enabled` — the tenant setting, the app id and the identity secret
 *     all decide there) and the current route is not sensitive (`SENSITIVE_ROUTES`).
 *   - Booted with app id, JWT identity verification (`intercom_user_jwt`); `api_base` follows
 *     the workspace's data region.
 *   - Shut down (and hidden) when navigating onto a sensitive route, on sign-out (the shell
 *     unmounts) and whenever an Impersonation Session is active.
 */

type IntercomFn = ((command: string, ...args: unknown[]) => void) & {
  q?: unknown[][];
  c?: (args: unknown[]) => void;
};
type IntercomWindow = Window & { Intercom?: IntercomFn };

let loadedAppId: string | null = null;
let booted = false;

/** The standard Messenger snippet: a queueing stub, then the widget script (once per app id). */
function load(appId: string): void {
  if (!isIntercomAppId(appId)) return;
  const w = window as IntercomWindow;
  if (loadedAppId === appId && typeof w.Intercom === "function") return;
  if (typeof w.Intercom !== "function") {
    const stub: IntercomFn = (...args: unknown[]) => stub.c?.(args);
    stub.q = [];
    stub.c = (args) => stub.q!.push(args);
    w.Intercom = stub;
  }
  const s = document.createElement("script");
  s.async = true;
  s.src = `https://widget.intercom.io/widget/${encodeURIComponent(appId)}`;
  document.head.appendChild(s);
  loadedAppId = appId;
}

function shutdown(): void {
  const w = window as IntercomWindow;
  if (!booted || typeof w.Intercom !== "function") return;
  w.Intercom("hide");
  w.Intercom("shutdown");
  booted = false;
}

function boot(identity: IntercomIdentity): void {
  const w = window as IntercomWindow;
  if (!identity.appId) return;
  load(identity.appId);
  if (typeof w.Intercom !== "function") return;
  const settings = intercomBootSettings(identity, INTERCOM_ATTRIBUTE_KEYS);
  if (booted) w.Intercom("update", settings);
  else w.Intercom("boot", settings);
  booted = true;
}

/**
 * Mounted once inside the signed-in shell through `useSupportChat` (support-chat.ts). `active` is
 * true only while the platform's chat provider is Intercom (`support.chat.provider`); otherwise
 * no identity is asked for and nothing loads. Returns the identity answer (the help panel shows
 * the chat privacy line from it).
 */
export function useIntercomMessenger(active: boolean): IntercomIdentity | null {
  const { locale } = useI18n();
  const { pathname } = useLocation();
  const session = useSupportSession();
  const impersonating = SUPPORT_SESSION_AT_LOAD || Boolean(session.data?.actingFor);
  // Never even ask for an identity while acting for someone, or on a sensitive route.
  const sensitive = isSensitiveRoute(pathname);
  const identity = useIntercomIdentity(locale, {
    enabled: active && !impersonating && !sensitive,
  });
  const data = (active ? identity.data : null) ?? null;

  const allowed =
    data !== null &&
    shouldLoadIntercom({
      enabled: data.enabled,
      appId: data.appId,
      intercomUserJwt: data.intercomUserJwt,
      pathname,
      impersonating,
      signedIn: true,
    });

  useEffect(() => {
    if (allowed && data) boot(data);
    else shutdown();
  }, [allowed, data]);

  // Sign-out (the shell unmounts) ends the Messenger's session too.
  useEffect(() => () => shutdown(), []);

  return impersonating ? null : data;
}
