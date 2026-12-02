import { ADD_ONS, type AddOnId } from "@academorix/domain";
import { describe, expect, it, vi } from "vitest";

import {
  UNKNOWN_PLAN_STATUS,
  appGate,
  appIncludedInPlan,
  assertApp,
  heldWhileComing,
  sourcesFromHoldings,
  type CatalogueAnswer,
  type HoldingsAnswer,
} from "../app-gate";

/*
 * The order of the app gate (ADR 0053, F13): unknown app, not launched, the plan, then the seams in a fixed order; an app
 * off sale (Coming, no DPIA) opens only for a running purchase, order form or grant (CTO 28 Nov). The apps are picked from
 * the catalogue by their properties, so a change of the catalogue moves the picks, not the rules under test.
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
/** An app off sale that an academy may keep while it holds it: Coming (soon / after_launch), no DPIA. */
const comingApp = entries.find(
  ([, d]) => (d.launchState === "soon" || d.launchState === "after_launch") && d.needsDpia !== true,
)?.[0];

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
    for (const app of notLiveApp ? [notLiveApp] : [])
      expect(appIncludedInPlan(app, null)).toEqual({ ok: false, reason: "not_launched" });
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
  it("an app that is not launched is not opened by a plan that includes it or by a trial", async () => {
    if (!notLiveApp) return;
    const trial = vi.fn(async () => true);
    expect(await appGate(notLiveApp, plan("enterprise"), { trial })).toEqual({
      ok: false,
      reason: "not_launched",
    });
    expect(trial).not.toHaveBeenCalled();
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

describe("PL-5c: the per-plan inclusion from the approved catalogue record", () => {
  const plan = (p: string | null) => async () => ({ plan: p });
  /** A catalogue answer where `app` stands as `kind` on `on`, every other plan as the code says. */
  const book =
    (source: string, app: AddOnId, on: string, kind: string) =>
    async (): Promise<CatalogueAnswer> => ({
      source,
      addOns: [{ id: app, perPlan: { ...ADD_ONS[app].perPlan, [on]: { kind } } }],
    });

  it("record in force: an approved version that includes the app admits it where the code does not", async () => {
    const { app, plan: p } = notIncludedLive!;
    expect(await appGate(app, plan(p), { catalogue: book("record", app, p, "included") })).toEqual({
      ok: true,
      via: "plan",
    });
  });
  it("record in force: an approved version that sells the app refuses it where the code includes it, and the seams are asked", async () => {
    const { app, plan: p } = includedLive!;
    const seam = vi.fn(async () => false);
    expect(
      await appGate(app, plan(p), { catalogue: book("record", app, p, "price"), purchased: seam }),
    ).toEqual({ ok: false, reason: "not_included" });
    expect(seam).toHaveBeenCalledOnce();
  });
  it("flag off (a code answer): the code book decides, whatever the answer lists", async () => {
    const inc = includedLive!;
    const not = notIncludedLive!;
    expect(
      await appGate(inc.app, plan(inc.plan), {
        catalogue: book("code", inc.app, inc.plan, "price"),
      }),
    ).toEqual({ ok: true, via: "plan" });
    expect(
      await appGate(not.app, plan(not.plan), {
        catalogue: book("code", not.app, not.plan, "included"),
      }),
    ).toEqual({ ok: false, reason: "not_included" });
  });
  it("record unreadable: a reader that throws, a broken answer, a record without the app or an unknown kind fall to the code book, never admit", async () => {
    const { app, plan: p } = notIncludedLive!;
    const refused = { ok: false, reason: "not_included" };
    const readers: (() => Promise<CatalogueAnswer>)[] = [
      async () => {
        throw new Error("website down");
      },
      async () => ({ source: "record" }) as unknown as CatalogueAnswer,
      async () => ({ source: "record", addOns: [] }),
      book("record", app, p, "free_for_all"),
    ];
    for (const catalogue of readers)
      expect(await appGate(app, plan(p), { catalogue })).toEqual(refused);
    const inc = includedLive!;
    expect(
      await appGate(inc.app, plan(inc.plan), {
        catalogue: async () => {
          throw new Error("website down");
        },
      }),
    ).toEqual({ ok: true, via: "plan" });
  });
  it("the record is not read when the answer is settled without it (unknown app, not launched, provisioned, unknown plan)", async () => {
    const read = vi.fn(book("record", includedLive!.app, "pro", "included"));
    await appGate("no_such_app" as AddOnId, plan("pro"), { catalogue: read });
    if (notLiveApp) await appGate(notLiveApp, plan("enterprise"), { catalogue: read });
    await appGate(includedLive!.app, plan(null), { catalogue: read });
    await appGate(includedLive!.app, async () => ({ plan: null, status: UNKNOWN_PLAN_STATUS }), {
      catalogue: read,
    });
    expect(read).not.toHaveBeenCalled();
  });
  it("a record cannot open an app that is not launched", async () => {
    if (!notLiveApp) return;
    expect(
      await appGate(notLiveApp, plan("enterprise"), {
        catalogue: book("record", notLiveApp, "enterprise", "included"),
      }),
    ).toEqual({ ok: false, reason: "not_launched" });
  });
});

describe("PL-5a: an unrecognised plan is refused, no plan record is still admitted", () => {
  const unknown = async () => ({ plan: null, status: UNKNOWN_PLAN_STATUS });

  it("tenancy's unknown_plan answer is refused, and no seam opens it", async () => {
    const seam = vi.fn(async () => true);
    expect(
      await appGate(includedLive!.app, unknown, {
        purchased: seam,
        trial: seam,
        operatorGrant: seam,
      }),
    ).toEqual({ ok: false, reason: "unknown_plan" });
    expect(seam).not.toHaveBeenCalled();
  });
  it("a plain null plan (no record, provisioned by sales) is still admitted, with or without a null status", async () => {
    for (const status of [undefined, null])
      expect(await appGate(includedLive!.app, async () => ({ plan: null, status }))).toEqual({
        ok: true,
        via: "provisioned",
      });
  });
  it("an app that is not launched stays not_launched for an unknown plan (the order holds)", () => {
    if (!notLiveApp) return;
    expect(appIncludedInPlan(notLiveApp, null, { unknownPlan: true })).toEqual({
      ok: false,
      reason: "not_launched",
    });
  });
  it("assertApp refuses an unknown plan with the plan_feature field and says the plan is not recognised", async () => {
    const e = await assertApp(includedLive!.app, unknown).catch((x) => x);
    expect(e).toMatchObject({ code: "failed_precondition" });
    expect(JSON.stringify(e)).toContain("plan_feature_not_included");
    expect(String(e.message)).toContain("plan is not recognised");
  });
});

describe("P21: the seams from the academy's add-ons", () => {
  // An app no plan includes, so the plan never settles it and every seam is reachable.
  const app = notIncludedLive!.app;
  const plan = notIncludedLive!.plan;
  const holdings = (source: string | null, active = true): HoldingsAnswer => ({
    addOns: [{ id: app, active, source }],
  });
  const via = async (a: HoldingsAnswer) => {
    const read = vi.fn(async () => a);
    const answer = await appGate(app, async () => ({ plan }), sourcesFromHoldings(read));
    return { answer, read };
  };

  it("a running purchase or order form opens it as purchased, a trial as trial, a grant as operator_grant", async () => {
    expect((await via(holdings("purchase"))).answer).toEqual({ ok: true, via: "purchased" });
    expect((await via(holdings("contract"))).answer).toEqual({ ok: true, via: "purchased" });
    expect((await via(holdings("trial"))).answer).toEqual({ ok: true, via: "trial" });
    expect((await via(holdings("operator"))).answer).toEqual({ ok: true, via: "operator_grant" });
  });

  it("an add-on that is not running, has no source, an unknown source or is another app's opens nothing", async () => {
    for (const a of [
      holdings("purchase", false),
      holdings(null),
      holdings("gift"),
      { addOns: [{ id: "other_app", active: true, source: "purchase" }] },
      { addOns: [] },
    ])
      expect((await via(a)).answer).toEqual({ ok: false, reason: "not_included" });
  });

  it("the add-ons are read once per gate call, and not at all when the plan already admits the app", async () => {
    const r = await via(holdings("trial"));
    expect(r.read).toHaveBeenCalledTimes(1);
    const read = vi.fn(async () => holdings("trial"));
    const admitted = await appGate(
      includedLive!.app,
      async () => ({ plan: includedLive!.plan }),
      sourcesFromHoldings(read),
    );
    expect(admitted).toEqual({ ok: true, via: "plan" });
    expect(read).not.toHaveBeenCalled();
  });

  it("a reader that throws or answers something that is not a list closes every seam, never admits", async () => {
    for (const read of [
      async () => {
        throw new Error("tenancy down");
      },
      async () => ({ addOns: "x" }) as unknown as HoldingsAnswer,
      async () => null as unknown as HoldingsAnswer,
    ])
      expect(await appGate(app, async () => ({ plan }), sourcesFromHoldings(read))).toEqual({
        ok: false,
        reason: "not_included",
      });
  });

  // Changed 28 Nov (CTO: "if the demo has it active, keep it working but show Coming"): a running purchase now keeps
  // an app that is off sale open; before, a holding could not open any app that was not launched. An
  // unknown app is still refused and nothing is read.
  it("existing holding keeps a Coming app for the demo", async () => {
    const held = (id: string) =>
      vi.fn(async () => ({ addOns: [{ id, active: true, source: "purchase" }] }));
    const off: AddOnId = comingApp ?? "ads_connector";
    expect(await appGate(off, async () => ({ plan }), sourcesFromHoldings(held(off)))).toEqual({
      ok: true,
      via: "purchased",
    });
    const read = held("no_such_app");
    expect(
      await appGate("no_such_app" as AddOnId, async () => ({ plan }), sourcesFromHoldings(read)),
    ).toEqual({ ok: false, reason: "unknown_app" });
    expect(read).not.toHaveBeenCalled();
  });

  it("assertApp lets a trial in and still throws the upgrade prompt without a holding", async () => {
    await expect(
      assertApp(
        app,
        async () => ({ plan }),
        sourcesFromHoldings(async () => holdings("trial")),
      ),
    ).resolves.toBeUndefined();
    await expect(
      assertApp(
        app,
        async () => ({ plan }),
        sourcesFromHoldings(async () => ({ addOns: [] })),
      ),
    ).rejects.toMatchObject({ code: "failed_precondition" });
  });
});

describe("off sale, still held (CTO 28 Nov: keep a holder working, show everyone else Coming)", () => {
  /** The app off sale under test (the catalogue's pick; the Ads connector today). */
  const app: AddOnId = comingApp ?? "ads_connector";
  const holdings = (id: string, source: string | null, active = true): HoldingsAnswer => ({
    addOns: [{ id, active, source }],
  });
  const gate = async (gated: AddOnId, plan: string | null, a: HoldingsAnswer, status?: string) => {
    const read = vi.fn(async () => a);
    const answer = await appGate(gated, async () => ({ plan, status }), sourcesFromHoldings(read));
    return { answer, read };
  };

  it("the catalogue has an app off sale to keep for its holders (the Ads connector)", () => {
    expect(comingApp).toBeDefined();
    expect(ADD_ONS.ads_connector.launchState).toBe("soon");
    expect(heldWhileComing("ads_connector")).toBe(true);
  });

  it("only Coming apps without a DPIA are kept for holders: live and DPIA-bound apps are not", () => {
    expect(dpiaApp).toBeDefined();
    expect(heldWhileComing(includedLive?.app ?? "own_domain")).toBe(false);
    expect(heldWhileComing(dpiaApp ?? "live_streaming")).toBe(false);
    expect(heldWhileComing("own_domain")).toBe(false);
  });

  it("a running purchase or order form opens it as purchased, an operator's grant as operator_grant", async () => {
    for (const plan of [...planIds, null]) {
      expect((await gate(app, plan, holdings(app, "purchase"))).answer).toEqual({
        ok: true,
        via: "purchased",
      });
      expect((await gate(app, plan, holdings(app, "contract"))).answer).toEqual({
        ok: true,
        via: "purchased",
      });
      expect((await gate(app, plan, holdings(app, "operator"))).answer).toEqual({
        ok: true,
        via: "operator_grant",
      });
    }
  });

  it("a non-holder is refused: a trial, a stopped stretch, no source, another app's holding or nothing held", async () => {
    for (const a of [
      holdings(app, "trial"),
      holdings(app, "purchase", false),
      holdings(app, null),
      holdings(app, "gift"),
      holdings("other_app", "purchase"),
      { addOns: [] },
    ])
      expect((await gate(app, "enterprise", a)).answer).toEqual({
        ok: false,
        reason: "not_launched",
      });
  });

  it("a plan that includes it does not open it without a holding", async () => {
    const including = Object.entries(ADD_ONS[app].perPlan)
      .filter(([, on]) => on.kind === "included")
      .map(([p]) => p);
    expect(including.length).toBeGreaterThan(0);
    for (const plan of [...including, null])
      expect((await gate(app, plan, { addOns: [] })).answer).toEqual({
        ok: false,
        reason: "not_launched",
      });
  });

  it("an unknown plan stays refused, and the holdings are not read", async () => {
    const r = await gate(app, null, holdings(app, "purchase"), UNKNOWN_PLAN_STATUS);
    expect(r.answer).toEqual({ ok: false, reason: "not_launched" });
    expect(r.read).not.toHaveBeenCalled();
  });

  it("an app that needs a signed DPIA stays refused whatever is held, and the holdings are not read", async () => {
    if (!dpiaApp) return;
    for (const source of ["purchase", "contract", "operator", "trial"]) {
      const r = await gate(dpiaApp, "enterprise", holdings(dpiaApp, source));
      expect(r.answer).toEqual({ ok: false, reason: "not_launched" });
      expect(r.read).not.toHaveBeenCalled();
    }
  });

  it("a reader that throws closes the seams: refused, never admitted", async () => {
    const read = async (): Promise<HoldingsAnswer> => {
      throw new Error("tenancy down");
    };
    expect(await appGate(app, async () => ({ plan: "pro" }), sourcesFromHoldings(read))).toEqual({
      ok: false,
      reason: "not_launched",
    });
  });

  it("assertApp lets the holder in and tells anyone else it is not available yet", async () => {
    await expect(
      assertApp(
        app,
        async () => ({ plan: "pro" }),
        sourcesFromHoldings(async () => holdings(app, "purchase")),
      ),
    ).resolves.toBeUndefined();
    const e = await assertApp(
      app,
      async () => ({ plan: "enterprise" }),
      sourcesFromHoldings(async () => ({ addOns: [] })),
    ).catch((x) => x);
    expect(e).toMatchObject({ code: "failed_precondition" });
    expect(String(e.message)).toContain("is not available yet");
  });
});

/*
 * Planner by Academorix is included at no extra charge on every plan from Starter up (ACA-1334, CTO ruling 2 Dec). It is
 * named here on purpose: the rest of this file picks apps by their properties, this block pins the ruling itself.
 */
describe("Planner: included on every tier, and an academy that already has it keeps it (ACA-1334)", () => {
  const holdings = (source: string): HoldingsAnswer => ({
    addOns: [{ id: "planner", active: true, source }],
  });

  it.each(planIds)("the %s plan admits it, by the plan", async (p) => {
    expect(appIncludedInPlan("planner", p)).toEqual({ ok: true, via: "plan" });
    expect(await appGate("planner", async () => ({ plan: p }))).toEqual({ ok: true, via: "plan" });
  });

  it("an academy provisioned by sales (no plan record) is admitted, an unknown plan is not", async () => {
    expect(await appGate("planner", async () => ({ plan: null }))).toEqual({
      ok: true,
      via: "provisioned",
    });
    expect(appIncludedInPlan("planner", "retired_plan")).toEqual({
      ok: false,
      reason: "not_included",
    });
  });

  it.each(planIds)(
    "an academy Ops already granted it on %s is admitted by the plan; no seam is asked, so nothing is revoked",
    async (p) => {
      const operatorGrant = vi.fn(async () => true);
      expect(await appGate("planner", async () => ({ plan: p }), { operatorGrant })).toEqual({
        ok: true,
        via: "plan",
      });
      expect(operatorGrant).not.toHaveBeenCalled();
    },
  );

  it("its Ops grant still opens it if a catalogue record ever lists it as not sold", async () => {
    const catalogue = async (): Promise<CatalogueAnswer> => ({
      source: "record",
      addOns: [
        {
          id: "planner",
          perPlan: Object.fromEntries(planIds.map((p) => [p, { kind: "not_sold" }])),
        },
      ],
    });
    const held = sourcesFromHoldings(async () => holdings("operator"));
    expect(
      await appGate("planner", async () => ({ plan: "starter" }), { ...held, catalogue }),
    ).toEqual({ ok: true, via: "operator_grant" });
  });
});
