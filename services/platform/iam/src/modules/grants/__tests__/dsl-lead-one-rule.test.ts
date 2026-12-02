/**
 * @file dsl-lead-one-rule.test.ts
 * @description ACA-3088 (CTO ruling and rework ruling, 2 Dec): who is a safeguarding lead, and for
 * which cases, is ONE rule (`isSafeguardingLeadGrant(grant, scopeNode, now)` in @academorix/iam:
 * grants ∩ scope, conditions by iam's own evaluator), and safety and iam both call it with the node
 * asked about (a case's node, or the academy root for an academy-wide question). Pure, from the rules
 * and the source:
 *
 *   iam's `isDslHolderGrant` answers exactly as the shared rule for every kind of grant and node
 *   (root, branch, sibling, conditioned, other role, permission, not started, ended, revoked) ·
 *   iam's rota grant (`isRotaLeadGrant`) is the shared rule at the grant's own node · safety's
 *   `holdsDslNow` decides with the shared rule over iam's resolve and compares no role itself ·
 *   iam's holders go through `rotaLeads` → `isRotaLeadGrant` (the rota) and `dslHolders` →
 *   `isDslHolderGrant` on the root (the drawer) · safety reads and routes cases through
 *   `leadsCaseAt` / `caseRouting`, which call the shared rule · both role constants are the shared one.
 *
 * Purpose: a second rule creeping back into either service fails here, by name, on any runner.
 * Boundary: reads service files as text; imports pure modules only; made-up ids.
 * Runtime: vitest (plain).
 * Governing contract: Linear ACA-3088; ACA-2910.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  isSafeguardingLeadGrant,
  SAFEGUARDING_LEAD_ROLE,
  type SafeguardingScopeNode,
} from "@academorix/iam";
import { describe, expect, it } from "vitest";

import { DSL_ROLE as SAFETY_DSL_ROLE } from "../../../../../../care/safety/src/modules/dsl_rota/functions/dsl-rota-drift";
import {
  DSL_ROLE,
  isDslHolderGrant,
  isRotaLeadGrant,
  type GrantFact,
} from "../actions/dsl-nominations-rules";

const SERVICES = join(import.meta.dirname, "..", "..", "..", "..", "..", "..");
const read = (rel: string) => readFileSync(join(SERVICES, rel), "utf8");
/** The body of `export … name` up to its first top-level closing brace or semicolon. */
const bodyOf = (src: string, head: string, end: string) => {
  const from = src.slice(src.indexOf(head));
  return from.slice(0, from.indexOf(end));
};

const ROOT = "t_root";
const BRANCH = `${ROOT}.north`;
const NOW = new Date("2026-12-02T12:00:00.000Z");
const HOUR = 3_600_000;

const NODES: [string, SafeguardingScopeNode][] = [
  ["the root", { scopePath: ROOT }],
  ["a case on the root", { scopePath: ROOT, object: { type: "case", id: "sgc_r" } }],
  ["a case in the branch", { scopePath: `${BRANCH}.u12`, object: { type: "case", id: "sgc_n" } }],
  ["a case in a sibling", { scopePath: `${ROOT}.south.u9`, object: { type: "case", id: "sgc_s" } }],
];

const base: GrantFact = {
  role: "dsl",
  startsAt: null,
  expiresAt: null,
  revokedAt: null,
  scopePath: ROOT,
  conditions: [],
};

/** Every kind of grant, with whether it leads each node of NODES (root, root case, branch, sibling). */
const CASES: [string, GrantFact, [boolean, boolean, boolean, boolean]][] = [
  ["root, unconditioned, in force", base, [true, true, true, true]],
  ["on a branch", { ...base, scopePath: BRANCH }, [false, false, true, false]],
  ["with a condition", { ...base, conditions: ["own-records"] }, [false, false, false, false]],
  ["another role", { ...base, role: "owner" }, [false, false, false, false]],
  ["a single-permission grant", { ...base, role: null }, [false, false, false, false]],
  [
    "not started",
    { ...base, startsAt: new Date(NOW.getTime() + HOUR) },
    [false, false, false, false],
  ],
  ["ended", { ...base, expiresAt: new Date(NOW.getTime() - HOUR) }, [false, false, false, false]],
  ["revoked", { ...base, revokedAt: new Date(NOW.getTime() - HOUR) }, [false, false, false, false]],
  [
    "a branch grant inside its window",
    {
      ...base,
      scopePath: BRANCH,
      startsAt: new Date(NOW.getTime() - HOUR),
      expiresAt: new Date(NOW.getTime() + HOUR),
    },
    [false, false, true, false],
  ],
];

describe("one safeguarding lead rule for safety and iam (ACA-3088, grants ∩ scope)", () => {
  it.each(CASES)(
    "%s: iam and the shared rule give the same answer on every node",
    (_n, g, want) => {
      NODES.forEach(([name, node], i) => {
        expect(isSafeguardingLeadGrant(g, node, NOW), name).toBe(want[i]);
        expect(isDslHolderGrant(g, node, NOW), name).toBe(want[i]);
      });
      // The rota: the shared rule at the grant's own node.
      expect(isRotaLeadGrant(g, NOW)).toBe(
        isSafeguardingLeadGrant(g, { scopePath: g.scopePath }, NOW),
      );
    },
  );

  it("iam's and safety's role constants are the shared one", () => {
    expect(DSL_ROLE).toBe(SAFEGUARDING_LEAD_ROLE);
    expect(SAFETY_DSL_ROLE).toBe(SAFEGUARDING_LEAD_ROLE);
  });

  it("safety's holdsDslNow decides with the shared rule over iam's resolve, never its own", () => {
    const src = read("care/safety/src/modules/dsl_rota/actions/dsl-rota-check.ts");
    const fn = bodyOf(src, "export async function holdsDslNow", "\n}\n");
    expect(fn).toContain("iam.resolve(");
    expect(fn).toContain("holdsSafeguardingLead(r.grants, node");
    expect(fn).toContain("holdsSafeguardingLeadSomewhere(");
    // No role, scope or date test of its own anywhere in the file.
    expect(src).not.toMatch(/role\s*===/);
    expect(src).not.toContain("grantStatus");
    expect(src).not.toContain("isWithin");
  });

  it("safety reads and routes cases on the case's node through the shared rule", () => {
    const core = read("care/safety/src/modules/read_model/services/core.service.ts");
    expect(bodyOf(core, "export function holdsDsl(", "\n}\n")).toContain(
      "holdsSafeguardingLeadSomewhere(",
    );
    expect(bodyOf(core, "export function leadsCaseAt(", "\n}\n")).toContain(
      "holdsSafeguardingLead(",
    );
    const routing = read("care/safety/src/modules/safeguarding/functions/case-routing.function.ts");
    expect(bodyOf(routing, "export function caseRouting(", "\n}\n")).toContain(
      "holdsSafeguardingLead(",
    );
    const consoleSrc = read("care/safety/src/modules/safety_admin/actions/console.action.ts");
    expect(bodyOf(consoleSrc, "function canRead(", "\n}\n")).toContain("leadsCaseAt(");
    expect(consoleSrc).not.toContain('can(a, "safeguarding.cases.read"');
    const coach = read("care/safety/src/modules/session_safety/actions/coach.action.ts");
    expect(coach.match(/await routeCase\(/g)?.length).toBe(2);
  });

  it("iam lists the rota through rotaLeads → isRotaLeadGrant, the drawer through dslHolders on the root", () => {
    const source = read("platform/iam/src/modules/grants/actions/dsl-rota-source.ts");
    expect(source).toContain("rotaLeads(em");
    const store = read("platform/iam/src/modules/grants/actions/dsl-store.ts");
    expect(bodyOf(store, "export async function rotaLeads", "\n}\n")).toContain("isRotaLeadGrant(");
    expect(bodyOf(store, "export async function dslHolders", "\n}\n")).toContain(
      "isDslHolderGrant(g, { scopePath: rootPath }",
    );
    const rules = read("platform/iam/src/modules/grants/actions/dsl-nominations-rules.ts");
    expect(bodyOf(rules, "export const isDslHolderGrant", ";\n")).toContain(
      "isSafeguardingLeadGrant(g, node, now)",
    );
    expect(bodyOf(rules, "export const isRotaLeadGrant", ";\n")).toContain(
      "isDslHolderGrant(g, { scopePath: g.scopePath }",
    );
    expect(bodyOf(rules, "export function holdsDslRole", "\n}\n")).toContain(
      "{ scopePath: rootPath }",
    );
  });
});
