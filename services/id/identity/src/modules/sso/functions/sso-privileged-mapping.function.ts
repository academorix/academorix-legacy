/**
 * @file sso-privileged-mapping.function.ts
 * @description Purpose: which directory-group mappings a single sign-on save SETS or CHANGES that
 * give a role holding always-asked acts (CTO ruling 3 Dec, ACA-3565): saving one is the
 * always-asked `privilegedRole` act ("Confirm it's you" for the member saving it, and audited).
 * Applying a saved mapping when someone signs in, or through SCIM, asks nothing: only the save.
 * Boundary: pure (no Encore, no database); sso.action.ts reads the saved rows and asks the step-up.
 * Governing contract: services/platform/service-kit/step-up-policy.ts; Linear ACA-3565, ACA-4019,
 * ACA-4025, ACA-4029, ACA-4052.
 *
 *   ssoPrivilegedMappingChanges(saved, next)   ->  ["Heads"]   (the groups that now give admin anew)
 *   ssoTrustChanges(savedTrust, nextTrust)     ->  ["issuer"]  (what the connection now trusts anew)
 *   ssoPrivilegedSave(saved, next, trust)      ->  ["Heads"]   (asked when non-empty)
 *   ssoAdminGroups(saved)                      ->  ["Heads"]   (the connection is admin-mapped)
 *   ssoFirstAdminDirectory(saved, next, live)  ->  { verifiedDomains, revokeScimToken, memberships? } | null
 *   ssoAdminMappingDirectory(saved, next, live) -> the first save's list, or a later save's memberships | null
 *   ssoDirectoryConfirmed(need, sent)          ->  true when the save names exactly that
 *   ssoUnconfirmedMemberships(need, sent)      ->  the stored memberships the save drops
 *
 * - A connection whose saved mapping gives admin is admin-mapped (ACA-4019, CTO 3 Dec): minting or
 *   rotating its SCIM token and adding or verifying its domains decide who can land in an admin
 *   group (a directory token provisions people; a verified domain is whose addresses it trusts),
 *   so each is the same always-asked `privilegedRole` act for the member doing it. Switching SCIM
 *   off and removing a domain narrow who can land there and ask nothing.
 * - A save that FIRST makes a connection admin-mapped (no saved admin group, one in the save)
 *   inherits what was set up while nothing asked (ACA-4025, CTO 3 Dec): a live SCIM token is
 *   revoked with the save (never silently rotated; a new one comes only from the mint, which now
 *   asks), and the member saving names every verified domain and the token being revoked in that
 *   same save, the one their "Confirm it's you" proof covers. A save that names anything else is
 *   refused with the list to confirm (`identity_sso_confirm_directory`).
 * - That first save also inherits the directory memberships stored while nothing asked (ACA-4029,
 *   CTO 3 Dec): a token minted on the viewer-only connection may have put someone in a group this
 *   save makes admin. The list names every stored membership of those groups; the member keeps
 *   only the ones they name in the same save (same proof) and the rest are dropped with it, so no
 *   later directory update turns an unconfirmed membership into organization admin. Naming a
 *   membership that is not stored (a stale list) is refused with the current list.
 * - Every LATER save does the same for the groups it maps to admin anew (ACA-4052, CTO 3 Dec): a
 *   token from the viewer-only period may have put someone in a group nobody mapped then ("Board"),
 *   and a later save that maps that group to admin (`ssoPrivilegedMappingChanges`) would otherwise
 *   make them organization admin at the next directory write with nobody confirming it. The save
 *   lists the stored memberships of those groups (no domains, no token: the connection is already
 *   admin-mapped, its token was minted under "Confirm it's you"); the member keeps the ones they
 *   name and the rest are dropped with the save. A later save that maps nothing anew, or whose new
 *   admin groups hold no stored membership, lists nothing and is never refused for it.
 *
 * - An organization's groups give admin or viewer (never owner: parseGroupRoles refuses it). Admin
 *   is the organization's own `privilegedRole` (giving organization admin is always asked, ACA-3565
 *   f3), so a group mapped to admin is privileged; a viewer is not.
 * - A mapping is set or changed when its group had no mapping, had another role, or reached other
 *   academies. Removing one or narrowing a group to viewer asks nothing.
 * - An admin mapping is only as safe as what decides who is in its group: the provider (protocol;
 *   OIDC issuer, client id, client secret; SAML entity id, sign-in URL, certificate), the claim
 *   that carries the groups (the attribute map) and whether a sign-in may make an account (jit
 *   off to on). A save that keeps an admin mapping but changes any of those is the same act as
 *   setting the mapping anew, so every admin group in it counts (fix round 1, B1). A label change,
 *   the same certificate pasted again, or jit turned off asks nothing.
 * - Reach is compared by value: the academies in any order, "every academy" as null.
 */

/** One directory-group mapping as saved or as sent (the reach as stored, or as parsed). */
export interface SsoGroupMapping {
  group: string;
  role: string;
  reach: unknown;
}

/** The organization roles a directory group may give that hold always-asked acts. */
export const SSO_PRIVILEGED_ORG_ROLES: readonly string[] = ["admin"];

/** The reach as one comparable value: the sorted academies, or "all" for every academy. */
function reachKey(reach: unknown): string {
  let r: unknown = reach;
  if (typeof r === "string") {
    try {
      r = JSON.parse(r);
    } catch {
      return `raw:${r}`;
    }
  }
  const ids = r !== null && typeof r === "object" ? Reflect.get(r, "academyIds") : undefined;
  if (ids === null || ids === undefined) return "all";
  if (!Array.isArray(ids)) return `raw:${JSON.stringify(r)}`;
  return JSON.stringify(ids.map(String).sort());
}

/**
 * The groups whose mapping in `next` gives a privileged role and is new or changed against
 * `saved` (the connection's mapping before this save). Empty: the save asks nothing.
 */
export function ssoPrivilegedMappingChanges(
  saved: readonly SsoGroupMapping[],
  next: readonly SsoGroupMapping[],
): string[] {
  const before = new Map(saved.map((m) => [m.group, m]));
  return next
    .filter((m) => SSO_PRIVILEGED_ORG_ROLES.includes(m.role))
    .filter((m) => {
      const was = before.get(m.group);
      return !was || was.role !== m.role || reachKey(was.reach) !== reachKey(m.reach);
    })
    .map((m) => m.group);
}

/**
 * What a connection trusts to say who someone is and which groups they are in: the values as saved,
 * or as this save would write them. Never a secret: whether a new client secret was sent is
 * `secretReplaced` on `ssoTrustChanges`.
 */
export interface SsoTrust {
  protocol: string;
  issuer: string | null;
  clientId: string | null;
  entityId: string | null;
  signInUrl: string | null;
  /** The signing certificate's fingerprint (the saved one when no new certificate is sent). */
  certificateFingerprint: string | null;
  /** Which attribute or claim carries email, name and groups. */
  attributeMap: Readonly<Record<string, string>>;
  jit: boolean;
}

/**
 * The trust inputs this save changes against the saved connection (names only, never values).
 * `saved` null (the first save): everything is new, answered as ["connection"]. A client secret
 * sent with the save always counts (the sealed one cannot be compared); jit counts only off to on.
 */
export function ssoTrustChanges(
  saved: SsoTrust | null,
  next: SsoTrust,
  secretReplaced: boolean,
): string[] {
  if (!saved) return ["connection"];
  const out: string[] = [];
  const same = (k: keyof SsoTrust) => (saved[k] ?? null) === (next[k] ?? null);
  for (const k of [
    "protocol",
    "issuer",
    "clientId",
    "entityId",
    "signInUrl",
    "certificateFingerprint",
  ] as const)
    if (!same(k)) out.push(k);
  if (secretReplaced) out.push("clientSecret");
  const keys = new Set([...Object.keys(saved.attributeMap), ...Object.keys(next.attributeMap)]);
  if ([...keys].some((k) => saved.attributeMap[k] !== next.attributeMap[k]))
    out.push("attributeMap");
  if (!saved.jit && next.jit) out.push("jit");
  return out;
}

/**
 * The admin groups a save counts as set or changed: the new or changed admin mappings, or, when
 * the save changes what the connection trusts (`trustChanged` from `ssoTrustChanges`), every admin
 * group it keeps. Non-empty: the save is the always-asked `privilegedRole` act.
 */
export function ssoPrivilegedSave(
  saved: readonly SsoGroupMapping[],
  next: readonly SsoGroupMapping[],
  trustChanged: readonly string[],
): string[] {
  if (!trustChanged.length) return ssoPrivilegedMappingChanges(saved, next);
  return ssoAdminGroups(next);
}

/**
 * The groups a mapping maps to a privileged organization role (ACA-4019). Non-empty: the
 * connection is admin-mapped, and minting or rotating its SCIM token or adding or verifying one of
 * its domains is the always-asked `privilegedRole` act. An empty mapping, or viewers only, asks
 * nothing.
 */
export function ssoAdminGroups(mapping: readonly SsoGroupMapping[]): string[] {
  return mapping.filter((m) => SSO_PRIVILEGED_ORG_ROLES.includes(m.role)).map((m) => m.group);
}

/**
 * What a save that FIRST makes a connection admin-mapped must confirm (ACA-4025): every domain
 * verified while nothing asked (sorted, lower case) and whether a live SCIM token is revoked with
 * it. Sent back as it came, in the save's `confirmDirectory`. A written-out interface: it reaches
 * an Encore request and a refusal's details.
 */
export interface SsoDirectoryConfirmation {
  /** The connection's verified domains, sorted, lower case. */
  verifiedDomains: string[];
  /** true: a live SCIM token is revoked with the save (minted again only through the mint). */
  revokeScimToken: boolean;
  /**
   * The directory memberships stored in the groups this save makes admin (ACA-4029), by group then
   * user id; present only when there is one. In the save: the ones the member keeps (any subset;
   * an empty list drops them all). A membership not named is dropped with the save.
   */
  memberships?: SsoDirectoryMembership[];
}

/** One stored directory membership: a group and the user id the directory put in it. */
export interface SsoDirectoryMembership {
  group: string;
  userId: string;
}

/** What a connection has live now, read under the realm's lock (sso.action.ts). */
export interface SsoLiveDirectory {
  verifiedDomains: readonly string[];
  scimTokenLive: boolean;
  /** The stored directory memberships of the groups the save maps (ACA-4029). */
  memberships?: readonly SsoDirectoryMembership[];
}

/** A domain as the list compares it. */
const domainKey = (d: string) => d.trim().toLowerCase();

/** A membership as the list compares it: group and user id exactly as stored. */
const membershipKey = (m: SsoDirectoryMembership) => JSON.stringify([m.group, m.userId]);

/** The memberships a save sent, or null when the field is not a list of {group, userId}. */
function sentMemberships(sent: unknown): SsoDirectoryMembership[] | null {
  const list: unknown =
    sent !== null && typeof sent === "object" ? Reflect.get(sent, "memberships") : undefined;
  if (list === undefined) return [];
  if (!Array.isArray(list)) return null;
  const out: SsoDirectoryMembership[] = [];
  for (const m of list) {
    if (m === null || typeof m !== "object") return null;
    const group: unknown = Reflect.get(m, "group");
    const userId: unknown = Reflect.get(m, "userId");
    if (typeof group !== "string" || typeof userId !== "string") return null;
    out.push({ group, userId });
  }
  return out;
}

/** The stored memberships of `groups`, once each, sorted by group then user id. */
function storedMembershipsOf(
  groups: readonly string[],
  live: SsoLiveDirectory,
): SsoDirectoryMembership[] {
  const wanted = new Set(groups);
  const seen = new Map<string, SsoDirectoryMembership>();
  for (const m of live.memberships ?? [])
    if (wanted.has(m.group)) seen.set(membershipKey(m), { group: m.group, userId: m.userId });
  return [...seen.values()].sort((x, y) =>
    x.group === y.group ? (x.userId < y.userId ? -1 : 1) : x.group < y.group ? -1 : 1,
  );
}

/**
 * Null unless this save is the one that first makes the connection admin-mapped (no admin group
 * saved, one sent): then what it must confirm, even when that is nothing (no domain verified, no
 * token), so the caller knows the save is the first one and audits it.
 */
export function ssoFirstAdminDirectory(
  saved: readonly SsoGroupMapping[],
  next: readonly SsoGroupMapping[],
  live: SsoLiveDirectory,
): SsoDirectoryConfirmation | null {
  if (ssoAdminGroups(saved).length) return null;
  const admins = ssoAdminGroups(next);
  if (!admins.length) return null;
  const memberships = storedMembershipsOf(admins, live);
  return {
    verifiedDomains: [...new Set(live.verifiedDomains.map(domainKey))].sort(),
    revokeScimToken: live.scimTokenLive,
    ...(memberships.length ? { memberships } : {}),
  };
}

/**
 * What an organization save must confirm about the directory (ACA-4029, ACA-4052), for every save,
 * not only the first:
 * - the save that first makes the connection admin-mapped: `ssoFirstAdminDirectory` (domains, the
 *   token it revokes, the stored memberships of every admin group);
 * - a later save: the stored memberships of the groups `ssoPrivilegedMappingChanges` returns (the
 *   groups it maps to admin anew, or widens), with no domain and no token to confirm. Null when it
 *   maps nothing anew or those groups hold no stored membership: nothing to confirm.
 * `live.memberships` must cover those groups (the caller reads them for
 * `ssoPrivilegedMappingChanges(saved, next)`, which on a first save is every admin group sent).
 */
export function ssoAdminMappingDirectory(
  saved: readonly SsoGroupMapping[],
  next: readonly SsoGroupMapping[],
  live: SsoLiveDirectory,
): SsoDirectoryConfirmation | null {
  if (!ssoAdminGroups(saved).length) return ssoFirstAdminDirectory(saved, next, live);
  const changed = ssoPrivilegedMappingChanges(saved, next);
  if (!changed.length) return null;
  const memberships = storedMembershipsOf(changed, live);
  if (!memberships.length) return null;
  return { verifiedDomains: [], revokeScimToken: false, memberships };
}

/**
 * Whether the save's `confirmDirectory` names exactly what `need` lists: the same verified domains
 * (any order or case), the same answer on the token and, when memberships are listed, a
 * `memberships` list (the ones kept; empty keeps none) naming only listed ones (ACA-4029). Nothing
 * to confirm (no domain, no token, no membership) passes whatever was sent. Anything else (missing,
 * a domain short or extra, a membership not listed, a stale list) does not: the caller refuses
 * with the current list.
 */
export function ssoDirectoryConfirmed(need: SsoDirectoryConfirmation, sent: unknown): boolean {
  const listed = need.memberships ?? [];
  if (!need.verifiedDomains.length && !need.revokeScimToken && !listed.length) return true;
  if (sent === null || typeof sent !== "object") return false;
  if (Reflect.get(sent, "revokeScimToken") !== need.revokeScimToken) return false;
  const domains: unknown = Reflect.get(sent, "verifiedDomains");
  if (!Array.isArray(domains) || !domains.every((d) => typeof d === "string")) return false;
  const got = [...new Set(domains.map(domainKey))].sort();
  if (
    got.length !== need.verifiedDomains.length ||
    !got.every((d, i) => d === need.verifiedDomains[i])
  )
    return false;
  // A list was handed out: the save answers it (the field is required, empty keeps none).
  if (listed.length && !Array.isArray(Reflect.get(sent, "memberships"))) return false;
  const kept = sentMemberships(sent);
  if (!kept) return false;
  const known = new Set(listed.map(membershipKey));
  return kept.every((m) => known.has(membershipKey(m)));
}

/**
 * The listed memberships the save did not name (ACA-4029): dropped with the save. Call it only
 * after `ssoDirectoryConfirmed` passed.
 */
export function ssoUnconfirmedMemberships(
  need: SsoDirectoryConfirmation,
  sent: unknown,
): SsoDirectoryMembership[] {
  const kept = new Set((sentMemberships(sent) ?? []).map(membershipKey));
  return (need.memberships ?? []).filter((m) => !kept.has(membershipKey(m)));
}
