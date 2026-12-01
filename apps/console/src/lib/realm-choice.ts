import { cleanHostname } from "@academorix/domain";

/*
 * "Choose where to go" (board AuthRealmStates E, CTO 28 Nov 2026): after a sign-in on the platform
 * host, a person who holds places of more than one kind (an academy and an authority, an academy
 * and an organization) picks where to go; each opens on its own address and they are never mixed.
 * Pure, so every rule is tested without a browser (realm-choice.test.ts). The places come from the
 * server (`GET /me/realms`: only the caller's own); nothing here decides access.
 */

export type RealmPlaceKind = "academy" | "organization" | "authority";

/** A place as the chooser draws it (the server's `MyRealm`). */
export interface RealmPlace {
  kind: RealmPlaceKind;
  id: string;
  name: string;
  names: Readonly<Record<string, string>> | null;
  role: string;
  host: string | null;
  logoUrl: string | null;
}

/**
 * Whether to ask: two places or more, and not all academies (several academies alone keep the
 * console's own academy switcher, as before).
 */
export function shouldChooseRealm(places: readonly RealmPlace[]): boolean {
  return places.length >= 2 && places.some((p) => p.kind !== "academy");
}

/** Where a place opens: its own address over https, or null when it has none yet. */
export function realmOpenUrl(place: Pick<RealmPlace, "host">): string | null {
  const host = cleanHostname(place.host);
  return host ? `https://${host}/` : null;
}

/** The place picked first: the remembered one when it is still listed and can open, else the first that can. */
export function preferredRealm(
  places: readonly RealmPlace[],
  remembered: string | null,
): string | null {
  const open = places.filter((p) => realmOpenUrl(p) !== null);
  return (open.find((p) => p.id === remembered) ?? open[0])?.id ?? null;
}

/** The place's name in the reader's language: an authority's own, else its English name. */
export function realmName(place: Pick<RealmPlace, "name" | "names">, locale: string): string {
  const base = locale.split("-")[0] ?? locale;
  return place.names?.[locale] ?? place.names?.[base] ?? place.name;
}

const ACADEMY_ROLE_KEYS: Readonly<Record<string, string>> = {
  coach: "console.shell.role.coach",
  staff: "mobile.safety.rollCall.role.staff",
  family: "console.people360.role.guardian",
  athlete: "console.people360.role.athlete",
};

const ORGANIZATION_ROLE_KEYS: Readonly<Record<string, string>> = {
  owner: "console.settings.organization.role.owner",
  admin: "console.settings.organization.role.admin",
  viewer: "console.settings.organization.role.viewer",
};

/** The catalogue key of the person's role word in a place (a generic "Member" when unknown). */
export function realmRoleKey(place: Pick<RealmPlace, "kind" | "role">): string {
  if (place.kind === "academy") return ACADEMY_ROLE_KEYS[place.role] ?? "auth.realm.choose.member";
  if (place.kind === "organization")
    return ORGANIZATION_ROLE_KEYS[place.role] ?? "auth.realm.choose.member";
  return /^[a-z_]{1,40}$/.test(place.role)
    ? `auth.realm.choose.authorityRole.${place.role}`
    : "auth.realm.choose.member";
}

/** This device's "Open this one first next time" (a per-viewer convenience; storage may be blocked). */
export const REALM_CHOICE_KEY = "academorix.console.realmChoice";

export function readRealmChoice(storage: Pick<Storage, "getItem"> | null): string | null {
  try {
    const v = storage?.getItem(REALM_CHOICE_KEY) ?? null;
    return v && /^[a-z]{3}_[A-Za-z0-9]{1,64}$/.test(v) ? v : null;
  } catch {
    return null;
  }
}

export function writeRealmChoice(
  storage: Pick<Storage, "setItem" | "removeItem"> | null,
  id: string | null,
): void {
  try {
    if (id) storage?.setItem(REALM_CHOICE_KEY, id);
    else storage?.removeItem(REALM_CHOICE_KEY);
  } catch {
    /* storage blocked: nothing is remembered */
  }
}

/**
 * Where a finished platform sign-in lands: the chooser for the plain console start (`/`) on the
 * platform's own sign-in (no academy or realm host asked for), else where it was going.
 */
export function landingAfterSignIn(
  next: string,
  opts: { platform: boolean; workspaceHint: string | null },
): string {
  return next === "/" && opts.platform && !opts.workspaceHint ? "/realms" : next;
}
