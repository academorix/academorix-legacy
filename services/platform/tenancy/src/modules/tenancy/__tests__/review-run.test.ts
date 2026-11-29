import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { fromPublicId, withGlobal, withTenant } from "@academorix/db";
import { ACADEMORIX_SCOPE_PRESETS } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { tenancy } from "~encore/clients";

import { purgeReviewTenantRows } from "../../../../../../lib/seed/purge-all";
import { REVIEW_TENANT } from "../../../../../../lib/seed/review-world";
import { DEMO_SEEDED_FLAG } from "../../../database/seeders/dev-seed";
import { ScopeConfigRow, ScopeRow, TenantRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import type { DemoRunState } from "../../../database/seeders/demo-run-types";
import {
  deleteReviewAcademy,
  reviewRunResult,
  reviewStepNames,
  runReviewStep,
  runReviewWorld,
} from "../actions/review-run";

/** A throwaway test password (not a secret): production uses the DemoAccountPassword secret. */
const WITH_PASSWORD = { password: "review-test-password-1", useDemoPasswordSecret: false };

/*
 * The App Store review academy (tenancy/review-run.ts — the one seed production allows):
 *
 *   - the per-service refresh purge deletes ONLY the given tenant's rows (an explicit tenant
 *     predicate on every statement), refuses any slug but the review academy's and any
 *     environment where the review academy may not live, and is idempotent;
 *   - the full run (opt-in, REVIEW_SEED=1 — it seeds through every service, minutes) creates one
 *     `is_demo` academy, a second run refreshes it in place of the first, and another academy's
 *     rows are untouched by both.
 *
 * Production's refusal of every other mode is proven in tenancy/demo-ops.test.ts and
 * services/lib/seed/policy.test.ts (pure, with a valid key).
 */

const code = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

const uniq = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

async function provision(slug: string, isDemo = false) {
  return tenancy.provisionTenant({
    accountId: null,
    accountName: `Test ${slug}`,
    slug,
    name: `Test ${slug}`,
    businessType: "multi_sport",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [{ sportKey: "football", enabled: true }],
    flags: {},
    scopeConfig: { enabled: [...ACADEMORIX_SCOPE_PRESETS.single.enabled] },
    isDemo,
  });
}

/** Rows a tenant holds in tenancy's tenant-owned tables (read inside its own context). */
async function rowsOf(tenantId: string) {
  return withTenant(await getOrm(), { tenantID: tenantId }, async (em) => ({
    scopes: await em.count(ScopeRow, {}),
    configs: await em.count(ScopeConfigRow, {}),
  }));
}

describe("review academy purge (per service, the only purge production runs)", () => {
  it("deletes the review tenant's rows only — another academy is untouched — and repeats as a no-op", async () => {
    const bystander = await provision(`bystander-${uniq()}`);
    const review = await provision(`rv-${uniq()}`, true);
    const before = await rowsOf(bystander.tenantId);
    expect(before.scopes).toBeGreaterThan(0);
    expect((await rowsOf(review.tenantId)).scopes).toBeGreaterThan(0);

    const orm = await getOrm();
    const req = { tenantId: review.tenantId, slug: REVIEW_TENANT.slug };
    const first = await purgeReviewTenantRows("tenancy", orm, req);
    expect(first.deleted).toBeGreaterThan(0);
    expect(await rowsOf(review.tenantId)).toEqual({ scopes: 0, configs: 0 });
    expect(await rowsOf(bystander.tenantId)).toEqual(before);

    const again = await purgeReviewTenantRows("tenancy", orm, req);
    expect(again.deleted).toBe(0);
    expect(await rowsOf(bystander.tenantId)).toEqual(before);
    // The registry (global) is never touched by a service purge.
    const registry = await withGlobal(orm, (em) =>
      em.count(TenantRow, { id: { $in: [bystander.tenantId, review.tenantId] as never[] } }),
    );
    expect(registry).toBe(2);
  });

  it("refuses any slug but the review academy's before a statement runs", async () => {
    const victim = await provision(`victim-${uniq()}`);
    const before = await rowsOf(victim.tenantId);
    const orm = await getOrm();
    for (const slug of ["elite", "ace", victim.tenantId, "", "review "])
      expect(
        await code(purgeReviewTenantRows("tenancy", orm, { tenantId: victim.tenantId, slug })),
      ).toBe("failed_precondition");
    expect(await rowsOf(victim.tenantId)).toEqual(before);
  });

  it("refuses (not_found) where the review academy may not live", async () => {
    const orm = await getOrm();
    const victim = await provision(`victim-${uniq()}`);
    const req = { tenantId: victim.tenantId, slug: REVIEW_TENANT.slug };
    for (const env of [
      { name: "ci", type: "test", cloud: "aws" },
      { name: "", type: "", cloud: "" },
    ])
      expect(await code(purgeReviewTenantRows("tenancy", orm, req, {}, env))).toBe("not_found");
    expect((await rowsOf(victim.tenantId)).scopes).toBeGreaterThan(0);
  });

  it("the review-tenant lookup only ever names an is_demo academy with the review slug", async () => {
    const r = await tenancy.reviewTenant();
    if (r.tenantId === null) return;
    const row = await withGlobal(await getOrm(), (em) =>
      em.findOneOrFail(TenantRow, { id: r.tenantId as never }),
    );
    expect(row.slug).toBe(REVIEW_TENANT.slug);
    expect(row.isDemo).toBe(true);
  });
});

// --- the full run (opt-in: it seeds through every service) ---------------------------------------

const ROOT = path.resolve(import.meta.dirname, "../../../../../support/src/module");
const SKIP = new Set(["node_modules", "encore.gen", "lib", "scripts"]);

/** Every module that declares a Subscription, so the run's events flow as in production. */
function subscriptionModules(dir = ROOT): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name) || name.startsWith("..")) continue;
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) out.push(...subscriptionModules(full));
    else if (
      name.endsWith(".ts") &&
      !name.endsWith(".test.ts") &&
      readFileSync(full, "utf8").includes("new Subscription(")
    )
      out.push(full);
  }
  return out.sort();
}

describe.skipIf(!process.env.REVIEW_SEED)("review academy run", () => {
  beforeAll(async () => {
    for (const m of subscriptionModules()) await import(m);
  });

  it("creates one is_demo academy, then refreshes it in place; another academy is untouched", async () => {
    const bystander = await provision(`bystander-${uniq()}`);
    const before = await rowsOf(bystander.tenantId);

    // Production's path: the two sign-in accounts get a password (there, the DemoAccountPassword
    // secret; here a throwaway test value), so identity hashes and stores a credential.
    const first = await runReviewWorld(WITH_PASSWORD);
    console.log(JSON.stringify({ steps: first.steps }, null, 1));
    expect(first.passwordAccounts).toBe(2);
    expect(first.mode).toBe("review");
    expect(first.tenants).toHaveLength(1);
    expect(first.tenants[0]!.slug).toBe(REVIEW_TENANT.slug);
    expect(first.steps.filter((s) => !s.ok)).toEqual([]);
    const created = await withGlobal(await getOrm(), (em) =>
      em.findOneOrFail(TenantRow, { slug: REVIEW_TENANT.slug }),
    );
    expect(created.isDemo).toBe(true);
    expect(created.name).toBe(REVIEW_TENANT.name);
    expect((await tenancy.reviewTenant()).tenantId).toBe(created.id);
    expect((await tenancy.demoTenantRegistry()).tenantIds).toContain(created.id);
    const shape = await rowsOf(created.id as string);

    // Idempotent: a second run replaces the academy with an identical one.
    const second = await runReviewWorld(WITH_PASSWORD);
    expect(second.purge).not.toBeNull();
    expect(second.purge!.tenants).toBe(1);
    expect(second.steps.filter((s) => !s.ok)).toEqual([]);
    expect(second.users).toBe(first.users);
    const now = await withGlobal(await getOrm(), (em) =>
      em.find(TenantRow, { slug: REVIEW_TENANT.slug }),
    );
    expect(now).toHaveLength(1);
    expect(now[0]!.id).not.toBe(created.id);
    expect(await rowsOf(now[0]!.id as string)).toEqual(shape);
    // The previous copy's rows are gone; the bystander never changed.
    expect(await rowsOf(created.id as string)).toEqual({ scopes: 0, configs: 0 });
    expect(await rowsOf(bystander.tenantId)).toEqual(before);
    expect(fromPublicId("tenant", now[0]!.id as string)).toBeTruthy();

    // A run that died after creating the people but before the academy (production 2026-10-24):
    // the next run reuses every user by email and finishes.
    await deleteReviewAcademy(now[0]!.id as string);
    expect((await tenancy.reviewTenant()).tenantId).toBeNull();
    const resumed = await runReviewWorld(WITH_PASSWORD);
    expect(resumed.purge).toBeNull();
    expect(resumed.steps.filter((s) => !s.ok)).toEqual([]);
    expect(resumed.users).toBe(first.users);
    expect(resumed.passwordAccounts).toBe(2);
    expect((await tenancy.reviewTenant()).tenantId).toBe(resumed.tenants[0]!.tenantId);

    // Passwords are the last steps, alone; the same password again keeps the stored credential.
    const names = reviewStepNames();
    expect(names.slice(-2)).toEqual(["review.password.1", "review.password.2"]);
    expect(resumed.steps.filter((s) => s.name.startsWith("review.password."))).toEqual([
      { name: "review.password.1", ok: true, detail: "password already current" },
      { name: "review.password.2", ok: true, detail: "password already current" },
    ]);

    // Interrupted mid-tenancy (the instance died while the academy was half built): the run
    // resumes AT the tenancy step with the checkpointed state, continues the half-built copy in
    // place (no rebuild from zero) and finishes — the step chain (tenancy/demo-ops.ts) does
    // exactly this from the seed-run row.
    let state: DemoRunState | null = null;
    state = await runReviewStep("review.purge", state, WITH_PASSWORD);
    const checkpoint = JSON.parse(JSON.stringify(state)) as DemoRunState;
    await runReviewStep("review.tenancy", structuredClone(checkpoint), WITH_PASSWORD);
    const half = (await tenancy.reviewTenant()).tenantId;
    expect(half).not.toBeNull();
    // Half built = the world build never reached its end (it marks the academy seeded last).
    await withGlobal(await getOrm(), async (em) => {
      const row = await em.findOneOrFail(TenantRow, { id: half! });
      row.flags = { ...row.flags, [DEMO_SEEDED_FLAG]: false };
      await em.flush();
    });
    let resumedState: DemoRunState = checkpoint;
    for (const name of names.slice(names.indexOf("review.tenancy")))
      resumedState = await runReviewStep(name, resumedState, WITH_PASSWORD);
    const done = reviewRunResult(resumedState);
    expect(done.steps.filter((s) => !s.ok)).toEqual([]);
    expect(done.steps.find((s) => s.name === "review.tenancy")?.detail).toContain(
      "resumed a half-built copy",
    );
    const live = (await tenancy.reviewTenant()).tenantId;
    expect(live).toBe(done.tenants[0]!.tenantId);
    expect(live).toBe(half);
    expect(
      await withGlobal(await getOrm(), (em) => em.count(TenantRow, { slug: REVIEW_TENANT.slug })),
    ).toBe(1);

    // Interrupted after the world build (e.g. during a password step): resuming at history
    // adds nothing twice and ends with the same academy.
    const again = await runReviewStep(
      "review.history",
      structuredClone(resumedState),
      WITH_PASSWORD,
    );
    expect(again.steps.at(-1)?.ok).toBe(true);
    expect((await tenancy.reviewTenant()).tenantId).toBe(live);
  }, 900_000);
});
