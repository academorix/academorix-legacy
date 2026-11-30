import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  approversOf,
  buildSteps,
  currentIndex,
  decisionRefusal,
  DAY_MS,
  effectiveState,
  EXPIRES_AFTER_DAYS,
  expiresAtMsOf,
  mayApply,
  mayDecide,
  transition,
  withdrawRefusal,
  type EngineActor,
  type EngineApproval,
} from "../index";

/*
 * The approvals state machine on its own, with no world: steps, different approvers, expiry and the
 * decision that applies the action once. The fixture's own flows are `contract.approvals.test.ts`.
 */

const NOW = 1_000_000;
const ana: EngineActor = { id: "ofc_ana", key: "ana" };
const bo: EngineActor = { id: "ofc_bo", key: "bo" };
const cy: EngineActor = { id: "ofc_cy", key: "cy" };
const approval = (over: Partial<EngineApproval> = {}): EngineApproval => ({
  byId: ana.id,
  state: "pending",
  expiresAtMs: NOW + 7 * DAY_MS,
  steps: [{ state: "waiting" }, { state: "waiting" }],
  ...over,
});
const anyone = { fills: () => true, reaches: true };

describe("the steps", () => {
  it("are the chain's steps after the first, cut to differentPeople - 1", () => {
    expect(approversOf(["a", "b", "c"], 3)).toEqual(["b", "c"]);
    expect(approversOf(["a", "b", "c", "d"], 3)).toEqual(["c", "d"]);
    expect(approversOf(["a", "b", "c"], 2)).toEqual(["c"]);
    expect(approversOf(["a"], 1)).toEqual([]);
    expect(approversOf(["a", "b"], 5)).toEqual(["b"]);
  });

  it("start waiting, the first named by the requester when they named one", () => {
    expect(buildSteps(["x", "y"])).toEqual([
      { role: "x", state: "waiting" },
      { role: "y", state: "waiting" },
    ]);
    expect(buildSteps(["x", "y"], "ofc_bo")[0]).toEqual({
      role: "x",
      approverId: "ofc_bo",
      state: "waiting",
    });
    expect(buildSteps(["x", "y"], "ofc_bo")[1]).not.toHaveProperty("approverId");
  });
});

describe("expiry", () => {
  it("takes seven days, counted from when it was asked", () => {
    expect(EXPIRES_AFTER_DAYS).toBe(7);
    expect(expiresAtMsOf(NOW)).toBe(NOW + 7 * DAY_MS);
    expect(expiresAtMsOf(NOW, 1)).toBe(NOW + DAY_MS);
  });

  it("turns a pending approval into expired the moment its time is up, and nothing else", () => {
    const a = approval({ expiresAtMs: NOW + 10 });
    expect(effectiveState(a, NOW + 9)).toBe("pending");
    expect(effectiveState(a, NOW + 10)).toBe("expired");
    for (const state of ["approved", "declined", "withdrawn"] as const)
      expect(effectiveState(approval({ state, expiresAtMs: 0 }), NOW)).toBe(state);
  });
});

describe("who decides", () => {
  it("is never the requester, and never an official who decided another step", () => {
    expect(decisionRefusal(approval(), ana, NOW)).toBe("same_approver");
    const first = approval({ steps: [{ state: "approved", by: "bo" }, { state: "waiting" }] });
    expect(decisionRefusal(first, bo, NOW)).toBe("same_approver");
    expect(decisionRefusal(first, cy, NOW)).toBeNull();
  });

  it("is refused once the approval is closed or ran out, before the four-eyes rule", () => {
    expect(decisionRefusal(approval({ state: "declined" }), ana, NOW)).toBe("approval_closed");
    expect(decisionRefusal(approval({ state: "approved" }), bo, NOW)).toBe("approval_closed");
    expect(decisionRefusal(approval({ state: "withdrawn" }), bo, NOW)).toBe("approval_closed");
    expect(decisionRefusal(approval({ expiresAtMs: NOW }), ana, NOW)).toBe("approval_expired");
  });

  it("is the one who fills the step that waits, with the record in reach, or the one named", () => {
    expect(mayDecide(approval(), bo, NOW, anyone)).toBe(true);
    expect(mayDecide(approval(), bo, NOW, { fills: () => false, reaches: true })).toBe(false);
    expect(mayDecide(approval(), bo, NOW, { fills: () => true, reaches: false })).toBe(false);
    const named = approval({
      steps: [{ state: "waiting", approverId: bo.id }, { state: "waiting" }],
    });
    // A named step is only the named official's, whatever role the others fill.
    expect(mayDecide(named, cy, NOW, anyone)).toBe(false);
    expect(mayDecide(named, bo, NOW, { fills: () => false, reaches: true })).toBe(true);
    // The step asked is the first that waits.
    const second = approval({ steps: [{ state: "approved", by: "cy" }, { state: "waiting" }] });
    expect(currentIndex(second)).toBe(1);
    const seen: number[] = [];
    mayDecide(second, bo, NOW, { fills: (i) => (seen.push(i), true), reaches: true });
    expect(seen).toEqual([1]);
    // Nothing waiting: nobody decides.
    expect(mayDecide(approval({ steps: [{ state: "approved", by: "cy" }] }), bo, NOW, anyone)).toBe(
      false,
    );
  });
});

describe("a decision", () => {
  it("declining closes the approval and applies nothing", () => {
    expect(transition(approval(), "decline")).toEqual({
      step: "declined",
      approval: "declined",
      apply: false,
    });
  });

  it("approving a step with another waiting leaves it pending", () => {
    expect(transition(approval(), "approve")).toEqual({
      step: "approved",
      approval: "pending",
      apply: false,
    });
  });

  it("approving the last step approves the approval and applies the action, once", () => {
    const last = approval({ steps: [{ state: "approved", by: "cy" }, { state: "waiting" }] });
    expect(transition(last, "approve")).toEqual({
      step: "approved",
      approval: "approved",
      apply: true,
    });
    // A single step is its own last.
    expect(transition(approval({ steps: [{ state: "waiting" }] }), "approve").apply).toBe(true);
  });

  it("applies an approved approval with no application on record, and no other", () => {
    expect(mayApply({ state: "approved" })).toBe(true);
    expect(mayApply({ state: "approved", application: { state: "applied" } })).toBe(false);
    expect(mayApply({ state: "approved", application: { state: "not_applied" } })).toBe(false);
    for (const state of ["pending", "declined", "withdrawn", "expired"] as const)
      expect(mayApply({ state })).toBe(false);
  });

  it("walks a three-person chain to one application, whoever decides in whatever order", () => {
    let a = approval({ steps: [{ state: "waiting" }, { state: "waiting" }] });
    const applied: string[] = [];
    for (const who of [bo, cy]) {
      expect(decisionRefusal(a, who, NOW)).toBeNull();
      const t = transition(a, "approve");
      const index = currentIndex(a);
      a = {
        ...a,
        state: t.approval,
        steps: a.steps.map((s, i) => (i === index ? { ...s, state: t.step, by: who.key } : s)),
      };
      if (t.apply && mayApply(a)) applied.push(who.key);
    }
    expect(a.state).toBe("approved");
    expect(applied).toEqual(["cy"]);
    // Deciding again is refused: the approval is closed.
    expect(decisionRefusal(a, ana, NOW)).toBe("approval_closed");
  });
});

describe("withdrawing", () => {
  it("is the requester's, while it waits", () => {
    expect(withdrawRefusal(approval(), ana, NOW)).toBeNull();
    expect(withdrawRefusal(approval(), bo, NOW)).toBe("not_requester");
    expect(withdrawRefusal(approval({ state: "approved" }), ana, NOW)).toBe("approval_closed");
    expect(withdrawRefusal(approval({ expiresAtMs: NOW }), ana, NOW)).toBe("approval_expired");
  });
});

describe("the module", () => {
  const dir = new URL("../", import.meta.url).pathname;
  const code = readdirSync(dir).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"));

  it("imports nothing but its own files, and reads no clock, random or environment", () => {
    expect(code.sort()).toEqual(["engine.ts", "index.ts"]);
    for (const file of code) {
      const text = readFileSync(join(dir, file), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
      for (const m of text.matchAll(/^(import|export)\s[^;]*?from\s+"([^"]+)"/gm))
        expect(m[2]!.startsWith("./"), `${file}: ${m[0]}`).toBe(true);
      expect(text, file).not.toMatch(
        /Date\.now|new Date\(|Math\.random|process\.env|globalThis|fetch\(/,
      );
    }
  });

  it("is the package's `./approvals` export", async () => {
    const entry = await import("@academorix/oversight-api/approvals");
    expect(Object.keys(entry).sort()).toEqual(
      [
        "DAY_MS",
        "EXPIRES_AFTER_DAYS",
        "approversOf",
        "buildSteps",
        "currentIndex",
        "decisionRefusal",
        "effectiveState",
        "expiresAtMsOf",
        "mayApply",
        "mayDecide",
        "transition",
        "withdrawRefusal",
      ].sort(),
    );
  });
});
