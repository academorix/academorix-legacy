import { ADD_ONS, type AddOnId } from "@academorix/domain";
import { describe, expect, it, vi } from "vitest";

import { appGate, appIncludedInPlan, assertApp } from "./app-gate";

/*
 * The order of the app gate (ADR 0053, F13): unknown app, not launched, the plan, then the seams in a fixed order. The apps are
 * picked from the catalogue by their properties, so a change of the catalogue moves the picks, not the rules under test.
 */
const entries = Object.entries(ADD_ONS) as [AddOnId, (typeof ADD_ONS)[AddOnId]][];
const planIds = ["starter", "pro", "business", "enterprise"] as const;
const isLive = (d: (typeof ADD_ONS)[AddOnId]) => d.launchState === "live" && d.needsDpia !== true;

function pick(want: (d: (typeof ADD_ONS)[AddOnId], plan: string) => boolean) {
  for (const [id, d] of entries)
    for (const plan of planIds) if (want(d, plan)) return { app: id, plan };
  return null;
}
const includedLive = pick(
  (d, p) => isLive(d) && (d.perPlan as Record<string, { kind: string }>)[p]?.kind === "included",
);
const notIncludedLive = pick(
  (d, p) => isLive(d) && (d.perPlan as Record<string, { kind: string }>)[p]?.kind !== "included",
);
const dpiaApp = entries.find(([, d]) => d.needsDpia === true)?.[0];
const notLiveApp = entries.find(([, d]) => d.launchState !== "live")?.[0];

describe("appIncludedInPlan (pure)", () => {
  it("an app the catalogue does not know is refused as unknown", () => {
    expect(appIncludedInPlan("no_such_app" as AddOnId, "pro")).toEqual({
      ok: false,
      reason: "unknown_app",
    });
  });
  it("a live app the plan includes is admitted by the plan", () => {
    expect(includedLive).not.toBeNull();
    expect(appIncludedInPlan(includedLive!.app, includedLive!.plan)).toEqual({
      ok: true,
      via: "plan",
    });
  });
  it("a live app the plan does not include is refused as not included", () => {
    expect(notIncludedLive).not.toBeNull();
    expect(appIncludedInPlan(notIncludedLive!.app, notIncludedLive!.plan)).toEqual({
      ok: false,
      reason: "not_included",
    });
  });
  it("no plan record (provisioned by sales) is admitted for a live app, and only for a live app", () => {
    expect(appIncludedInPlan(includedLive!.app, null)).toEqual({ ok: true, via: "provisioned" });
    if (notLiveApp)
      expect(appIncludedInPlan(notLiveApp, null)).toEqual({ ok: false, reason: "not_launched" });
  });
  it("a plan id the domain does not know is refused as not included, not admitted", () => {
    expect(appIncludedInPlan(includedLive!.app, "retired_plan")).toEqual({
      ok: false,
      reason: "not_included",
    });
  });
  it("an app that needs a signed DPIA is refused to every plan and to a provisioned academy", () => {
    if (!dpiaApp) return;
    for (const plan of [...planIds, null])
      expect(appIncludedInPlan(dpiaApp, plan)).toEqual({ ok: false, reason: "not_launched" });
  });
  it("an app that is not launched is refused even where a plan includes it", () => {
    const soonIncluded = pick(
      (d, p) =>
        d.launchState !== "live" &&
        (d.perPlan as Record<string, { kind: string }>)[p]?.kind === "included",
    );
    if (!soonIncluded) return;
    expect(appIncludedInPlan(soonIncluded.app, soonIncluded.plan)).toEqual({
      ok: false,
      reason: "not_launched",
    });
  });
});

describe("appGate: the plan first, then each seam in a fixed order", () => {
  const plan = (p: string | null) => async () => ({ plan: p });

  it("the seams are not asked when the plan includes the app", async () => {
    const seam = vi.fn(async () => true);
    const a = await appGate(includedLive!.app, plan(includedLive!.plan), {
      purchased: seam,
      trial: seam,
      operatorGrant: seam,
    });
    expect(a).toEqual({ ok: true, via: "plan" });
    expect(seam).not.toHaveBeenCalled();
  });
  it("purchase, then trial, then operator grant: the first yes wins and later ones are not asked", async () => {
    const calls: string[] = [];
    const mk = (name: string, answer: boolean) => async () => (calls.push(name), answer);
    const app = notIncludedLive!.app;
    const p = plan(notIncludedLive!.plan);
    expect(
      await appGate(app, p, {
        purchased: mk("purchased", false),
        trial: mk("trial", true),
        operatorGrant: mk("grant", true),
      }),
    ).toEqual({ ok: true, via: "trial" });
    expect(calls).toEqual(["purchased", "trial"]);
    calls.length = 0;
    expect(
      await appGate(app, p, {
        purchased: mk("purchased", false),
        trial: mk("trial", false),
        operatorGrant: mk("grant", true),
      }),
    ).toEqual({ ok: true, via: "operator_grant" });
    expect(calls).toEqual(["purchased", "trial", "grant"]);
  });
  it("with every seam answering no (the unwired seams) the plan's refusal stands", async () => {
    expect(await appGate(notIncludedLive!.app, plan(notIncludedLive!.plan))).toEqual({
      ok: false,
      reason: "not_included",
    });
  });
  it("an unknown app never reaches the seams", async () => {
    const seam = vi.fn(async () => true);
    expect(await appGate("no_such_app" as AddOnId, plan("pro"), { purchased: seam })).toEqual({
      ok: false,
      reason: "unknown_app",
    });
    expect(seam).not.toHaveBeenCalled();
  });
  it("an app that is not launched is not opened by a seam either", async () => {
    if (!notLiveApp) return;
    const seam = vi.fn(async () => true);
    expect(
      await appGate(notLiveApp, plan("enterprise"), { purchased: seam, operatorGrant: seam }),
    ).toEqual({ ok: false, reason: "not_launched" });
    expect(seam).not.toHaveBeenCalled();
  });
  it("a seam that throws makes the gate throw (the caller sees the fault, never a silent admit)", async () => {
    const boom = async () => {
      throw new Error("seam down");
    };
    await expect(
      appGate(notIncludedLive!.app, plan(notIncludedLive!.plan), { purchased: boom }),
    ).rejects.toThrow("seam down");
  });
});

describe("assertApp", () => {
  it("passes when the app is included", async () => {
    await expect(
      assertApp(includedLive!.app, async () => ({ plan: includedLive!.plan })),
    ).resolves.toBeUndefined();
  });
  it("refuses with the upgrade prompt: failed_precondition, the stable code and the plan_feature field", async () => {
    const e = await assertApp(notIncludedLive!.app, async () => ({
      plan: notIncludedLive!.plan,
    })).catch((x) => x);
    expect(e).toMatchObject({ code: "failed_precondition" });
    expect(JSON.stringify(e)).toContain("plan_feature_not_included");
    expect(String(e.message)).toContain("does not include");
  });
  it("says 'not available yet' for an app that is not launched", async () => {
    if (!notLiveApp) return;
    const e = await assertApp(notLiveApp, async () => ({ plan: "enterprise" })).catch((x) => x);
    expect(String(e.message)).toContain("is not available yet");
  });
});
