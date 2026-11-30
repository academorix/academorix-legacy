import {
  CHATWOOT_ATTRIBUTE_KEYS,
  pinnedChatwootOrigin,
  INTERCOM_ATTRIBUTE_KEYS,
  type ChatwootIdentity,
  type IntercomAttributeKey,
} from "@academorix/api";
import type { Persona } from "@academorix/domain";

/*
 * Support chat on mobile (spec 046, criterion 6.10): for Guardians only, after the Guardian's own
 * consent is recorded. Whether the platform offers the chat in the app at all is the SERVER's
 * answer: the operator setting `support.chat.mobile` is read only by the support service, which
 * says so through `GET /support/chat/identity` (`enabled`). There is no client-side copy of that
 * switch, so the app and the server cannot disagree.
 */

/** Whether the app may ask the server for the support chat. Pure — the caller supplies each input. */
export function mobileChatAllowed(input: {
  guardianConsent: boolean;
  persona: Persona | "guardian" | null;
}): boolean {
  const guardian = input.persona === "family" || input.persona === "guardian";
  return input.guardianConsent === true && guardian;
}

/*
 * The rest of the console's Messenger gate (`apps/academorix/console/src/functions/intercom-policy.ts`, criteria
 * 6.7–6.11), for the app. The native Intercom SDK is not wired yet (it needs a dev-client
 * rebuild); when it is, it boots only while `shouldLoadMobileChat` is true, with the JWT from
 * `intercomIdentity()` and `mobileChatAttributes` — nothing else.
 */

/** App routes showing special-category data (medical, pickup, incidents, concerns, access log). */
export const MOBILE_SENSITIVE_ROUTES = ["/medical", "/safety"] as const;

/** Whether an app pathname is (inside) a sensitive route. Segment-aware, like the console. */
export function isSensitiveMobileRoute(pathname: string): boolean {
  const clean = (pathname.split(/[?#]/)[0] || "/").replace(/\/+$/, "") || "/";
  return MOBILE_SENSITIVE_ROUTES.some((p) => clean === p || clean.startsWith(`${p}/`));
}

export interface MobileChatGateInput {
  guardianConsent: boolean;
  persona: Persona | "guardian" | null;
  /** The server's answer (`intercomIdentity().enabled`). */
  enabled: boolean;
  appId: string | null | undefined;
  intercomUserJwt: string | null | undefined;
  pathname: string;
  /** An Impersonation Session is active: never chat as someone else. */
  impersonating: boolean;
}

/** Whether the Messenger may be booted (or stay booted) right now. */
export function shouldLoadMobileChat(i: MobileChatGateInput): boolean {
  return (
    mobileChatAllowed(i) &&
    i.enabled === true &&
    !i.impersonating &&
    typeof i.appId === "string" &&
    /^[a-z0-9]{4,32}$/i.test(i.appId) &&
    typeof i.intercomUserJwt === "string" &&
    i.intercomUserJwt.length > 0 &&
    !isSensitiveMobileRoute(i.pathname)
  );
}

/** Only the allow-listed attribute keys with non-empty string values: no names, no free text. */
export function mobileChatAttributes(
  attributes: Readonly<Record<string, unknown>> | null | undefined,
): Partial<Record<IntercomAttributeKey, string>> {
  const out: Partial<Record<IntercomAttributeKey, string>> = {};
  for (const key of INTERCOM_ATTRIBUTE_KEYS) {
    const v = attributes?.[key];
    if (typeof v === "string" && v.length > 0) out[key] = v;
  }
  return out;
}

/*
 * Chatwoot on mobile (Figentra Desk at desk.figentra.com, self-hosted in the UAE): the same gate as the
 * Intercom Messenger (guardian + recorded consent + the server's answer, no impersonation,
 * no sensitive route), shown in `react-native-webview` (`src/app/help/chat.tsx`) that opens the
 * Chatwoot widget page on the PINNED origin only and hands it the server-signed identity — never
 * to another page. Nothing loads before the guardian opens "Chat with support".
 */

export interface MobileChatwootConfig {
  /** https origin, no trailing slash. */
  baseUrl: string;
  websiteToken: string;
}

const TOKEN = /^[A-Za-z0-9_-]{8,64}$/;

/**
 * The widget's inbox: EXPO_PUBLIC_CHATWOOT_BASE_URL / EXPO_PUBLIC_CHATWOOT_WEBSITE_TOKEN when both
 * are set (public build config, like Intercom's app id), else the server's settings. It must be
 * the inbox whose identity token the server signs with. Null when neither is usable.
 */
export function mobileChatwootConfig(
  env: { baseUrl?: string; websiteToken?: string },
  server: Pick<ChatwootIdentity, "baseUrl" | "websiteToken"> | null | undefined,
): MobileChatwootConfig | null {
  const pick = (baseUrl?: string, websiteToken?: string) => {
    // Only the pinned origin: the WebView hands this host the member's identity.
    const origin = pinnedChatwootOrigin(baseUrl);
    const token = websiteToken?.trim() ?? "";
    return origin && TOKEN.test(token) ? { baseUrl: origin, websiteToken: token } : null;
  };
  return pick(env.baseUrl, env.websiteToken) ?? pick(server?.baseUrl, server?.websiteToken);
}

export interface MobileChatwootGateInput {
  guardianConsent: boolean;
  persona: Persona | "guardian" | null;
  /** The server's answer (`supportChatIdentity()`): provider, enabled, identity. */
  provider: string | null | undefined;
  enabled: boolean;
  identity: ChatwootIdentity | null | undefined;
  config: MobileChatwootConfig | null;
  pathname: string;
  impersonating: boolean;
}

/** Whether the Chatwoot chat may open (or stay open) right now. */
export function shouldLoadMobileChatwoot(i: MobileChatwootGateInput): boolean {
  return (
    mobileChatAllowed(i) &&
    i.provider === "chatwoot" &&
    i.enabled === true &&
    !i.impersonating &&
    !!i.identity &&
    i.identity.identifier.length > 0 &&
    /^[0-9a-f]{64}$/.test(i.identity.identifierHash) &&
    i.config !== null &&
    !isSensitiveMobileRoute(i.pathname)
  );
}

/** The widget page on the Chatwoot server (opened in the WebView). */
export function chatwootWidgetUrl(config: MobileChatwootConfig, locale: string): string {
  const q = new URLSearchParams({ website_token: config.websiteToken, locale });
  return `${config.baseUrl}/widget?${q.toString()}`;
}

/** Only the allow-listed custom attributes with non-empty string values. */
export function mobileChatwootAttributes(
  attributes: Readonly<Record<string, unknown>> | null | undefined,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of CHATWOOT_ATTRIBUTE_KEYS) {
    const v = attributes?.[key];
    if (typeof v === "string" && v.length > 0) out[key] = v;
  }
  return out;
}

/** Display name from allow-listed attributes only (role · academy), never the person's name. */
export function mobileChatwootName(
  attributes: Readonly<Record<string, unknown>> | null | undefined,
) {
  const role = typeof attributes?.role === "string" ? attributes.role : "";
  const academy = typeof attributes?.academy_name === "string" ? attributes.academy_name : "";
  return [role, academy].filter(Boolean).join(" · ") || "Academorix member";
}

/**
 * The messages the widget page takes from its host (`chatwoot-widget:` + JSON), as one script
 * for `injectJavaScript`: the server-signed identity, the allow-listed attributes, the language
 * and the colour scheme. Every value is JSON-encoded, so nothing typed can break out of it.
 */
export function chatwootIdentityScript(
  identity: Pick<ChatwootIdentity, "identifier" | "identifierHash" | "attributes">,
  locale: string,
  dark: boolean,
  /** The pinned Chatwoot origin: the script does nothing on any other page. */
  origin: string,
): string {
  const messages = [
    {
      event: "set-user",
      identifier: identity.identifier,
      user: {
        identifier_hash: identity.identifierHash,
        name: mobileChatwootName(identity.attributes),
      },
    },
    {
      event: "set-custom-attributes",
      customAttributes: mobileChatwootAttributes(identity.attributes),
    },
    { event: "set-locale", locale },
    { event: "set-color-scheme", darkMode: dark ? "dark" : "light" },
  ];
  // Posted to the page's own origin only, and only when the page IS the Chatwoot widget.
  const target = JSON.stringify(origin);
  const lines = messages.map(
    (m) =>
      `window.postMessage(${JSON.stringify(`chatwoot-widget:${JSON.stringify(m)}`)}, ${target});`,
  );
  return `(function(){if(window.location.origin!==${target})return;${lines.join("")}})();true;`;
}

/**
 * What the WebView does with a navigation (pure): pages on the pinned Chatwoot origin load in it;
 * a link the person taps to anywhere else (`http(s)`, `mailto:`, `tel:`) opens outside the app
 * (the system browser / mail / phone); everything else, including other origins inside a frame,
 * is refused.
 */
export function chatwootNavigation(
  url: string,
  origin: string,
  isTopFrame: boolean,
): "load" | "external" | "block" {
  if (url === "about:blank") return "load";
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return "block";
  }
  if (parsed.origin === origin) return "load";
  if (!isTopFrame) return "block";
  return ["https:", "http:", "mailto:", "tel:"].includes(parsed.protocol) ? "external" : "block";
}

/** A message from the widget page: `{ event }` (with or without the `chatwoot-widget:` prefix). */
export function chatwootEvent(data: string): string | null {
  try {
    const parsed = JSON.parse(data.replace(/^chatwoot-widget:/, "")) as { event?: unknown };
    return typeof parsed.event === "string" ? parsed.event : null;
  } catch {
    return null;
  }
}

/**
 * When the chat sheet hands the identity to the widget (pure). The widget says "loaded" when it
 * can take it; a timer is the fallback for a widget that never says so. Only "loaded" confirms
 * it: a timer that fires before the page has loaded (a slow connection) injects a script that
 * does nothing there, so it must not stop the later "loaded" from identifying. `set-user` is
 * idempotent, so a second hand-over after a successful timer is harmless.
 */
export function chatwootIdentify(
  trigger: "loaded" | "timer",
  confirmed: boolean,
): { inject: boolean; confirmed: boolean } {
  if (confirmed) return { inject: false, confirmed: true };
  return { inject: true, confirmed: trigger === "loaded" };
}
