import { ACADEMORIX_ROLES, fromDomainRole, isTeamScopedConsoleRole } from "@academorix/iam";
import { fromPublicId, newPublicId, toPublicId, withGlobal, withTenant } from "@academorix/db";
import { ACADEMORIX_SCOPE_PRESETS } from "@academorix/domain";
import { appMeta } from "encore.dev";
import { api, APIError } from "encore.dev/api";
import { info, warn } from "encore.dev/log";
import { iam, identity, people } from "~encore/clients";

import { DEMO_ACCOUNTS, DEMO_DSL_USER_IDS } from "#lib/seed/demo-accounts";
import { buildDemoWorld, type DemoWorld } from "#lib/seed/demo-world";
import type { WebsiteSeedResult } from "#lib/seed/site-seed";
import { openDevSeedHere } from "../../../../service-kit/seed/open-dev-seed";
import {
  openDevSeedAllowed,
  reviewSeedAllowed,
  seedAllowed,
  type SeedKind,
} from "#lib/seed/policy";
import type { AuthData } from "#lib/auth-data";
import { authAs, grant } from "#lib/synthetic-auth";
import { ScopeRow, TenantRow } from "../entities/entities";
import { provisionTenant } from "../../modules/tenancy/actions/internal.action";
import { getOrm } from "../orm";
import {
  alreadyDone,
  LAST_WORLD_PART,
  seedDemoWorld,
  type DemoWorldPart,
  type DemoWorldResult,
} from "./dev-seed-world.seeder";
import { seedDemoOrganization, type OrganizationSeedResult } from "./dev-seed-organization.seeder";
import { seedDemoWebsite } from "./dev-seed-website.seeder";
import { seedLocalOperator } from "../../modules/tenancy/services/local-operator.service";
import { publishScope } from "../../modules/tenancy/services/tree.service";
import { coded } from "#lib/errors";

/*
 * Seed data, gated by the seed policy (services/platform/service-kit/seed/policy.ts) against Encore's environment:
 *
 * `seedDemoTenancy` — loads the demo world's tenancy part (services/platform/service-kit/seed/demo-world.ts:
 * Elite Sports Academy + Ace Tennis Club, their scope trees, the demo accounts, memberships and
 * grants, then Elite's records) through the services' own code paths. Run by:
 *   - `POST /dev/seed` — open, for local tooling; a local run only (`openDevSeedHere`, the one
 *     guard of the four open tenancy seeds), not_found anywhere else — staging included;
 *   - the demo-world run (tenancy/demo-run.ts), behind the key-protected `POST /ops/seed-demo`
 *     in staging (owner decision 2026-10-04).
 *
 * `seedTestAcademy` — private (not exposed): one empty, clearly labelled academy for testing in
 * staging, created only when an operator calls it explicitly (Encore's API explorer). Never
 * in production.
 *
 * Demo passwords are never stored in the repo. The sign-in accounts (DEMO_ACCOUNTS) get an
 * email + password credential from identity.ensureDemoAccount: locally the password passed in
 * the request (the seed script reads ACADEMORIX_DEMO_PASSWORD from your shell) or none (sign in
 * with a magic link / `POST /dev/sign-in`); in staging identity's own `DemoAccountPassword`
 * secret, so the value never leaves identity. Other demo-world people (generated guardians at
 * example.com) are passwordless.
 *
 * Each demo academy then gets its website from the backend (./dev-seed-website.ts): its website
 * groups, coaches with approved photos, pictures, news, a test widget key and the published site,
 * through the owners' endpoints. It runs on every seed (it changes nothing when all is there), so
 * a database seeded before the websites existed gets them on the next run.
 *
 * Every tenant the seed creates carries the flag `demoWorld: true` — with its slug, the marker
 * `POST /ops/reset-demo` uses to find what it may wipe.
 */

/** The flag that marks a tenant the demo seed created (tenants.flags.demoWorld). */
export const DEMO_WORLD_FLAG = "demoWorld";

/**
 * Set once every step of a demo academy ran without an error (tenants.flags.demoSeeded). A
 * re-run leaves a finished academy alone and RESUMES one without it — a run that died mid-way
 * (the staging instance was replaced mid-seed, 2026-10-18 / 2026-10-21) — re-applying every step
 * against what is already there: missing nodes, memberships, grants and records are added,
 * nothing is duplicated (state checks, not the per-instance idempotency cache).
 */
export const DEMO_SEEDED_FLAG = "demoSeeded";

/**
 * Whether a tenant row is one the demo seed created: it carries the demo flag. Local
 * databases (a local run) seeded before the flag existed are recognised by slug alone.
 */
export function isDemoTenantRow(row: { flags: Record<string, boolean> | null }): boolean {
  return row.flags?.[DEMO_WORLD_FLAG] === true || openDevSeedAllowed(appMeta().environment);
}

/** Refuses (as not_found) a seed this environment must never load. */
function assertSeedAllowed(kind: SeedKind): void {
  if (!seedAllowed(appMeta().environment, kind))
    throw coded.notFound("tenancy_not_found", "not found");
}

interface SeedRequest {
  demoPassword?: string;
}

export interface SeedResult {
  tenants: { slug: string; tenantId: string; created: boolean; nodes: number }[];
  users: { email: string; userId: string }[];
  grants: number;
  /** Sign-in accounts that got an email + password credential on this run. */
  passwordAccounts: number;
  /** The demo world loaded through the services (first run of Elite only). */
  world: DemoWorldResult | null;
  /** Each academy's website step (platform/service-kit/seed/site-seed.ts). */
  websites: WebsiteSeedResult[];
  /** The demo organisation and its website hub (dev-seed-organization.ts), after the websites. */
  organization?: OrganizationSeedResult;
}

export const seed = api(
  // Public only because of the local-dev guard (openDevSeedHere): the local seed script calls it;
  // every deployed environment answers not_found (staging seeds only through the key-protected
  // POST /ops/seed-demo; CTO ruling 28 Nov, ACA-2654).
  { expose: true, auth: false, method: "POST", path: "/dev/seed", sensitive: true },
  async (req: SeedRequest): Promise<SeedResult> => {
    if (!openDevSeedHere()) throw coded.notFound("tenancy_not_found", "not found");
    if (req.demoPassword !== undefined && req.demoPassword.length < 12)
      throw coded.invalidArgument(
        "tenancy_demopassword_must_be_at_least_12",
        "demoPassword must be at least 12 characters",
      );
    const result = await seedDemoTenancy(
      { password: req.demoPassword ?? null, useDemoPasswordSecret: false },
      { coachCredentials: true },
    );
    // The local operator (Ops without touching the database); a failure never fails the seed.
    await seedLocalOperator().catch((e: unknown) =>
      warn("local operator not seeded", { error: e instanceof Error ? e.message : String(e) }),
    );
    return result;
  },
);

/** Where the sign-in accounts' password comes from (see the header). */
export interface DemoPasswordSource {
  password: string | null;
  useDemoPasswordSecret: boolean;
}

export interface SeedDemoTenancyOptions {
  /** The world to load; the demo world by default. */
  world?: DemoWorld;
  /**
   * The App Store review academy (services/platform/service-kit/seed/review-world.ts, tenancy/review-run.ts):
   * admitted in production too, its tenant flagged `is_demo`, and it never seeds into an academy
   * that isn't flagged.
   */
  review?: boolean;
  /**
   * Give the coaches plain credentials (bare POST /dev/seed only). The full demo run leaves this
   * off: its care area seeds the credential story (one expiring, one lapsed) and skips any coach
   * who already has credentials.
   */
  coachCredentials?: boolean;
  /**
   * Only these academies (by slug); `[]` = the people only. The step-by-step demo run
   * (tenancy/demo-run.ts) seeds the people once, then one academy per step.
   */
  slugs?: readonly string[];
  /** People an earlier step already created (by email): reused without another identity call. */
  users?: readonly { email: string; userId: string }[];
  /**
   * Only this slice of the world build (dev-seed-world.ts DemoWorldPart). The review run's steps
   * pass one each so no delivery holds the whole build; every slice after `foundation` leaves
   * the academy's tree, memberships and grants alone and continues the half-built copy.
   * Omitted = everything in one call.
   */
  part?: DemoWorldPart;
  /** The academies' websites (platform/service-kit/seed/site-seed.ts); on unless false. Never for the review academy. */
  websites?: boolean;
}

/** The demo world's tenancy part: users, tenants, trees, memberships, grants, Elite's records. */
export async function seedDemoTenancy(
  source: DemoPasswordSource,
  opts: SeedDemoTenancyOptions = {},
): Promise<SeedResult> {
  if (opts.review) {
    if (!reviewSeedAllowed(appMeta().environment))
      throw coded.notFound("tenancy_not_found", "not found");
  } else assertSeedAllowed("demo");
  const world = opts.world ?? buildDemoWorld();
  const signInEmails = new Set(
    (opts.world ? world.demoAccounts : DEMO_ACCOUNTS).map((a) => a.email.toLowerCase()),
  );
  const later = opts.part !== undefined && opts.part !== "foundation";
  const orm = await getOrm();
  const out: SeedResult = {
    tenants: [],
    users: [],
    grants: 0,
    passwordAccounts: 0,
    world: null,
    websites: [],
  };
  const emails = new Map<string, string>();

  // 1. Users (one per demo-world user; demo accounts carry the sign-in emails).
  const userIds = new Map<string, string>();
  const known = new Map((opts.users ?? []).map((u) => [u.email, u.userId]));
  // The other academies' people and the website's extra coaches log in like the rest.
  for (const u of [...world.users, ...world.tenancy.people]) {
    const demo = world.demoAccounts.find((d) => d.name === `${u.firstName} ${u.lastName}`);
    const email = (demo?.email ?? u.email).toLowerCase();
    const knownId = known.get(email);
    if (knownId) {
      userIds.set(u.id, knownId);
      emails.set(u.id, email);
      out.users.push({ email, userId: knownId });
      continue;
    }
    const identityFields = {
      email,
      name: `${u.firstName} ${u.lastName}`,
      givenName: u.firstName,
      familyName: u.lastName,
    };
    const r = signInEmails.has(email)
      ? await identity.ensureDemoAccount({ ...identityFields, ...source })
      : await identity.createUser({ ...identityFields, password: null });
    if ("passwordSet" in r && r.passwordSet) out.passwordAccounts++;
    userIds.set(u.id, r.userId);
    emails.set(u.id, email);
    out.users.push({ email, userId: r.userId });
  }
  // The academies whose website step runs once the loop is done (their records first).
  const sites: {
    slug: string;
    tenantId: string;
    rootPath: string;
    scopeIds: Map<string, string>;
  }[] = [];
  for (const seedTenant of world.tenancy.tenants) {
    if (opts.slugs && !opts.slugs.includes(seedTenant.slug)) continue;
    const tree = world.tenancy.trees.get(seedTenant.id) ?? [];
    const root = tree.find((n) => n.parentId === null);
    if (!root) continue;
    const existing = await withGlobal(orm, (em) =>
      em.findOne(TenantRow, { slug: seedTenant.slug }),
    );
    if (existing && (opts.review ? !existing.isDemo : !isDemoTenantRow(existing))) {
      // A real academy holds the demo slug (staging sign-up): never seed into it.
      warn("demo seed: slug taken by a tenant the seed did not create", {
        slug: seedTenant.slug,
      });
      continue;
    }
    let tenantId: string;
    let created = false;
    const scopeIds = new Map<string, string>();
    if (existing) {
      tenantId = existing.id;
      const nodes = await withTenant(orm, { tenantID: tenantId }, (em) => em.find(ScopeRow, {}));
      for (const n of nodes) {
        const f = tree.find((x) => x.path === n.path);
        if (f) scopeIds.set(f.id, n.id);
      }
    } else {
      created = true;
      const cfg = world.tenancy.scopeConfigs.get(seedTenant.id);
      const t = await provisionTenant({
        accountId: null,
        accountName:
          world.tenancy.accounts.find((a) => a.id === seedTenant.accountId)?.name ?? "Demo account",
        slug: seedTenant.slug,
        name: seedTenant.name,
        businessType: seedTenant.businessType,
        brandColor: seedTenant.brandColor,
        reportingCurrency: seedTenant.reportingCurrency,
        sports: seedTenant.sports.map((s) => ({ sportKey: s.sportKey, enabled: s.enabled })),
        // The demo flag is how the next run (and outside local / development, the only way)
        // recognises this academy as the seed's own; without it every re-run skips it.
        flags: {
          ...world.tenancy.flags.get(seedTenant.id),
          ...(opts.review ? {} : { [DEMO_WORLD_FLAG]: true }),
        },
        isDemo: opts.review === true,
        scopeConfig: {
          enabled: [...(cfg?.enabled ?? [])],
          labels: cfg?.labels ? { ...cfg.labels } : undefined,
        },
        rootLabel: root.path,
      });
      tenantId = t.tenantId;
      scopeIds.set(root.id, t.rootScopeId);
    }
    // A half-built academy (the run was interrupted) resumes in place — the review academy too:
    // on a 512 MiB instance a rebuild from zero would die at the same burst every time.
    const resume = !created && existing?.flags?.[DEMO_SEEDED_FLAG] !== true;
    if (created || resume) {
      // The demo world's paths are kept as-is, so seeded grants and the apps' paths agree. A
      // resumed academy gets only the nodes the interrupted run never reached.
      const ordered = tree
        .filter((n) => n.parentId !== null)
        .sort((a, b) => a.path.split(".").length - b.path.split(".").length);
      const createdNodes = await withTenant(orm, { tenantID: tenantId }, async (em) => {
        const now = new Date();
        const rows = [];
        for (const n of ordered) {
          if (scopeIds.has(n.id)) continue;
          const parentId = n.parentId === null ? undefined : scopeIds.get(n.parentId);
          if (!parentId) continue;
          const row = em.create(ScopeRow, {
            id: newPublicId("scope"),
            tenantId,
            type: n.type,
            name: n.name,
            path: n.path,
            parentId,
            status: n.status === "archived" ? "archived" : "active",
            createdAt: now,
            updatedAt: now,
          });
          scopeIds.set(n.id, row.id);
          rows.push(row);
          await em.flush();
        }
        return rows;
      });
      for (const n of createdNodes) await publishScope(tenantId, n, "created");
    }
    out.tenants.push({ slug: seedTenant.slug, tenantId, created, nodes: scopeIds.size });
    sites.push({ slug: seedTenant.slug, tenantId, rootPath: root.path, scopeIds });
    // A finished Elite (the full demo) is left alone. Another academy is small: a re-run tops it
    // up with what a newer demo world added (members, grants, athlete records), adding only what
    // is missing (Ace's admin and athlete, CTO ruling 27 Nov).
    const topUp = !created && !resume && seedTenant.id !== world.tenant.id && !later;
    if (!created && !resume && !topUp) continue;
    if (resume && !later)
      info("demo seed: resuming a half-built demo academy", { slug: seedTenant.slug });

    // 2. Memberships + grants.
    // The seed is a bootstrap actor: it holds every role at the root so iam's delegation
    // guard (you can only give a restricted permission you hold) lets it recreate the demo
    // grants, restricted roles included (medical, dsl). The production guard is unchanged;
    // no real caller is ever built this way.
    // One stable caller per academy: commerce hashes the caller into its idempotency check, so a
    // resume that replays a key (the demo world's plans) from a new random caller is refused.
    const seeder = authAs({
      tenantID: tenantId,
      userID: toPublicId("user", fromPublicId("tenant", tenantId)),
      grants: Object.keys(ACADEMORIX_ROLES).map((r) => grant(r, root.path)),
      name: "Dev seed",
    });
    // A grant's idempotency key lives in a per-instance cache: on a resume, look at the grants.
    const held = (resume || topUp) && !later ? await heldGrants(seeder) : new Set<string>();
    // iam replays a key's first answer for 24 hours, even after that grant was revoked: where the
    // live grants were looked up, they guard against a duplicate, and the key is this run's own,
    // so a grant revoked since an earlier run is given again (Yasmin's admin at Ace).
    const run = (resume || topUp) && !later ? `${Date.now().toString(36)}-` : "";
    const give = async (userId: string, role: string, path: string) => {
      const r = fromDomainRole(role);
      const node = tree.find((x) => x.path === path);
      const scopeId = node ? scopeIds.get(node.id) : undefined;
      if (!r || !scopeId || held.has(`${userId}|${r}|${scopeId}`)) return;
      await iam.createGrant(
        {
          idempotencyKey: `seed-${run}${tenantId}-${userId}-${r}-${scopeId}`.slice(0, 128),
          subjectUserId: userId,
          role: r,
          scopeId,
        },
        { authData: seeder },
      );
      out.grants++;
    };
    if (seedTenant.id === world.tenant.id) {
      // Memberships and grants belong to the foundation slice: a later one starts at the records.
      for (const u of later ? [] : world.users) {
        const userId = userIds.get(u.id);
        if (!userId) continue;
        const personas = world.personas.get(u.id) ?? [];
        const consoleRole = world.consoleRoles.get(u.id) ?? null;
        const staff = world.staff.find((s) => s.userId === u.id);
        if (!personas.length && !consoleRole && !staff) continue;
        await identity.addMembership({
          userId,
          tenantId,
          personas: [...personas],
          requireVerified: false,
          restartFactorGrace: true,
        });
        // A coach's console access is their team grants (below) — never a tenant-wide grant,
        // which would put every team inside their `own-teams` reach.
        if (consoleRole && !isTeamScopedConsoleRole(consoleRole)) {
          const at = world.consoleScopes.get(u.id);
          const path = (at ? tree.find((n) => n.id === at)?.path : undefined) ?? root.path;
          await give(userId, consoleRole, path);
        }
        if (personas.includes("family")) await give(userId, "parent_guardian", root.path);
        // An athlete with their own login (Zain, Maya): the `athlete` role, every permission of
        // it `self`-conditioned, so the root grant reaches their own record only. Without it
        // people's athlete reads answered them not_found (the mobile athlete screens).
        if (personas.includes("athlete")) await give(userId, "athlete", root.path);
        // The demo DSL rota: a separate, restricted `dsl` grant (owner never implies it).
        if (DEMO_DSL_USER_IDS.includes(u.id)) await give(userId, "dsl", root.path);
        if (staff)
          for (const a of world.assignments.filter(
            (x) => x.staffId === staff.id && x.endedOn === null,
          )) {
            const team = world.teams.find((t) => t.id === a.teamId);
            if (team)
              await give(userId, a.role === "head_coach" ? "head_coach" : "coach", team.scopePath);
          }
      }
      // 3. The demo world (teams, staff, athletes + guardians, memberships, sessions…)
      //    through the owners' endpoints, so every read model is built by the real events.
      out.world = await seedDemoWorld({
        world,
        tenantId,
        seeder,
        scopeIds,
        userIds,
        emails,
        coachCredentials: opts.coachCredentials === true,
        lean: opts.review === true,
        part: opts.part,
      });
      if (out.world.failed === 0 && (!opts.part || opts.part === LAST_WORLD_PART))
        await markSeeded(tenantId);
    } else if (!later) {
      for (const m of world.tenancy.memberships.filter((x) => x.tenantId === seedTenant.id)) {
        const userId = userIds.get(m.userId);
        if (!userId) continue;
        await identity.addMembership({
          userId,
          tenantId,
          personas: [...m.personas],
          requireVerified: false,
          restartFactorGrace: true,
        });
        for (const g of m.grants) await give(userId, g.role, g.scopePath);
      }
      await seedTenantAthletes(world, seedTenant.id, tenantId, seeder, userIds);
      if (!opts.review && !topUp) await markSeeded(tenantId);
    }
  }
  // 4. The websites, after every academy's records (the step reads them through the services).
  const lastSlice = !opts.part || opts.part === LAST_WORLD_PART;
  if (!opts.review && opts.websites !== false && lastSlice)
    for (const site of sites)
      out.websites.push(
        await seedDemoWebsite({ ...site, userIds, world }).catch(
          (e: unknown): WebsiteSeedResult => ({
            slug: site.slug,
            site: "failed",
            done: [],
            failures: [e instanceof Error ? e.message : String(e)],
          }),
        ),
      );
  // The demo organisation holds the academies together once their websites exist (idempotent: a
  // step that sees only some of them leaves the hub waiting).
  if (!opts.review && opts.websites !== false && lastSlice && sites.length)
    out.organization = await seedDemoOrganization({ world, userIds, isDemo: isDemoTenantRow });
  return out;
}

/**
 * The athlete records of an academy beyond Elite (`world.tenancy.athletes`: adults with their own
 * login, at the academy root), each created once and linked to its login. A record already there
 * (by name: the date of birth moves with the year the world is built in) is linked, not made again.
 */
async function seedTenantAthletes(
  world: DemoWorld,
  seedTenantId: string,
  tenantId: string,
  seeder: AuthData,
  userIds: ReadonlyMap<string, string>,
): Promise<void> {
  const wanted = (world.tenancy.athletes ?? []).filter((a) => a.tenantId === seedTenantId);
  if (!wanted.length) return;
  const as = { authData: seeder };
  const have = new Map<string, string>();
  for (let cursor: string | undefined; ;) {
    const page = await people.listAthletes({ status: "all", limit: 100, cursor }, as);
    for (const r of page.items)
      have.set(`${r.athlete.firstName}|${r.athlete.lastName}`, r.athlete.id);
    if (!page.nextCursor) break;
    cursor = page.nextCursor;
  }
  for (const x of wanted) {
    let athleteId = have.get(`${x.firstName}|${x.lastName}`);
    if (!athleteId) {
      const made = await people.createAthlete(
        {
          idempotencyKey: `seed-${tenantId}-athlete-${x.userId}`.slice(0, 128),
          athlete: {
            firstName: x.firstName,
            lastName: x.lastName,
            dateOfBirth: x.dateOfBirth,
            gender: x.gender,
            medicalNotes: null,
          },
          // An adult with their own login: no guardian to copy in, no team, no membership.
          guardians: [],
          documents: [],
          enrollment: null,
          membership: null,
        },
        as,
      );
      athleteId = made.athlete.id;
    }
    const loginUserId = userIds.get(x.userId);
    if (loginUserId)
      await people.linkAthleteLogin({ athleteId, userId: loginUserId }, as).catch((e: unknown) => {
        if (!alreadyDone(e)) throw e;
      });
  }
}

/** `user|role|scope` of every live grant in the seeder's academy. */
async function heldGrants(seeder: AuthData): Promise<Set<string>> {
  const out = new Set<string>();
  let cursor: string | undefined;
  do {
    const page = await iam.listGrants({ limit: 100, cursor }, { authData: seeder });
    for (const g of page.items) if (g.role) out.add(`${g.subjectUserId}|${g.role}|${g.scopeId}`);
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  return out;
}

/** Every step of this demo academy ran: a re-run leaves it alone (DEMO_SEEDED_FLAG). */
async function markSeeded(tenantId: string): Promise<void> {
  await withGlobal(await getOrm(), async (em) => {
    const row = await em.findOneOrFail(TenantRow, { id: tenantId });
    row.flags = { ...row.flags, [DEMO_SEEDED_FLAG]: true };
    await em.flush();
  });
}

// --- staging: one labelled test academy ----------------------------------------------------------

/** The one test academy staging may hold. The name says what it is wherever it shows up. */
export const TEST_ACADEMY = {
  slug: "staging-test-academy",
  name: "TEST ACADEMY (staging only, not a real academy)",
  /** The root node's ltree label. */
  root: "staging_test_academy",
  branch: { name: "Test branch", label: "test_branch" },
  team: { name: "Test team U12", label: "test_team_u12" },
} as const;

interface SeedTestAcademyRequest {
  /** Who owns the test academy (an operator's own address); created passwordless if new. */
  ownerEmail: string;
  ownerName: string;
}

interface SeedTestAcademyResult {
  tenantId: string;
  slug: string;
  created: boolean;
  ownerUserId: string;
}

export const seedTestAcademy = api(
  // Private: never reachable from outside; an operator runs it on purpose (Encore's API
  // explorer) in staging. Local / development allow it too so it can be tested.
  { expose: false, method: "POST", path: "/internal/tenancy/seed-test-academy" },
  async (req: SeedTestAcademyRequest): Promise<SeedTestAcademyResult> => {
    assertSeedAllowed("test-academy");
    const ownerRole = fromDomainRole("owner");
    if (!ownerRole) throw APIError.internal("no owner role");
    const ownerName = req.ownerName.trim();
    if (!ownerName || !req.ownerEmail.includes("@"))
      throw coded.invalidArgument(
        "tenancy_owneremail_and_ownername_are_required",
        "ownerEmail and ownerName are required",
      );
    const orm = await getOrm();
    const [given = ownerName, ...rest] = ownerName.split(/\s+/);
    const owner = await identity.createUser({
      email: req.ownerEmail,
      name: ownerName,
      password: null,
      givenName: given,
      familyName: rest.join(" "),
    });

    const existing = await withGlobal(orm, (em) =>
      em.findOne(TenantRow, { slug: TEST_ACADEMY.slug }),
    );
    if (existing)
      return {
        tenantId: existing.id,
        slug: TEST_ACADEMY.slug,
        created: false,
        ownerUserId: owner.userId,
      };

    const t = await provisionTenant({
      accountId: null,
      accountName: TEST_ACADEMY.name,
      slug: TEST_ACADEMY.slug,
      name: TEST_ACADEMY.name,
      businessType: "multi_sport",
      brandColor: "#6B7280",
      reportingCurrency: "AED",
      sports: [{ sportKey: "football", enabled: true }],
      flags: {},
      scopeConfig: { enabled: [...ACADEMORIX_SCOPE_PRESETS.branches.enabled] },
      rootLabel: TEST_ACADEMY.root,
    });
    const nodes = await withTenant(orm, { tenantID: t.tenantId }, async (em) => {
      const now = new Date();
      const branch = em.create(ScopeRow, {
        id: newPublicId("scope"),
        tenantId: t.tenantId,
        type: "branch",
        name: TEST_ACADEMY.branch.name,
        path: `${t.rootPath}.${TEST_ACADEMY.branch.label}`,
        parentId: t.rootScopeId,
        status: "active",
        createdAt: now,
        updatedAt: now,
      });
      await em.flush();
      const team = em.create(ScopeRow, {
        id: newPublicId("scope"),
        tenantId: t.tenantId,
        type: "team",
        name: TEST_ACADEMY.team.name,
        path: `${branch.path}.${TEST_ACADEMY.team.label}`,
        parentId: branch.id,
        status: "active",
        createdAt: now,
        updatedAt: now,
      });
      await em.flush();
      return [branch, team];
    });
    for (const n of nodes) await publishScope(t.tenantId, n, "created");

    await identity.addMembership({
      userId: owner.userId,
      tenantId: t.tenantId,
      personas: [],
      requireVerified: false,
    });
    const seeder = authAs({
      tenantID: t.tenantId,
      grants: [grant("owner", t.rootPath)],
      name: "Test academy seed",
    });
    await iam.createGrant(
      {
        idempotencyKey: `seed-${t.tenantId}-${owner.userId}-owner`,
        subjectUserId: owner.userId,
        role: ownerRole,
        scopeId: t.rootScopeId,
      },
      { authData: seeder },
    );
    return {
      tenantId: t.tenantId,
      slug: TEST_ACADEMY.slug,
      created: true,
      ownerUserId: owner.userId,
    };
  },
);
