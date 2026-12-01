import type { ModuleKey } from "@academorix/api";
import type { Me, Persona } from "@academorix/domain";

import { PERSONAS } from "./persona.function";

/*
 * Where a notification tap or an incoming link lands (spec 050, 16.4–16.5).
 *
 * - A push carries `data.deepLink`, an in-app path ("/events/evt_…"). Anything else (an absolute
 *   URL, "//host", no url) opens the inbox, so a crafted payload can't send the app off-site.
 * - A route whose module is off here opens "Coming soon" instead (`hiddenModuleAt`).
 * - A link opened while signed out is remembered and resumed once sign-in completes.
 * - A push names its academy and persona (`notificationTarget`); a tap switches to them first
 *   when the member holds them, else opens the inbox (`planNotificationTap`, spec 054 10.2).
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

/** What a notification tap asks for: the path, and the academy and persona it belongs to. */
export interface NotificationTarget {
  path: string;
  /** The academy the push came from (`data.tenantId`); null = the active one. */
  tenantId: string | null;
  /** The persona whose screens the path opens (`data.persona`, else read off the path). */
  persona: Persona | null;
}

const PERSONA_ROOTS: readonly [string, Persona][] = (
  Object.entries(PERSONAS) as [Persona, (typeof PERSONAS)[Persona]][]
).map(([p, meta]) => [meta.root, p]);

const isPersona = (v: unknown): v is Persona =>
  typeof v === "string" && Object.prototype.hasOwnProperty.call(PERSONAS, v);

/** The persona whose tab set a path lives under (`/staff/expense/x` → staff), else null. */
export function personaOfPath(path: string): Persona | null {
  const p = path.split("?")[0] ?? path;
  return PERSONA_ROOTS.find(([root]) => p === root || p.startsWith(`${root}/`))?.[1] ?? null;
}

/**
 * A push payload as a target (spec 054 Requirement 10.2). The notifications service sends
 * `{ notificationId, deepLink, consoleLink, tenantId, persona }` — ids only. An unknown persona
 * or a malformed academy id is dropped (never trusted); the path follows `notificationPath`.
 */
export function notificationTarget(data: unknown): NotificationTarget {
  const d = data as
    | { deepLink?: unknown; url?: unknown; tenantId?: unknown; persona?: unknown }
    | null
    | undefined;
  const path = notificationPath(data);
  // A link that was refused (off-site, malformed) opens the inbox where the member already is:
  // nothing else the push says is followed.
  const asked = d?.deepLink ?? d?.url;
  if (asked !== undefined && asked !== null && asked !== path)
    return { path, tenantId: null, persona: null };
  const tenantId =
    typeof d?.tenantId === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(d.tenantId)
      ? d.tenantId
      : null;
  return { path, tenantId, persona: isPersona(d?.persona) ? d.persona : personaOfPath(path) };
}

/** What to do for a tap: switch academy and / or persona first (null = stay), then open `path`. */
export interface TapPlan {
  tenantId: string | null;
  persona: Persona | null;
  path: string;
}

const INBOX: TapPlan = { tenantId: null, persona: null, path: "/notifications" };

/**
 * Spec 054 Requirement 10.2 (row 15.12): a tap switches to the academy the push names when the
 * member belongs there (checked against `/identity/me`; the server checks again on the switch)
 * and to the persona that owns the screen when the member holds it there. Anything else opens
 * the inbox in the current academy, saying nothing about why (design: "push for an academy the
 * person left"). Persona is presentation; every read behind the path is re-checked server-side.
 */
export function planNotificationTap(
  target: NotificationTarget,
  me: Pick<Me, "activeTenantId" | "personas" | "memberships">,
  current: Persona | null,
): TapPlan {
  let tenantId: string | null = null;
  let personas = me.personas;
  if (target.tenantId && target.tenantId !== me.activeTenantId) {
    const membership = me.memberships.find((m) => m.tenant.id === target.tenantId);
    if (!membership) return INBOX;
    tenantId = membership.tenant.id;
    personas = membership.personas;
  }
  if (!target.persona) return { tenantId, persona: null, path: target.path };
  // "staff" is derived from grants for the ACADEMY ONE IS IN (the identity answer never stores it per
  // membership), so another academy's push for the staff persona cannot be checked here: switch first,
  // and the opener keeps the record only if the persona it lands in really is staff (else the inbox).
  const crossAcademyStaff = tenantId !== null && target.persona === "staff";
  if (!crossAcademyStaff && !personas.includes(target.persona)) return INBOX;
  const persona = tenantId !== null || target.persona !== current ? target.persona : null;
  return { tenantId, persona, path: target.path };
}

const PENDING_TAP_TTL_MS = 10 * 60_000;
let pendingTap: { target: NotificationTarget; at: number } | null = null;

/** A tap that arrived signed out: its academy and persona, applied once sign-in completes. */
export function rememberTap(target: NotificationTarget, now = Date.now()): void {
  pendingTap = { target, at: now };
}

/** The remembered tap, once (a stale one is dropped, like a pending link). */
export function takePendingTap(now = Date.now()): NotificationTarget | null {
  const kept = pendingTap && now - pendingTap.at <= PENDING_TAP_TTL_MS ? pendingTap.target : null;
  pendingTap = null;
  return kept;
}

export type RouteTarget = string | { pathname: "/coming-soon"; params: { module: ModuleKey } };

/** The href to open for `path`: the route itself, or "Coming soon" when its module is off. */
export function routeFor(path: string, hiddenAt: (path: string) => ModuleKey | null): RouteTarget {
  const hidden = hiddenAt(path.split("?")[0] ?? path);
  return hidden ? { pathname: "/coming-soon", params: { module: hidden } } : path;
}

/**
 * An incoming system URL as the router should open it (`+native-intent`): a route whose module is
 * off here goes straight to "Coming soon", so its screen never mounts (and asks the server) for
 * one render before the layout's redirect (review 2026-11-12, F9). Anything else is unchanged.
 */
export function systemPathFor(url: string, hiddenAt: (path: string) => ModuleKey | null): string {
  const path = appPathOf(url);
  if (!path) return url;
  const target = routeFor(path, hiddenAt);
  return typeof target === "string" ? url : `/coming-soon?module=${target.params.module}`;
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
  // A child's live session tracker: who collected them, and their pickup codes.
  "/safety/tracker",
  // The front-desk pickup release (staff desk tab): the child's name and the verified collector.
  "/staff/pickup",
  // Staff mode's Incidents tab (spec 054 D3), an incident opened from a staff push, and the
  // medical clearance screen (row 15.12).
  "/staff/incidents",
  "/staff/incident/",
  "/staff/clearance",
];

export function needsPrivacyCover(path: string, lockOn: boolean): boolean {
  return lockOn || PRIVATE_PREFIXES.some((pre) => path.startsWith(pre));
}

/**
 * Whether the app's content is kept out of the recent-apps snapshot right now (the Android side of
 * the privacy cover, `modules/privacy-screen`). Set while the screen is open, not when the app
 * leaves: Android snapshots before JS hears about it. Signed out, nothing is hidden.
 */
export function hideInRecents(path: string, signedIn: boolean, coverAll: boolean): boolean {
  return signedIn && needsPrivacyCover(path, coverAll);
}
