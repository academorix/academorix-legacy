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
  competition,
  development,
  documents,
  facilities,
  files,
  finance,
  frontdesk,
  iam,
  identity,
  medical,
  messaging,
  notifications,
  people,
  person_registry,
  reports,
  safety,
  scheduling,
  structure,
  studio,
  wearables,
} from "~encore/clients";

import { reviewSeedAllowed, seedAllowed } from "../../lib/seed/policy";
import {
  purgeReviewTenantRows,
  type PurgeAllResponse,
  type PurgeReviewTenantRequest,
} from "../../lib/seed/purge-all";
import { buildReviewWorld, REVIEW_TENANT } from "../../lib/seed/review-world";
import { recordAudit } from "./audit-publish";
import { demoCoverage } from "./demo-run";
import type {
  DemoCoverageSummary,
  DemoPurgeSummary,
  DemoRunResult,
  DemoRunStep,
} from "./demo-run-types";
import { demoSeedContext } from "./demo-world-context";
import { seedDemoTenancy, type DemoPasswordSource } from "./dev-seed";
import { TenantRow } from "./entities";
import { getOrm } from "./orm";
import { seedReviewExtras } from "./review-world-extras";

/*
 * The App Store review academy run — `POST /ops/seed-demo` with `{ "mode": "review" }`
 * (tenancy/demo-ops.ts), the ONE seed production allows (services/lib/seed/policy.ts
 * `reviewSeedAllowed`). It creates or refreshes exactly one academy, slug `review`
 * ("Academorix Demo Academy", `tenants.is_demo = true`), from services/lib/seed/review-world.ts:
 *
 *   1. find the academy by slug. If the slug is held by an academy NOT flagged `is_demo` (a real
 *      sign-up), stop: nothing is deleted or written.
 *   2. refresh: every service deletes that tenant's rows only (`purgeReviewTenant`: the slug is
 *      asserted first, `WHERE tenant_id = …` on every statement, global tables untouched), then
 *      tenancy deletes its registry row (`id` AND slug AND `is_demo` in the predicate). The two
 *      sign-in accounts (global identity users) stay; their memberships went with the tenant.
 *   3. load the review world through the owners' endpoints (tenancy/dev-seed.ts with the review
 *      world: a new tenant id, `is_demo`), then its history (tenancy/review-world-extras.ts).
 *   4. record `sample_data.loaded` in the new academy's audit log.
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

const message = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300);

/** Refuses (as not_found) where the review academy may not live — an unknown environment. */
function assertReviewAllowed(): void {
  if (!reviewSeedAllowed(appMeta().environment)) throw APIError.notFound("not found");
}

/** The review academy's registry row, if any. Refuses a slug held by a real academy. */
export async function findReviewTenant(): Promise<{ id: string; accountId: string } | null> {
  const orm = await getOrm();
  const row = await withGlobal(orm, (em) => em.findOne(TenantRow, { slug: REVIEW_TENANT.slug }));
  if (!row) return null;
  if (row.slug !== REVIEW_TENANT.slug || !row.isDemo)
    throw APIError.failedPrecondition(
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
  if (!found || found.id !== tenantId) throw APIError.failedPrecondition("not the review academy");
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

/** Create or refresh the App Store review academy (see the header). */
export async function runReviewWorld(source: DemoPasswordSource): Promise<DemoRunResult> {
  assertReviewAllowed();
  const steps: DemoRunStep[] = [];
  const now = new Date();

  const existing = await findReviewTenant();
  const purge = existing ? await deleteReviewAcademy(existing.id) : null;
  if (purge)
    steps.push({
      name: "purge",
      ok: true,
      detail: `${purge.deleted} rows of the previous review academy in ${purge.services} services`,
    });

  const world = buildReviewWorld(now);
  const seeded = await seedDemoTenancy(source, { world, review: true });
  const tenant = seeded.tenants.find((t) => t.slug === REVIEW_TENANT.slug);
  if (!tenant) throw APIError.internal("the review academy was not created");
  steps.push({
    name: "tenancy",
    ok: true,
    detail:
      `${seeded.users.length} people, ${seeded.grants} grants` +
      (seeded.world
        ? `, ${seeded.world.athletes} athletes, ${seeded.world.sessions} sessions`
        : "") +
      (seeded.world?.skipped.length
        ? `; skipped: ${seeded.world.skipped.slice(0, 5).join("; ")}`
        : ""),
  });

  const rootPath =
    world.tenancy.trees.get(world.tenant.id)?.find((n) => n.parentId === null)?.path ??
    REVIEW_TENANT.slug;
  const ctx = demoSeedContext({
    tenantId: tenant.tenantId,
    slug: tenant.slug,
    rootPath,
    users: seeded.users,
    now,
  });
  try {
    const extras = await seedReviewExtras(ctx);
    steps.push({
      name: "history",
      ok: extras.failures.length === 0,
      detail: [...extras.done, ...extras.failures.map((f) => `failed: ${f}`)].join("; ") || "-",
    });
  } catch (e) {
    steps.push({ name: "history", ok: false, detail: message(e) });
  }

  await recordAudit(ctx.owner.authData, tenant.tenantId, {
    action: "sample_data.loaded",
    scopePath: rootPath,
    target: { type: "settings", id: `${tenant.tenantId}:review`, label: REVIEW_TENANT.name },
    changes: [
      { field: "academy", after: REVIEW_TENANT.slug, class: "public" },
      { field: "refreshed", after: existing !== null, class: "public" },
      { field: "athletes", after: seeded.world?.athletes ?? 0, class: "public" },
    ],
    reason: "App Store review academy (POST /ops/seed-demo, mode review)",
    dedupeKey: `review-academy:${tenant.tenantId}`,
  });
  info("review academy loaded", {
    tenant: tenant.tenantId,
    refreshed: existing !== null,
    users: seeded.users.length,
  });

  // The coverage count reads every service's private demoCoverage, which production refuses.
  const coverage = seedAllowed(appMeta().environment, "demo")
    ? await demoCoverage([tenant.tenantId])
    : NO_COVERAGE;
  return {
    mode: "review",
    purge,
    tenants: [{ slug: tenant.slug, tenantId: tenant.tenantId, created: tenant.created }],
    users: seeded.users.length,
    passwordAccounts: seeded.passwordAccounts,
    steps,
    coverage,
  };
}

// --- internal endpoints ---------------------------------------------------------------------------

/**
 * The review academy's tenant id, or null — for services' private demo writers that admit it in
 * production (services/lib/seed/review-guard.ts). Private.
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
    if (!seedAllowed(appMeta().environment, "demo")) throw APIError.notFound("not found");
    return runReviewWorld({ password: null, useDemoPasswordSecret: true });
  },
);

/**
 * Every academy flagged `is_demo` (the App Store review academy) — the per-tenant crons of other
 * services leave these out (services/lib/demo-tenants.ts). Ids only. Private.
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
