import type { ModuleKey } from "@academorix/api";

/*
 * Where a notification tap or an incoming link lands (spec 050, 16.4–16.5).
 *
 * - A push carries `data.deepLink`, an in-app path ("/events/evt_…"). Anything else (an absolute
 *   URL, "//host", no url) opens the inbox, so a crafted payload can't send the app off-site.
 * - A route whose module is off here opens "Coming soon" instead (`hiddenModuleAt`).
 * - A link opened while signed out is remembered and resumed once sign-in completes.
 */

/** Paths that open without a session: never worth resuming. */
const PUBLIC_PREFIXES = [
  "/s/",
  "/join/",
  "/support/enter",
  "/welcome",
  "/magic-link",
  "/phone-sign-in",
  "/sign-in",
  "/forgot-password",
  "/coming-soon",
  "/no-access",
];

/**
 * An in-app path from a push payload's `data`, or the inbox when it names none we trust. The
 * notifications service sends `{ notificationId, deepLink }` (ids only, never a name); `url` is
 * the older field name.
 */
export function notificationPath(data: unknown): string {
  const d = data as { deepLink?: unknown; url?: unknown } | null | undefined;
  const url = d?.deepLink ?? d?.url;
  if (typeof url !== "string" || !url.startsWith("/") || url.startsWith("//"))
    return "/notifications";
  return url;
}

/** The per-role tab areas (`app/coach`, `app/family`, …), each behind its persona's guard. */
const ROLE_AREAS = ["coach", "family", "athlete", "staff"];
let memberPersonas: readonly string[] | null = null;

/** The signed-in member's personas (null signed out), so links can be checked outside React. */
export function setLinkPersonas(personas: readonly string[] | null): void {
  memberPersonas = personas;
}

/**
 * Whether `path` is another role's area. The stack's guard silently ignores such a navigation,
 * so a coach's tap on a family link did nothing (MOB-033); it opens `/no-access` instead.
 */
export function roleBlocked(path: string, personas = memberPersonas): boolean {
  const area = /^\/([a-z]+)(?:[/?#]|$)/.exec(path)?.[1];
  return !!personas && !!area && ROLE_AREAS.includes(area) && !personas.includes(area);
}

export type RouteTarget = string | { pathname: "/coming-soon"; params: { module: ModuleKey } };

/**
 * The href to open for `path`: the route itself, "Coming soon" when its module is off, or
 * "No access" when it is another role's area.
 */
export function routeFor(path: string, hiddenAt: (path: string) => ModuleKey | null): RouteTarget {
  if (roleBlocked(path)) return "/no-access";
  const hidden = hiddenAt(path.split("?")[0] ?? path);
  return hidden ? { pathname: "/coming-soon", params: { module: hidden } } : path;
}

/** Whether a path needs a session (and so is worth resuming after sign-in). */
export function needsSession(path: string): boolean {
  const p = path.split("?")[0] ?? path;
  return p !== "/" && p !== "" && !PUBLIC_PREFIXES.some((pre) => p.startsWith(pre));
}

const PENDING_TTL_MS = 10 * 60_000;
let pending: { path: string; at: number } | null = null;

/**
 * An incoming system URL as an in-app path: "https://academorix.com/events/x" and
 * "academorix://events/x" both give "/events/x"; a bare path passes through.
 */
export function appPathOf(url: string): string | null {
  if (url.startsWith("/")) return url.startsWith("//") ? null : url;
  const m = /^([a-z][a-z0-9+.-]*):\/\/([^/?#]*)([^#]*)/i.exec(url);
  if (!m) return null;
  const [, scheme = "", host = "", rest = ""] = m;
  if (/^https?$/i.test(scheme)) return rest.startsWith("/") ? rest : `/${rest}`;
  return `/${host}${rest}`.replace(/^\/+/, "/");
}

/** Remembers a link that needs a session; the latest one wins. */
export function rememberLink(url: string, now = Date.now()): void {
  const path = appPathOf(url);
  if (path && needsSession(path)) pending = { path, at: now };
}

/** The remembered link, if it is still fresh (a link from yesterday must not hijack a sign-in). */
export function peekPendingLink(now = Date.now()): string | null {
  if (pending && now - pending.at > PENDING_TTL_MS) pending = null;
  return pending?.path ?? null;
}

export function clearPendingLink(): void {
  pending = null;
}

/**
 * Screens hidden in the app switcher snapshot: medical, pickup, safeguarding and incidents.
 * Every screen is hidden when the biometric lock is on.
 */
const PRIVATE_PREFIXES = [
  "/medical",
  "/safety/medical",
  "/safety/pickup",
  "/safety/code",
  "/safety/verify",
  "/safety/incident",
  "/safety/report-incident",
  "/safety/concern",
  // The coach's session safety page: pickup verification, incidents and concerns.
  "/safety/session",
  // Staff mode's Incidents tab (spec 054 D3).
  "/staff/incidents",
];

export function needsPrivacyCover(path: string, lockOn: boolean): boolean {
  return lockOn || PRIVATE_PREFIXES.some((pre) => path.startsWith(pre));
}
