import { serviceSources } from "#lib/source-tree";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  allowsTenantScope,
  MERGE_ENTRY,
  TENANT_SCOPE_ALLOWED,
  TENANT_SCOPE_PREDICATE,
} from "./tenant-scope-allowlist";

/*
 * ACA-3034, CTO ruling 7. The marketing source guard (isolation.test.ts) refuses a SQL literal that
 * reads the tenant from the session. The account-merge subscriber's `${TENANT_SCOPE}` does, through
 * a shared constant. These tests prove from the source text, with no database, that the constant is
 * the transaction's tenant (set by `withTenant` from the job's tenant, never from request input),
 * that no other marketing code uses it, and that the allow-list is as narrow as its reason says.
 */

const dir = path.dirname(fileURLToPath(import.meta.url));
const services = path.resolve(dir, "../../../..");
const marketing = path.resolve(dir, "../..");
const read = (...p: string[]) => readFileSync(path.join(services, ...p), "utf8");

const MERGE_FILE = path.join(marketing, "src/modules/site/actions/account-merge.ts");

describe("marketing tenant-scope allow-list: the proof", () => {
  it("TENANT_SCOPE is the app.tenant_id setting, NULL (no row) when unset", () => {
    const kit = read("platform/service-kit/account-merge.ts");
    expect(kit).toContain(
      "`${alias ? `${alias}.` : \"\"}tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid`",
    );
    expect(kit).toContain("export const TENANT_SCOPE = TENANT(null);");
  });

  it("app.tenant_id is set only by withTenant, from ctx.tenantID, transaction-local", () => {
    const ctx = readFileSync(
      path.resolve(services, "../packages/figentra/db/src/core/rls/context.ts"),
      "utf8",
    );
    // set_config(..., true): transaction-local; the uuid comes from decodePublicId of the context's tenant.
    expect(ctx).toContain("set_config('app.tenant_id', ?, true)");
    expect(ctx).toContain("const uuid = decodePublicId(tenantPrefix, tenantID);");
    expect(ctx).toContain("await enterTenant(orm, em, ctx.tenantID, tenantPrefix);");
    // Nothing in marketing sets the tenant setting itself (its only set_config is the operators' bypass flag).
    for (const f of serviceSources(marketing))
      expect(readFileSync(f, "utf8"), f).not.toMatch(/set_config\(\s*'app\.tenant_id'/);
  });

  it("the merge subscriber opens withTenant per academy, the ids from the identity event", () => {
    const kit = read("platform/service-kit/account-merge.ts");
    expect(kit).toContain("for (const tenantID of mergeTenantsOf(run.msg, run.found)) {");
    expect(kit).toContain("c = await withTenant(run.orm, { tenantID }, async (em) => {");
    expect(kit).toContain('const uuid = tryFromPublicId("tenant", raw)');
    // The event's tenants are the merged account's own memberships, published by identity itself.
    const store = read("id/identity/src/modules/identity/actions/account-merge-store.ts");
    expect(store).toContain(
      "return { tenants: ofMerged.map((m) => m.tenant_id), moved, combined };",
    );
    expect(store).toContain('const tenantIds = ms.tenants.map((t) => toPublicId("tenant", t));');
  });

  it("marketing's literal runs only in mergeIn, handed to mergeAcademies", () => {
    const src = readFileSync(MERGE_FILE, "utf8");
    expect(src).toContain(MERGE_ENTRY);
    expect(src).toContain("inAcademy: mergeIn,");
    // mergeIn has no other caller in the service; TENANT_SCOPE is used in no other marketing file.
    const users = serviceSources(marketing).filter((f) =>
      /\bmergeIn\b/.test(readFileSync(f, "utf8")),
    );
    expect(users).toEqual([MERGE_FILE]);
    const scoped = serviceSources(marketing).filter((f) =>
      /\bTENANT_SCOPE\b/.test(readFileSync(f, "utf8")),
    );
    expect(scoped).toEqual([MERGE_FILE]);
  });
});

describe("marketing tenant-scope allow-list: as narrow as it says", () => {
  const SQL = "DELETE FROM referrals\n      WHERE ${TENANT_SCOPE} AND referrer_user_id = ?::uuid";
  const SRC = "await mergeAcademies({ inAcademy: mergeIn });";

  it("has one entry and its reason names the proofs by file:line", () => {
    expect(TENANT_SCOPE_ALLOWED).toHaveLength(1);
    const reason = TENANT_SCOPE_ALLOWED[0]!.reason;
    for (const cite of [
      "service-kit/account-merge.ts:284",
      "rls/context.ts:61-65",
      "account-merge.ts:248",
      "account-merge-store.ts:283",
    ])
      expect(reason).toContain(cite);
  });

  it("lets every literal of the real merge file through (what the source guard sees)", () => {
    const src = readFileSync(MERGE_FILE, "utf8");
    const literals = [...src.matchAll(/`([^`]*)`/g)]
      .map((m) => m[1]!)
      .filter((sql) => sql.includes("${TENANT_SCOPE}"));
    expect(literals.length).toBeGreaterThan(0);
    for (const sql of literals) expect(allowsTenantScope(MERGE_FILE, sql, src), sql).toBe(true);
  });

  it("lets the merge subscriber's literal through", () => {
    expect(allowsTenantScope(MERGE_FILE, SQL, SRC)).toBe(true);
    expect(TENANT_SCOPE_PREDICATE.test(SQL)).toBe(true);
  });

  it("refuses the same literal in any other file", () => {
    expect(
      allowsTenantScope(path.join(marketing, "src/modules/site/actions/other.ts"), SQL, SRC),
    ).toBe(false);
    expect(
      allowsTenantScope(
        path.join(marketing, "src/modules/campaigns/actions/account-merge.ts"),
        SQL,
        SRC,
      ),
    ).toBe(false);
  });

  it("refuses a literal that reads the session itself, or a predicate of another shape", () => {
    const reads =
      "DELETE FROM referrals WHERE tenant_id = current_setting('app.tenant_id')::uuid AND x = ?";
    expect(allowsTenantScope(MERGE_FILE, reads, SRC)).toBe(false);
    expect(
      allowsTenantScope(MERGE_FILE, "DELETE FROM referrals WHERE x = ? AND ${TENANT_SCOPE}", SRC),
    ).toBe(false);
    expect(allowsTenantScope(MERGE_FILE, "DELETE FROM referrals WHERE x = ?", SRC)).toBe(false);
    expect(
      allowsTenantScope(
        MERGE_FILE,
        "SELECT 1 FROM referrals WHERE ${TENANT_SCOPE} OR true AND y = ?",
        SRC,
      ),
    ).toBe(false);
  });

  it("refuses a file that does not reach its SQL through mergeAcademies", () => {
    expect(allowsTenantScope(MERGE_FILE, SQL, "export const x = 1;")).toBe(false);
  });
});
