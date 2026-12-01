/**
 * @file dsl-rota-drift.test.ts
 * @description Pure tests for safety's safeguarding lead rota check (ACA-2929): how the rota
 * differs from iam's `dsl` holders, and the Ops alert a repair raises.
 *
 *   agree → nothing · a holder missing → add · a member with no grant → remove · both at once ·
 *   duplicates and order never matter · the alert carries counts only (no user id, no name), is
 *   routed by its action and names the check.
 *
 * Purpose: pin the diff the cron repairs from, and that the alert leaks nothing.
 * Boundary: imports the pure module only; no Encore runtime, database or client.
 * Runtime: vitest (plain).
 * Governing contract: Linear ACA-2929.
 */
import { describe, expect, it } from "vitest";

import {
  DSL_ROLE,
  DSL_ROTA_CHECK,
  DSL_ROTA_REPAIRED,
  hasDrift,
  rotaDrift,
  rotaRepairAudit,
} from "../modules/dsl_rota/functions/dsl-rota-drift";

describe("rotaDrift (pure)", () => {
  it("a rota that agrees with iam has no drift", () => {
    const d = rotaDrift(["usr_a", "usr_b"], ["usr_b", "usr_a"]);
    expect(d).toEqual({ add: [], remove: [] });
    expect(hasDrift(d)).toBe(false);
  });

  it("an empty academy (no holders, empty rota) has no drift", () => {
    expect(hasDrift(rotaDrift([], []))).toBe(false);
  });

  it("a newly accepted lead missing from the rota is added", () => {
    expect(rotaDrift(["usr_new"], [])).toEqual({ add: ["usr_new"], remove: [] });
  });

  it("a rota member holding no dsl grant is removed", () => {
    expect(rotaDrift([], ["usr_old"])).toEqual({ add: [], remove: ["usr_old"] });
  });

  it("a replacement the rota missed: the new lead added and the old one removed", () => {
    const d = rotaDrift(["usr_new", "usr_deputy"], ["usr_old", "usr_deputy"]);
    expect(d).toEqual({ add: ["usr_new"], remove: ["usr_old"] });
    expect(hasDrift(d)).toBe(true);
  });

  it("duplicates and order never matter; the answer is sorted", () => {
    expect(rotaDrift(["usr_c", "usr_a", "usr_c"], ["usr_b", "usr_b"])).toEqual({
      add: ["usr_a", "usr_c"],
      remove: ["usr_b"],
    });
  });

  it("the rota is the dsl role's holders", () => {
    expect(DSL_ROLE).toBe("dsl");
  });
});

describe("rotaRepairAudit (pure): the Ops alert", () => {
  const audit = rotaRepairAudit({ add: ["usr_secret_a"], remove: ["usr_secret_b", "usr_c"] });

  it("is the routed action, aimed at the check by name", () => {
    expect(audit.action).toBe(DSL_ROTA_REPAIRED);
    expect(audit.action).toBe("consistency.dsl_rota_repaired");
    expect(audit.target).toEqual({ type: "consistency_check", id: DSL_ROTA_CHECK, label: null });
    expect(DSL_ROTA_CHECK).toBe("safety-dsl-rota-check");
  });

  it("carries the counts only", () => {
    expect(audit.changes).toEqual([
      { field: "added", after: 1, class: "internal" },
      { field: "removed", after: 2, class: "internal" },
    ]);
  });

  it("never carries a user id, a name, a case or a child", () => {
    const text = JSON.stringify(audit);
    expect(text).not.toMatch(/usr_/);
    expect(text).not.toMatch(/case_|ath_|athlete/i);
  });
});
