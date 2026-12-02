/**
 * @file dsl-lead-one-rule.test.ts
 * @description ACA-3088 (CTO ruling 2 Dec): safety's DSL rota is the only authority for who is a
 * safeguarding lead, and iam's `safeguardingLeadHolders` decides with the same function, never a
 * list or a rule of its own. Pure, from the rules and the source:
 *
 *   iam's `isDslHolderGrant` answers exactly as the shared `isSafeguardingLeadGrant` for every kind
 *   of grant (root, branch, conditioned, other role, permission, not started, ended, revoked) ·
 *   safety's `holdsDslNow` decides with `holdsSafeguardingLead` on tenancy's root and compares no
 *   role itself · iam's holders go through `dslHolders` → `isDslHolderGrant` on tenancy's root ·
 *   both role constants are the shared one.
 *
 * Purpose: a second rule creeping back into either service fails here, by name, on any runner.
 * Boundary: reads two service files as text; imports pure modules only; made-up ids.
 * Runtime: vitest (plain).
 * Governing contract: Linear ACA-3088; ACA-2910.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isSafeguardingLeadGrant, SAFEGUARDING_LEAD_ROLE } from "@academorix/iam";
import { describe, expect, it } from "vitest";

import { DSL_ROLE as SAFETY_DSL_ROLE } from "../../../../../../care/safety/src/modules/dsl_rota/functions/dsl-rota-drift";
import { DSL_ROLE, isDslHolderGrant, type GrantFact } from "../actions/dsl-nominations-rules";

const SERVICES = join(import.meta.dirname, "..", "..", "..", "..", "..", "..");
const read = (rel: string) => readFileSync(join(SERVICES, rel), "utf8");

const ROOT = "t_root";
const NOW = new Date("2026-12-02T12:00:00.000Z");
const HOUR = 3_600_000;

const base: GrantFact = {
  role: "dsl",
  startsAt: null,
  expiresAt: null,
  revokedAt: null,
  scopePath: ROOT,
  conditions: [],
};

/** Every kind of grant the two services could disagree on. */
const CASES: [string, GrantFact, boolean][] = [
  ["root, unconditioned, in force", base, true],
  ["on a branch", { ...base, scopePath: `${ROOT}.branch` }, false],
  ["with a condition", { ...base, conditions: ["own-records"] }, false],
  ["another role", { ...base, role: "owner" }, false],
  ["a single-permission grant", { ...base, role: null }, false],
  ["not started", { ...base, startsAt: new Date(NOW.getTime() + HOUR) }, false],
  ["ended", { ...base, expiresAt: new Date(NOW.getTime() - HOUR) }, false],
  ["revoked", { ...base, revokedAt: new Date(NOW.getTime() - HOUR) }, false],
  [
    "started, ending later",
    {
      ...base,
      startsAt: new Date(NOW.getTime() - HOUR),
      expiresAt: new Date(NOW.getTime() + HOUR),
    },
    true,
  ],
];

describe("one safeguarding lead rule for safety's rota and iam (ACA-3088)", () => {
  it.each(CASES)("%s: iam and the shared rule give the same answer", (_name, g, lead) => {
    expect(isSafeguardingLeadGrant(g, ROOT, NOW)).toBe(lead);
    expect(isDslHolderGrant(g, ROOT, NOW)).toBe(lead);
  });

  it("iam's and safety's role constants are the shared one", () => {
    expect(DSL_ROLE).toBe(SAFEGUARDING_LEAD_ROLE);
    expect(SAFETY_DSL_ROLE).toBe(SAFEGUARDING_LEAD_ROLE);
  });

  it("safety's holdsDslNow decides with the shared rule on tenancy's root, never its own", () => {
    const src = read("care/safety/src/modules/dsl_rota/actions/dsl-rota-check.ts");
    const body = src.slice(src.indexOf("export async function holdsDslNow"));
    const fn = body.slice(0, body.indexOf("\n}\n") + 2);
    expect(fn).toContain("holdsSafeguardingLead(");
    expect(fn).toContain("iam.resolve(");
    expect(src).toContain("tenancy.rootScope(");
    // No role, scope or date test of its own anywhere in the file.
    expect(src).not.toMatch(/role\s*===/);
    expect(src).not.toContain("grantStatus");
  });

  it("iam's safeguardingLeadHolders lists through dslHolders → isDslHolderGrant on tenancy's root", () => {
    const source = read("platform/iam/src/modules/grants/actions/dsl-rota-source.ts");
    expect(source).toContain("tenancy.rootScope(");
    expect(source).toContain("dslHolders(em, root.path");
    const store = read("platform/iam/src/modules/grants/actions/dsl-store.ts");
    const holders = store.slice(store.indexOf("export async function dslHolders"));
    expect(holders.slice(0, holders.indexOf("\n}\n"))).toContain("isDslHolderGrant(");
    const rules = read("platform/iam/src/modules/grants/actions/dsl-nominations-rules.ts");
    const rule = rules.slice(rules.indexOf("export const isDslHolderGrant"));
    expect(rule.slice(0, rule.indexOf(";\n"))).toContain("isSafeguardingLeadGrant(");
  });
});
