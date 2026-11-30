import type { Id, ScopeNode, Tenant, TenantScopeConfig } from "@academorix/domain";
import { ACADEMORIX_SCOPE_PRESETS } from "@academorix/domain";

import type { DemoAccount } from "./demo-accounts";
import { buildDemoWorld, type DemoWorld } from "./demo-world";

/*
 * The App Store review academy — the ONE fictional academy production may hold
 * (services/platform/service-kit/seed/policy.ts `reviewSeedAllowed`; owner request 2026-10-04).
 *
 * A small slice of the demo world (./demo-world.ts), so it reuses the same fixed-seed builders
 * and is identical on every run: three teams (U10 Boys, U12 Girls, the swim squad), two athletes a
 * team with their guardians and memberships, the three coaches and this week's sessions.
 * tenancy/review-run.ts loads it through the owners' endpoints exactly like the demo world and
 * then adds attendance history, payments, documents to sign and pickup people.
 *
 * Two sign-in accounts (password = identity's `DemoAccountPassword` secret, never logged or
 * returned): the guardian of Adam and Layla, and Daniel, a coach. Every other person in it has
 * an address under `review.example.com` (reserved; never mailed — notifications/channels.ts).
 * Seed-local ids (`usr_sara`, `tea_u10` …) are mapped to real ids by the seed, as for the demo
 * world, so nothing here collides with the demo academies in staging.
 */

export const REVIEW_TENANT = {
  /** Workspace slug AND the root node's ltree label (same string, so grants on it agree). */
  slug: "review",
  name: "Academorix Demo Academy",
  accountName: "Academorix Demo (App Store review)",
} as const;

/** The review academy's sign-in accounts (apps/academorix/docs/src/internal/standards/demo-accounts.md). */
export const REVIEW_ACCOUNTS: readonly DemoAccount[] = [
  {
    email: "review@academorix.com",
    name: "Sara Al Mansoori",
    description: "Guardian of Adam (U10 Boys) and Layla (swim squad) · the mobile app",
    personas: ["family"],
  },
  {
    email: "review-coach@academorix.com",
    name: "Daniel Costa",
    description: "Coach · U12 Girls (head), U10 Boys (assistant) · the mobile app",
    personas: ["coach"],
    consoleRole: "coach",
  },
];

const REVIEW_EMAILS = new Set(REVIEW_ACCOUNTS.map((a) => a.email.toLowerCase()));

/** Whether `email` is one of the review academy's two sign-in accounts. */
export function isReviewAccountEmail(email: string): boolean {
  return REVIEW_EMAILS.has(email.trim().toLowerCase());
}

/** The mail domain of everyone else in the review academy (a subdomain of a reserved domain). */
export const REVIEW_MAIL_DOMAIN = "review.example.com";

const KEPT_TEAMS = new Set(["tea_u10", "tea_u12g", "tea_swim"]);
/**
 * Athletes per team, the demo families' children always included — two, so every screen has a
 * teammate while the run stays small on production's one 512 MiB instance (2026-10-25).
 */
const PER_TEAM = 2;
const FAMILY = new Set(["ath_adam", "ath_layla", "ath_zain"]);
const ELITE_ROOT = "elite";

const rePath = (path: string) =>
  path === ELITE_ROOT
    ? REVIEW_TENANT.slug
    : path.startsWith(`${ELITE_ROOT}.`)
      ? `${REVIEW_TENANT.slug}${path.slice(ELITE_ROOT.length)}`
      : path;

/** The review academy (see the header). Pure and deterministic for a given `now`. */
export function buildReviewWorld(now: Date = new Date()): DemoWorld {
  const demo = buildDemoWorld(now);

  const teams = demo.teams
    .filter((t) => KEPT_TEAMS.has(t.id))
    .map((t) => ({ ...t, scopePath: rePath(t.scopePath) }));
  const teamIds = new Set(teams.map((t) => t.id));

  // Athletes: the families' children, then the first generated ones, PER_TEAM per team.
  const perTeam = new Map<string, number>();
  const athleteIds = new Set<string>();
  const open = demo.enrollments.filter((e) => e.endedOn === null && teamIds.has(e.teamId));
  for (const e of [
    ...open.filter((x) => FAMILY.has(x.athleteId)),
    ...open.filter((x) => !FAMILY.has(x.athleteId)),
  ]) {
    const n = perTeam.get(e.teamId) ?? 0;
    if (n >= PER_TEAM) continue;
    perTeam.set(e.teamId, n + 1);
    athleteIds.add(e.athleteId);
  }
  const athletes = demo.athletes
    .filter((a) => athleteIds.has(a.id))
    // No Academorix ID link: the review academy never touches the cross-academy registry.
    .map((a) => ({ ...a, personId: null }));
  const enrollments = demo.enrollments.filter((e) => athleteIds.has(e.athleteId));
  const guardians = demo.guardians.filter((g) => athleteIds.has(g.athleteId));
  const memberships = demo.memberships
    .filter((m) => athleteIds.has(m.athleteId))
    // The review guardian pays for both of her children (Layla's is Khalid's in the demo world).
    .map((m) =>
      m.athleteId === "ath_layla" ? { ...m, payerUserId: "usr_sara" as Id<"user"> } : m,
    );

  const assignments = demo.assignments.filter((a) => teamIds.has(a.teamId));
  const staff = demo.staff.filter((s) => assignments.some((a) => a.staffId === s.id));
  const athleteLogins = new Map(
    [...demo.athleteLogins].filter(([, athleteId]) => athleteIds.has(athleteId)),
  );
  const userIds = new Set<string>([
    ...guardians.map((g) => g.userId),
    ...staff.map((s) => s.userId).filter((u): u is Id<"user"> => !!u),
    ...athleteLogins.keys(),
  ]);
  const signIn = new Map(REVIEW_ACCOUNTS.map((a) => [a.name, a.email]));
  const users = demo.users
    .filter((u) => userIds.has(u.id))
    .map((u) => ({
      ...u,
      email:
        signIn.get(`${u.firstName} ${u.lastName}`) ??
        `${u.email.split("@")[0]}@${REVIEW_MAIL_DOMAIN}`,
    }));

  // The scope tree: the root, then only the nodes on the way to a kept team.
  const keptScopeIds = new Set<string>();
  const byId = new Map(demo.scopes.map((s) => [s.id, s]));
  for (const t of demo.teams.filter((x) => teamIds.has(x.id))) {
    let node = byId.get(t.scopeId);
    while (node) {
      keptScopeIds.add(node.id);
      node = node.parentId ? byId.get(node.parentId) : undefined;
    }
  }
  const scopes: ScopeNode[] = demo.scopes
    .filter((s) => keptScopeIds.has(s.id))
    .map((s) => ({
      ...s,
      path: rePath(s.path),
      name: s.parentId === null ? REVIEW_TENANT.name : s.name,
    }));
  const branches = demo.branches.filter((b) => keptScopeIds.has(b.scopeId));
  const seasons = demo.seasons.filter((s) => keptScopeIds.has(s.organizationScopeId));
  const seasonIds = new Set(seasons.map((s) => s.id));
  const windows = demo.windows.filter(
    (w) => seasonIds.has(w.seasonId) && (w.scope.kind !== "team" || teamIds.has(w.scope.teamId)),
  );
  const ageRules = demo.ageRules.filter((r) => seasonIds.has(r.seasonId));
  const events = demo.events.filter((e) => teamIds.has(e.teamId));
  const plans = demo.plans.filter((p) => p.teamId === null || teamIds.has(p.teamId));

  const personas = new Map(
    [...demo.personas].filter(([userId]) => userIds.has(userId)).map(([k, v]) => [k, [...v]]),
  );
  const consoleRoles = new Map([...demo.consoleRoles].filter(([userId]) => userIds.has(userId)));

  const tenant: Tenant = {
    ...demo.tenant,
    id: "ten_review",
    accountId: "acc_review",
    slug: REVIEW_TENANT.slug,
    name: REVIEW_TENANT.name,
    sports: demo.tenant.sports.map((s) => ({
      ...s,
      enabled: s.sportKey === "football" || s.sportKey === "swimming",
    })),
  };
  const scopeConfig: TenantScopeConfig = { enabled: ACADEMORIX_SCOPE_PRESETS.chain.enabled };

  return {
    tenant,
    scopes,
    branches,
    seasons,
    windows,
    ageRules,
    users,
    staff,
    athletes,
    guardians,
    teams,
    assignments,
    enrollments,
    events,
    plans,
    memberships,
    demoAccounts: REVIEW_ACCOUNTS,
    personas,
    consoleRoles,
    consoleScopes: new Map(),
    athleteLogins,
    tenancy: {
      accounts: [{ id: "acc_review", name: REVIEW_TENANT.accountName, tenantIds: [tenant.id] }],
      tenants: [tenant],
      people: [],
      trees: new Map([[tenant.id, scopes]]),
      scopeConfigs: new Map([[tenant.id, scopeConfig]]),
      memberships: [],
      // No online payments: the review academy never routes a payment to Stripe.
      flags: new Map([[tenant.id, { multiBranch: true, aiPreview: false, onlinePayments: false }]]),
    },
  };
}
