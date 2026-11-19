/*
 * The pure half of Apps (R1-72): what the store front, a category, "your apps" and the outside-app
 * approval show, derived only from what the server answered. No price, plan or featured list is
 * invented here: the catalogue has none yet, so none is shown. No React, so a node test imports it.
 */

export type AppCategory =
  | "payments"
  | "messaging"
  | "scheduling"
  | "performance"
  | "developer"
  | "finance";

/** The shelves, in the order the store front lists them. */
export const APP_CATEGORIES: readonly AppCategory[] = [
  "payments",
  "messaging",
  "scheduling",
  "performance",
  "developer",
  "finance",
];

/** `unknown` = the answer has not arrived or the caller may not read it: no chip. */
export type AppStatus = "connected" | "attention" | "off" | "soon" | "unknown";

export interface AppEntry {
  id: string;
  name: string;
  /** What it does, already a sentence in the person's language. */
  description: string;
  category: AppCategory;
  /** The capabilities this app provides (the domain's `unlocks`). */
  provides: readonly string[];
  status: AppStatus;
  /** Why it needs attention, already a sentence. */
  reason: string | null;
  /** Where it is connected or managed (its own config page); absent while it is only listed. */
  configHref?: string;
}

export const parseCategory = (raw: string | null | undefined): AppCategory | null =>
  APP_CATEGORIES.find((c) => c === raw) ?? null;

export interface Shelf {
  category: AppCategory;
  apps: readonly AppEntry[];
  /** Apps on this shelf that are connected or need attention. */
  inUse: number;
}

/** Only shelves that hold an app, in shelf order; apps keep the order they were given. */
export function shelves(apps: readonly AppEntry[]): Shelf[] {
  return APP_CATEGORIES.map((category) => {
    const list = apps.filter((a) => a.category === category);
    return { category, apps: list, inUse: list.filter(isInstalled).length };
  }).filter((s) => s.apps.length > 0);
}

export const isInstalled = (a: Pick<AppEntry, "status">): boolean =>
  a.status === "connected" || a.status === "attention";

/** Your apps: the ones in use, the ones that need attention first. */
export function yourApps(apps: readonly AppEntry[]): AppEntry[] {
  const used = apps.filter(isInstalled);
  return [
    ...used.filter((a) => a.status === "attention"),
    ...used.filter((a) => a.status !== "attention"),
  ];
}

/** Case-insensitive match on name, description or the capability words. */
export function matchApps(
  apps: readonly AppEntry[],
  q: string,
  words: (a: AppEntry) => string,
): AppEntry[] {
  const needle = q.trim().toLocaleLowerCase();
  if (!needle) return [...apps];
  return apps.filter((a) => `${a.name} ${words(a)}`.toLocaleLowerCase().includes(needle));
}

/**
 * Capabilities with providers: for each capability this app provides, the other apps that provide
 * it too (SMS: Unifonic and Twilio). Apps still "coming" are listed, marked by their status.
 */
export function capabilityProviders(
  app: Pick<AppEntry, "id" | "provides">,
  apps: readonly AppEntry[],
): { capability: string; others: readonly AppEntry[] }[] {
  return app.provides.map((capability) => ({
    capability,
    others: apps.filter((a) => a.id !== app.id && a.provides.includes(capability)),
  }));
}

/** What the card's one action is: connect an app that is off, manage one in use, nothing else. */
export type InstallAction = "connect" | "manage" | "none";

export function installAction(a: Pick<AppEntry, "status" | "configHref">): InstallAction {
  if (!a.configHref || a.status === "soon" || a.status === "unknown") return "none";
  return a.status === "off" ? "connect" : "manage";
}

/**
 * Capability unlock: a capability is unlocked while any app that provides it is connected (the
 * server's status answers, nothing recomputed). An app needing attention does not unlock it.
 */
export function capabilityUnlocked(capability: string, apps: readonly AppEntry[]): boolean {
  return apps.some((a) => a.status === "connected" && a.provides.includes(capability));
}

// --- outside-app approval -----------------------------------------------------------------

/** `?client=<id>&name=<name>` on the apps page: an outside app asking for access. */
export function parseConsentParams(
  search: string | URLSearchParams,
): { client: string; name: string | undefined } | null {
  const p = typeof search === "string" ? new URLSearchParams(search) : search;
  const client = p.get("client")?.trim();
  if (!client) return null;
  const name = p.get("name")?.trim();
  return { client, name: name ? name : undefined };
}

/** What a scope lets an outside app do with academy data. Unknown scopes are treated as both. */
export type ScopeAccess = "read" | "write";

const KNOWN: Readonly<Record<string, ScopeAccess>> = {
  "billing.read": "read",
  "bookings.with_confirmation": "write",
};

export const knownScope = (scope: string): boolean => scope in KNOWN;
export const scopeAccess = (scope: string): ScopeAccess =>
  KNOWN[scope] ?? (scope.endsWith(".read") ? "read" : "write");

/** Least access first: only read scopes start switched on. */
export function defaultScopes(scopes: readonly string[]): string[] {
  return scopes.filter((s) => scopeAccess(s) === "read");
}

export type GrantState = "active" | "expiring" | "expired";

export const EXPIRING_DAYS = 7;

export function grantState(g: { expiresAt: string }, nowMs: number): GrantState {
  const end = Date.parse(g.expiresAt);
  if (Number.isNaN(end) || end <= nowMs) return "expired";
  return end - nowMs <= EXPIRING_DAYS * 86_400_000 ? "expiring" : "active";
}

/** Live grants first (soonest to end first), expired ones last. */
export function sortGrants<G extends { expiresAt: string }>(
  grants: readonly G[],
  nowMs: number,
): G[] {
  const rank = (g: G) => (grantState(g, nowMs) === "expired" ? 1 : 0);
  return [...grants].sort(
    (a, b) => rank(a) - rank(b) || Date.parse(a.expiresAt) - Date.parse(b.expiresAt),
  );
}

/** The scopes to send: only ones the server offered, in the server's order. */
export function chosenScopes(offered: readonly string[], picked: ReadonlySet<string>): string[] {
  return offered.filter((s) => picked.has(s));
}
