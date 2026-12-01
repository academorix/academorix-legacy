import { fromPublicId, withGlobal } from "@academorix/db";
import { appMeta } from "encore.dev";
import { api, APIError } from "encore.dev/api";
import { info } from "encore.dev/log";
import {
  activity,
  assistant,
  attendance,
  audit,
  calendar_sync,
  commerce,
  competitions as competition,
  player_development as development,
  documents,
  facilities,
  files,
  finance,
  reception as frontdesk,
  iam,
  accounts as identity,
  medical,
  community,
  messaging,
  notifications,
  people,
  person_registry,
  reports,
  safety,
  scheduling,
  org_structure as structure,
  studio,
  wearables,
} from "~encore/clients";

import { collectGarbage } from "#lib/seed/breathe";
import { reviewSeedAllowed, seedAllowed } from "#lib/seed/policy";
import {
  purgeReviewTenantRows,
  type PurgeAllResponse,
  type PurgeReviewTenantRequest,
} from "#lib/seed/purge-all";
import type { DemoWorld } from "#lib/seed/demo-world";
import { buildReviewWorld, REVIEW_ACCOUNTS, REVIEW_TENANT } from "#lib/seed/review-world";
import { recordAudit } from "../functions/audit-publish.function";
import { demoCoverage } from "../../../database/seeders/demo-run.seeder";
import type {
  DemoCoverageSummary,
  DemoPurgeSummary,
  DemoRunResult,
  DemoRunState,
} from "../../../database/seeders/demo-run-types.seeder";
import { demoSeedContext } from "../../../database/seeders/demo-world-context.seeder";
import type { DemoWorldPart } from "../../../database/seeders/dev-seed-world.seeder";
import {
  seedDemoTenancy,
  type DemoPasswordSource,
} from "../../../database/seeders/dev-seed.seeder";
import { TenantRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { seedReviewExtras } from "../functions/review-world-extras.function";
import { coded } from "#lib/errors";

/*
 * The App Store review academy run — `POST /ops/seed-demo` with `{ "mode": "review" }`
 * (tenancy/demo-ops.ts), the ONE seed production allows (services/platform/service-kit/seed/policy.ts
 * `reviewSeedAllowed`). It creates or refreshes exactly one academy, slug `review`
 * ("Academorix Demo Academy", `tenants.is_demo = true`), from services/platform/service-kit/seed/review-world.ts:
 *
 *   1. find the academy by slug. If the slug is held by an academy NOT flagged `is_demo` (a real
 *      sign-up), stop: nothing is deleted or written.
 *   2. refresh: every service deletes that tenant's rows only (`purgeReviewTenant`: the slug is
 *      asserted first, `WHERE tenant_id = …` on every statement, global tables untouched), then
 *      tenancy deletes its registry row (`id` AND slug AND `is_demo` in the predicate). The two
 *      sign-in accounts (global identity users) stay; their memberships went with the tenant.
 *   3. load the review world through the owners' endpoints (tenancy/dev-seed.ts with the review
 *      world: a new tenant id, `is_demo`), then its history (tenancy/review-world-extras.ts).
 *   4. record `sample_data.loaded` in the new academy's audit log;
 *   5. last, one step per account, the two sign-in passwords (`reviewStepNames` below).
 *
 * Production runs these as a chain of steps, one Pub/Sub delivery each, checkpointed in the
 * seed-run row (tenancy/demo-ops.ts); a rerun after a failure or an interruption resumes at the
 * step that did not finish.
 *
 * Every refresh therefore ends in the same academy — idempotent by construction — and never
 * reads or writes another tenant's rows. Append-only rows (ledger, audit, signatures …) of the
 * previous copy stay under its retired tenant id, unreachable, as the demo-world reset leaves them.
 * Passwords come from identity's `DemoAccountPassword` secret and never cross a boundary.
 */

interface ReviewPurger {
  name: string;
  purge: (req: PurgeReviewTenantRequest) => Promise<PurgeAllResponse>;
}

/** Every service with tenant-owned tables, tenancy last (handled in-process). */
const PURGERS: readonly ReviewPurger[] = [
  { name: "activity", purge: (r) => activity.purgeReviewTenant(r) },
  { name: "assistant", purge: (r) => assistant.purgeReviewTenant(r) },
  { name: "attendance", purge: (r) => attendance.purgeReviewTenant(r) },
  { name: "audit", purge: (r) => audit.purgeReviewTenant(r) },
  { name: "calendar-sync", purge: (r) => calendar_sync.purgeReviewTenant(r) },
  { name: "commerce", purge: (r) => commerce.purgeReviewTenant(r) },
  { name: "community", purge: (r) => community.purgeReviewTenant(r) },
  { name: "competition", purge: (r) => competition.purgeReviewTenant(r) },
  { name: "development", purge: (r) => development.purgeReviewTenant(r) },
  { name: "documents", purge: (r) => documents.purgeReviewTenant(r) },
  { name: "facilities", purge: (r) => facilities.purgeReviewTenant(r) },
  { name: "files", purge: (r) => files.purgeReviewTenant(r) },
  { name: "finance", purge: (r) => finance.purgeReviewTenant(r) },
  { name: "frontdesk", purge: (r) => frontdesk.purgeReviewTenant(r) },
  { name: "iam", purge: (r) => iam.purgeReviewTenant(r) },
  { name: "identity", purge: (r) => identity.purgeReviewTenant(r) },
  { name: "medical", purge: (r) => medical.purgeReviewTenant(r) },
  { name: "messaging", purge: (r) => messaging.purgeReviewTenant(r) },
  { name: "notifications", purge: (r) => notifications.purgeReviewTenant(r) },
  { name: "people", purge: (r) => people.purgeReviewTenant(r) },
  { name: "person-registry", purge: (r) => person_registry.purgeReviewTenant(r) },
  { name: "reports", purge: (r) => reports.purgeReviewTenant(r) },
  { name: "safety", purge: (r) => safety.purgeReviewTenant(r) },
  { name: "scheduling", purge: (r) => scheduling.purgeReviewTenant(r) },
  { name: "structure", purge: (r) => structure.purgeReviewTenant(r) },
  { name: "studio", purge: (r) => studio.purgeReviewTenant(r) },
  { name: "wearables", purge: (r) => wearables.purgeReviewTenant(r) },
];

/**
 * An error that may mean the instance (or a service on it) went away — worth a retry. A refused
 * service-to-service call reaches the caller only as Encore's bare "an internal error occurred"
 * (production 2026-10-25, trace bk670tlhmvbti8mddbu13c06k8: the detail stays server-side), so
 * that counts too; every step is idempotent, so retrying a real bug only costs time.
 */
export const TRANSIENT =
  /ECONNREFUSED|connection refused|unavailable|socket hang up|ECONNRESET|an internal error occurred/i;

const message = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300);

/** Refuses (as not_found) where the review academy may not live — an unknown environment. */
function assertReviewAllowed(): void {
  if (!reviewSeedAllowed(appMeta().environment))
    throw coded.notFound("tenancy_not_found", "not found");
}

/** The review academy's registry row, if any. Refuses a slug held by a real academy. */
export async function findReviewTenant(): Promise<{ id: string; accountId: string } | null> {
  const orm = await getOrm();
  const row = await withGlobal(orm, (em) => em.findOne(TenantRow, { slug: REVIEW_TENANT.slug }));
  if (!row) return null;
  if (row.slug !== REVIEW_TENANT.slug || !row.isDemo)
    throw coded.failedPrecondition(
      "tenancy_slug_belongs_to_academy",
      `the slug "${REVIEW_TENANT.slug}" belongs to an academy that is not the review academy`,
    );
  return { id: row.id as string, accountId: row.accountId as string };
}

/**
 * Delete the review academy: its rows in every service (that tenant only), then its registry row
 * and — if it holds no other academy — its account. `tenantId` must be the review academy's.
 */
export async function deleteReviewAcademy(tenantId: string): Promise<DemoPurgeSummary> {
  assertReviewAllowed();
  const found = await findReviewTenant();
  if (!found || found.id !== tenantId)
    throw coded.failedPrecondition("tenancy_not_review_academy", "not the review academy");
  const req: PurgeReviewTenantRequest = { tenantId, slug: REVIEW_TENANT.slug };
  const out: DemoPurgeSummary = { services: 0, tenants: 1, deleted: 0, retained: [] };
  const add = (r: PurgeAllResponse) => {
    out.services++;
    out.deleted += r.deleted;
    out.retained.push(...r.retained.map((t) => `${r.service}.${t}`));
  };
  for (const p of PURGERS) add(await p.purge(req));
  const orm = await getOrm();
  add(await purgeReviewTenantRows("tenancy", orm, req));
  await withGlobal(orm, async (em) => {
    // The id, the slug AND the flag in the predicate: nothing else can match.
    const gone = await em.execute<{ account_id: string }[]>(
      `DELETE FROM tenants WHERE id = ?::uuid AND slug = ? AND is_demo
       RETURNING account_id::text AS account_id`,
      [fromPublicId("tenant", tenantId), REVIEW_TENANT.slug],
    );
    out.deleted += gone.length;
    for (const r of gone)
      await em.execute(
        `DELETE FROM accounts a
          WHERE a.id = ?::uuid
            AND NOT EXISTS (SELECT 1 FROM tenants t WHERE t.account_id = a.id)`,
        [r.account_id],
      );
  });
  out.retained.sort();
  return out;
}

const NO_COVERAGE: DemoCoverageSummary = {
  tables: 0,
  withRows: 0,
  rows: 0,
  empty: [],
  unreadable: ["not counted in production"],
};

/**
 * The world build's later slices, one step each (dev-seed-world.ts DemoWorldPart). Peak memory
 * is one slice's worth: production 2026-11-10 failed with an internal error building the whole
 * world in one delivery on the 512 MiB instance.
 */
const WORLD_PART_OF_STEP: Record<string, DemoWorldPart> = {
  "review.people": "people",
  "review.sessions": "sessions",
  "review.today": "today",
};

/**
 * The review run's steps, in order — one Pub/Sub delivery each (tenancy/demo-ops.ts), every one
 * idempotent so a rerun resumes at the step that was interrupted:
 *   review.purge       delete the previous copy (nothing when there is none);
 *   review.tenancy     the academy, people (passwordless), grants, staff, seasons, plans, teams —
 *                      resuming in place a half-built copy an interrupted step left;
 *   review.people      athletes with their guardians, family invites;
 *   review.sessions    bookable spaces and the week's sessions;
 *   review.today       today's sessions, registers, desk arrivals, the award template — the
 *                      academy is marked seeded only after this one;
 *   review.history     sessions, registers, invoices, forms, pickup (already-there checks);
 *   review.finish      the audit entry (dedupe key) and, outside production, the coverage count;
 *   review.password.N  the sign-in accounts' passwords, one per step, LAST and alone: hashing is
 *                      the run's one memory / CPU spike (production 2026-10-24: the instance shut
 *                      down ~1 s after the first hash, mid world build). A credential that already
 *                      matches is left as it is.
 */
export function reviewStepNames(): string[] {
  return [
    "review.purge",
    "review.tenancy",
    ...Object.keys(WORLD_PART_OF_STEP),
    "review.history",
    "review.finish",
    ...REVIEW_ACCOUNTS.map((_, i) => `review.password.${i + 1}`),
  ];
}

const newState = (): DemoRunState => ({
  purge: null,
  tenants: [],
  users: [],
  passwordAccounts: 0,
  steps: [],
  coverage: null,
});

/** The world build creates the sign-in accounts without a password (the last steps set it). */
const PASSWORDLESS: DemoPasswordSource = { password: null, useDemoPasswordSecret: false };

const rootPathOf = (world: DemoWorld) =>
  world.tenancy.trees.get(world.tenant.id)?.find((n) => n.parentId === null)?.path ??
  REVIEW_TENANT.slug;

/** The academy the earlier steps built — refuses when it was replaced or removed meanwhile. */
async function builtAcademy(state: DemoRunState) {
  const t = state.tenants[0];
  const found = await findReviewTenant();
  if (!t || !found || found.id !== t.tenantId)
    throw coded.failedPrecondition(
      "tenancy_review_academy_changed_since_tenancy_step",
      "the review academy changed since the tenancy step",
    );
  return t;
}

/** Run one review step against `prior` (null before the first); returns the state it leaves. */
export async function runReviewStep(
  name: string,
  prior: DemoRunState | null,
  source: DemoPasswordSource,
): Promise<DemoRunState> {
  assertReviewAllowed();
  collectGarbage(); // start every step from a collected heap (platform/service-kit/seed/breathe.ts)
  const state = prior ?? newState();
  const { steps } = state;
  const now = new Date();

  if (name === "review.purge") {
    const existing = await findReviewTenant();
    state.purge = existing ? await deleteReviewAcademy(existing.id) : null;
    steps.push({
      name,
      ok: true,
      detail: state.purge
        ? `${state.purge.deleted} rows of the previous review academy in ${state.purge.services} services`
        : "no previous review academy",
    });
  } else if (name === "review.tenancy" || name in WORLD_PART_OF_STEP) {
    // A world step that was interrupted left a half-built academy: it resumes in place (what
    // exists is skipped), so every retry gets further instead of dying at the same burst.
    const part = WORLD_PART_OF_STEP[name] ?? "foundation";
    const first = part === "foundation";
    if (!first) await builtAcademy(state);
    const half = first ? await findReviewTenant() : null;
    const world = buildReviewWorld(now);
    const seeded = await seedDemoTenancy(PASSWORDLESS, {
      world,
      review: true,
      part,
      ...(first ? {} : { users: state.users }),
    });
    const tenant = seeded.tenants.find((t) => t.slug === REVIEW_TENANT.slug);
    if (!tenant) throw APIError.internal("the review academy was not created");
    // The world build records per-item failures and goes on; an instance that went away mid-build
    // must fail the step instead (retried once by the worker, demo-ops.ts), not pass half a world.
    const lost = seeded.world?.skipped.find((s) => TRANSIENT.test(s));
    if (lost) throw new Error(`world build interrupted (${seeded.world?.failed} failed): ${lost}`);
    if (first)
      state.tenants = [{ slug: tenant.slug, tenantId: tenant.tenantId, created: tenant.created }];
    else if (state.tenants[0]?.tenantId !== tenant.tenantId)
      throw coded.failedPrecondition(
        "tenancy_review_academy_changed_since_tenancy_step",
        "the review academy changed since the tenancy step",
      );
    state.users = seeded.users;
    const w = seeded.world;
    steps.push({
      name,
      ok: true,
      detail:
        (first ? `${seeded.users.length} people, ${seeded.grants} grants` : part) +
        (w
          ? `, ${w.staff} staff, ${w.teams} teams, ${w.athletes} athletes, ${w.sessions} sessions`
          : "") +
        (w?.skipped.length ? `; skipped: ${w.skipped.slice(0, 5).join("; ")}` : "") +
        (half ? "; resumed a half-built copy" : ""),
    });
  } else if (name === "review.history") {
    const t = await builtAcademy(state);
    const ctx = demoSeedContext({
      tenantId: t.tenantId,
      slug: t.slug,
      rootPath: rootPathOf(buildReviewWorld(now)),
      users: state.users,
      now,
    });
    try {
      const extras = await seedReviewExtras(ctx);
      steps.push({
        name,
        ok: extras.failures.length === 0,
        detail: [...extras.done, ...extras.failures.map((f) => `failed: ${f}`)].join("; ") || "-",
      });
    } catch (e) {
      steps.push({ name, ok: false, detail: message(e) });
    }
  } else if (name === "review.finish") {
    const t = await builtAcademy(state);
    const rootPath = rootPathOf(buildReviewWorld(now));
    const ctx = demoSeedContext({
      tenantId: t.tenantId,
      slug: t.slug,
      rootPath,
      users: state.users,
      now,
    });
    await recordAudit(ctx.owner.authData, t.tenantId, {
      action: "sample_data.loaded",
      scopePath: rootPath,
      target: { type: "settings", id: `${t.tenantId}:review`, label: REVIEW_TENANT.name },
      changes: [
        { field: "academy", after: REVIEW_TENANT.slug, class: "public" },
        { field: "refreshed", after: state.purge !== null, class: "public" },
        { field: "people", after: state.users.length, class: "public" },
      ],
      reason: "App Store review academy (POST /ops/seed-demo, mode review)",
      dedupeKey: `review-academy:${t.tenantId}`,
    });
    // The coverage count reads every service's private demoCoverage, which production refuses.
    state.coverage = seedAllowed(appMeta().environment, "demo")
      ? await demoCoverage([t.tenantId])
      : NO_COVERAGE;
    steps.push({ name, ok: true, detail: "audit recorded" });
    info("review academy loaded", {
      tenant: t.tenantId,
      refreshed: state.purge !== null,
      users: state.users.length,
    });
  } else if (name.startsWith("review.password.")) {
    const account = REVIEW_ACCOUNTS[Number(name.slice("review.password.".length)) - 1];
    if (!account) throw new Error(`unknown review step "${name}"`);
    const [givenName = account.name, ...rest] = account.name.split(" ");
    const r = await identity.ensureDemoAccount({
      email: account.email,
      name: account.name,
      givenName,
      familyName: rest.join(" "),
      ...source,
    });
    if (r.passwordSet) state.passwordAccounts++;
    steps.push({
      name,
      ok: r.passwordSet,
      detail: r.passwordSet
        ? r.passwordUnchanged
          ? "password already current"
          : "password set"
        : "no password (DemoAccountPassword is not set)",
    });
  } else throw new Error(`unknown review step "${name}"`);
  return state;
}

/** The run's answer once its last step ran. */
export function reviewRunResult(state: DemoRunState): DemoRunResult {
  return {
    mode: "review",
    purge: state.purge,
    tenants: state.tenants,
    users: state.users.length,
    passwordAccounts: state.passwordAccounts,
    steps: state.steps,
    coverage: state.coverage ?? NO_COVERAGE,
  };
}

/** Create or refresh the App Store review academy in one call (tests, local): every step in turn. */
export async function runReviewWorld(source: DemoPasswordSource): Promise<DemoRunResult> {
  let state: DemoRunState | null = null;
  for (const name of reviewStepNames()) state = await runReviewStep(name, state, source);
  return reviewRunResult(state ?? newState());
}

// --- internal endpoints ---------------------------------------------------------------------------

/**
 * The review academy's tenant id, or null — for services' private demo writers that admit it in
 * production (services/platform/service-kit/seed/review-guard.ts). Private.
 */
export const reviewTenant = api(
  { expose: false, method: "GET", path: "/internal/tenancy/review-tenant" },
  async (): Promise<{ tenantId: string | null }> => {
    const orm = await getOrm();
    const row = await withGlobal(orm, (em) =>
      em.findOne(TenantRow, { slug: REVIEW_TENANT.slug, isDemo: true }),
    );
    return { tenantId: (row?.id as string | undefined) ?? null };
  },
);

/**
 * Private: run the review academy now and answer when it is done — for its tests
 * (tenancy/review-run.test.ts). Outside the demo environments it is not_found: production runs
 * the review academy only through `POST /ops/seed-demo` (`mode: "review"`, SeedKey).
 */
export const runReviewSeed = api(
  { expose: false, method: "POST", path: "/internal/tenancy/review/run" },
  async (): Promise<DemoRunResult> => {
    if (!seedAllowed(appMeta().environment, "demo"))
      throw coded.notFound("tenancy_not_found", "not found");
    return runReviewWorld({ password: null, useDemoPasswordSecret: true });
  },
);

/**
 * Every academy flagged `is_demo` (the App Store review academy) — the per-tenant crons of other
 * services leave these out (services/platform/service-kit/demo-tenants.ts). Ids only. Private.
 */
export const demoTenantRegistry = api(
  { expose: false, method: "GET", path: "/internal/tenancy/demo-tenant-registry" },
  async (): Promise<{ tenantIds: string[] }> => {
    const orm = await getOrm();
    const rows = await withGlobal(orm, (em) =>
      em.find(TenantRow, { isDemo: true }, { fields: ["id"] }),
    );
    return { tenantIds: rows.map((r) => r.id as string) };
  },
);
