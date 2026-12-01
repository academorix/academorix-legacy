/**
 * Organizations above academies, Stripe-style (LAUNCH-PLAN "Organizations and academies",
 * owner-approved 2026-09-30). An organization is the `accounts` row (`acc_…`); its academies are
 * the tenants (`ten_…`) that carry its id; business entities are already shared across them.
 *
 * Not to be confused with `Organization` in `tenancy.ts` — a sub-brand scope node INSIDE one
 * academy's tree. This module is the layer ABOVE academies.
 *
 *   owner   everything: academies, members (any role), rename, move an academy in or out.
 *           Reaches every academy of the organization (owner role in each).
 *   admin   creates academies, renames, manages viewers. Reaches every academy or chosen ones
 *           (admin role in each).
 *   viewer  reads the organization home (the roll-up) for the academies in reach (viewer role
 *           in each).
 *
 * The organization role is LAYERED on per-academy grants: holding it gives the matching iam role
 * on each academy's root, tagged with the organization, and taking it away revokes exactly those
 * grants. Grants an academy gave directly are never touched. RLS stays per academy.
 */

export type OrgRole = "owner" | "admin" | "viewer";

export const ORG_ROLES: readonly OrgRole[] = ["owner", "admin", "viewer"];

/** Lower = more senior. */
export const ORG_ROLE_RANK: Readonly<Record<OrgRole, number>> = { owner: 0, admin: 1, viewer: 2 };

export const isOrgRole = (v: unknown): v is OrgRole =>
  typeof v === "string" && (ORG_ROLES as readonly string[]).includes(v);

export type OrgAction =
  /** See the organization in the switcher and its home (the roll-up). */
  | "view"
  /** Create an academy inside the organization. */
  | "create_academy"
  /** Rename the organization. */
  | "rename"
  /** Add, change or remove members (further narrowed by `memberChangeProblem`). */
  | "manage_members"
  /** Move one of its academies to another organization, or receive one. */
  | "move_academy"
  /** The count of safeguarding concerns raised lately (a number, never a case). */
  | "view_safeguarding_count"
  /**
   * Connect and manage the organization's single sign-on: the connection, its email domains, the
   * group-to-role mapping, sign-in tests, directory sync and the security events. An admin holds it
   * only when they reach every academy (`orgMayTake`): it decides how everyone in every academy
   * signs in.
   */
  | "manage_sso"
  /** Turn on directory sync (SCIM) and mint its bearer token: owners only. */
  | "mint_scim_token"
  /**
   * Set the organization's AI ceiling over its academies (ACA-2744): which channels, roles,
   * generated tools, approval mode, morning brief and transcript days an academy may choose at
   * most. An admin holds it only when they reach every academy: it bounds every academy.
   */
  | "manage_ai_policy";

const ACTIONS: Readonly<Record<OrgAction, readonly OrgRole[]>> = {
  view: ["owner", "admin", "viewer"],
  create_academy: ["owner", "admin"],
  rename: ["owner", "admin"],
  manage_members: ["owner", "admin"],
  move_academy: ["owner"],
  view_safeguarding_count: ["owner", "admin"],
  manage_sso: ["owner", "admin"],
  mint_scim_token: ["owner"],
  manage_ai_policy: ["owner", "admin"],
};

/** The actions that reach the whole organization: an admin holds them only with every academy. */
const WHOLE_ORGANIZATION: ReadonlySet<OrgAction> = new Set<OrgAction>([
  "manage_sso",
  "mint_scim_token",
  "manage_ai_policy",
]);

export const isOrgAction = (v: unknown): v is OrgAction =>
  typeof v === "string" && Object.hasOwn(ACTIONS, v);

/** Whether an organization role may take an action. `null` (no organization role) may nothing. */
export function orgCan(role: OrgRole | null | undefined, action: OrgAction): boolean {
  return !!role && ACTIONS[action].includes(role);
}

/**
 * Whether an organization member (role AND reach) may take an action: `orgCan`, and for an action
 * that reaches the whole organization (single sign-on) an admin must reach every academy
 * (`academyIds === null`). `null` (no membership) may nothing. The organization guard asks this.
 */
export function orgMayTake(member: OrgReach | null | undefined, action: OrgAction): boolean {
  if (!member || !orgCan(member.role, action)) return false;
  if (!WHOLE_ORGANIZATION.has(action) || member.role === "owner") return true;
  return member.academyIds === null;
}

/** A directory group's organization role, as single sign-on and SCIM give it. */
export interface GroupRoleGrant {
  role: OrgRole;
  /** Chosen academies (`ten_…`); null = every academy. */
  academyIds: readonly string[] | null;
}

/**
 * Why a group-to-role mapping is refused for the member who saves it, or null when it is allowed:
 * a group never gives more than the saver holds. Never an owner (single sign-on makes no owner);
 * never a role above the saver's own; never an academy outside the saver's reach (`reach`: the
 * academies of the organization the saver reaches, `academiesInReach`), and "every academy" only
 * from a saver who reaches every academy.
 */
export function groupRoleProblem(
  saver: OrgReach,
  reach: readonly string[],
  group: GroupRoleGrant,
): string | null {
  if (group.role === "owner") return "a directory group can't make an owner";
  if (ORG_ROLE_RANK[group.role] < ORG_ROLE_RANK[saver.role])
    return "a directory group can't give a role above your own";
  const wholeOrganization = saver.role === "owner" || saver.academyIds === null;
  if (group.academyIds === null)
    return wholeOrganization
      ? null
      : "a directory group can give every academy only when you reach every academy";
  const mine = new Set(reach);
  if (group.academyIds.some((id) => !mine.has(id)))
    return "a directory group can give only academies of this organization that you reach";
  return null;
}

/** The iam role an organization role materialises as on each academy root. Same key. */
export const orgIamRole = (role: OrgRole): OrgRole => role;

export interface OrgReach {
  role: OrgRole;
  /** Chosen academies (`ten_…`); null = every academy, including ones created later. */
  academyIds: readonly string[] | null;
}

/** The academies an organization member reaches, in the order of `all`. Owners reach all. */
export function academiesInReach(member: OrgReach, all: readonly string[]): string[] {
  if (member.role === "owner" || member.academyIds === null) return [...all];
  const chosen = new Set(member.academyIds);
  return all.filter((id) => chosen.has(id));
}

/** Validate a reach before it is stored: owners always reach every academy. */
export function reachProblem(reach: OrgReach, all: readonly string[]): string | null {
  if (reach.role === "owner" && reach.academyIds !== null)
    return "an owner reaches every academy of the organization";
  if (reach.academyIds === null) return null;
  if (reach.academyIds.length === 0) return "choose at least one academy, or all of them";
  const known = new Set(all);
  if (reach.academyIds.some((id) => !known.has(id)))
    return "an academy you chose is not in this organization";
  return null;
}

export interface MemberChange {
  /** The role of whoever asks. */
  actor: OrgRole;
  /** Whether the actor is changing their own membership. */
  self: boolean;
  /** The member's role today; null = adding a new member. */
  current: OrgRole | null;
  /** The role after the change; null = removing the member. */
  next: OrgRole | null;
  /** How many owners the organization has today. */
  owners: number;
}

/**
 * Why a membership change is refused, or null when it is allowed.
 *
 *   - anyone may leave (remove themselves), except the last owner;
 *   - the owner role is never given by an add or a change: it moves only through an ownership
 *     transfer the new owner accepts (ACA-2774, ownership-transfer.ts);
 *   - an owner may add, change or remove anyone, but never leave the organization ownerless;
 *   - an admin manages viewers only (add a viewer, remove a viewer) — never promotes;
 *   - a viewer manages nobody.
 */
export function memberChangeProblem(c: MemberChange): string | null {
  const losesOwner = c.current === "owner" && c.next !== "owner";
  if (losesOwner && c.owners <= 1)
    return "an organization needs at least one owner — make someone else owner first";
  if (c.next === "owner" && c.current !== "owner")
    return "the owner role moves only through an ownership transfer: offer it to an admin";
  if (c.self && c.next === null) return null;
  if (c.actor === "owner") return null;
  if (c.actor === "admin") {
    const fine = (r: OrgRole | null) => r === null || r === "viewer";
    if (fine(c.current) && fine(c.next) && !(c.current === null && c.next === null)) return null;
    return "only an owner can give or change the owner and admin roles";
  }
  return "you can't manage the members of this organization";
}

// --- the organization home (roll-up) ---------------------------------------------------------

/** One academy's figures in the organization home. Money is integer minor units. */
export interface AcademyRollup {
  tenantId: string;
  /** The academy's reporting currency (ISO 4217): every amount below is in it. */
  currency: string;
  /** Athletes with an open enrolment. */
  activeAthletes: number;
  /** Open invoices past their due date. */
  overdueInvoices: number;
  overdueMinor: number;
  /** Payments collected in the last 30 days. */
  collected30dMinor: number;
  /**
   * Safeguarding concerns raised in the last 30 days (a count of `concern_raised` alerts only —
   * never a case, a child or a detail); null when the reader may not see it.
   */
  safeguardingConcerns30d: number | null;
}

export interface CurrencyTotal {
  currency: string;
  overdueMinor: number;
  collected30dMinor: number;
}

export interface RollupTotals {
  academies: number;
  activeAthletes: number;
  overdueInvoices: number;
  /** null when no academy in the roll-up shows the count to this reader. */
  safeguardingConcerns30d: number | null;
  /** Money is never summed across currencies: one line per currency, sorted by code. */
  money: CurrencyTotal[];
}

/** Totals across academies: counts add up; money adds up per currency only. */
export function rollupTotals(rows: readonly AcademyRollup[]): RollupTotals {
  const money = new Map<string, CurrencyTotal>();
  let safeguarding: number | null = null;
  for (const r of rows) {
    const m = money.get(r.currency) ?? {
      currency: r.currency,
      overdueMinor: 0,
      collected30dMinor: 0,
    };
    m.overdueMinor += r.overdueMinor;
    m.collected30dMinor += r.collected30dMinor;
    money.set(r.currency, m);
    if (r.safeguardingConcerns30d !== null)
      safeguarding = (safeguarding ?? 0) + r.safeguardingConcerns30d;
  }
  return {
    academies: rows.length,
    activeAthletes: rows.reduce((n, r) => n + r.activeAthletes, 0),
    overdueInvoices: rows.reduce((n, r) => n + r.overdueInvoices, 0),
    safeguardingConcerns30d: safeguarding,
    money: [...money.values()].sort((a, b) => a.currency.localeCompare(b.currency)),
  };
}

/** A stored roll-up is refreshed when an event marked it dirty, or after this long regardless. */
export const ROLLUP_MAX_AGE_MS = 60 * 60 * 1000;

export function rollupStale(
  row: { dirty: boolean; refreshedAt: Date | null },
  now: Date = new Date(),
): boolean {
  return (
    row.dirty || !row.refreshedAt || now.getTime() - row.refreshedAt.getTime() > ROLLUP_MAX_AGE_MS
  );
}
