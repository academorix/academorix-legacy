import { describe, expect, it } from "vitest";

import {
  consentAnswerFrom,
  consentQuestions,
  deliveryOutcome,
  moduleAnswerFrom,
  moduleQuestions,
  planFanout,
  type FanoutDelivery,
  type FanoutTarget,
} from "../modules/wearables/functions/webhook-fanout.function";

/*
 * The webhook fan-out × family consent matrix (ACA-2630 r7, production-blocking). One Footbar
 * delivery reaches every academy holding that Footbar user; the first-use family consent (owner
 * decision of 27 Nov 2026) is decided per academy and per child before anything is imported, and a
 * consent skip in one academy is never hidden by another academy's import. Pure: no Encore, no I/O.
 */

const create: FanoutDelivery = { kind: "session", aspect: "create", sessionId: 90377 };
const update: FanoutDelivery = { kind: "session", aspect: "update", sessionId: 90377 };
const destroy: FanoutDelivery = { kind: "session", aspect: "destroy", sessionId: 90377 };
const deauthorized: FanoutDelivery = { kind: "deauthorized", aspect: null, sessionId: null };
const userUpdate: FanoutDelivery = { kind: "user_update", aspect: null, sessionId: null };

const live = (tenantId: string, athleteId: string, status = "connected"): FanoutTarget => ({
  tenantId,
  connectionId: `con_${tenantId}_${athleteId}`,
  connection: { status, athleteId },
});
const gone = (tenantId: string): FanoutTarget => ({
  tenantId,
  connectionId: `con_${tenantId}`,
  connection: null,
});

/** The consent answers as safety would give them: per academy, the athletes allowed there. */
const answers = (given: Record<string, string[]>) =>
  consentAnswerFrom(new Map(Object.entries(given).map(([t, ids]) => [t, new Set(ids)])));

describe("each academy's step is decided per academy, per child", () => {
  it("consent in both academies: both import", () => {
    const targets = [live("ten_a", "ath_1"), live("ten_b", "ath_2")];
    expect(planFanout(create, targets, answers({ ten_a: ["ath_1"], ten_b: ["ath_2"] }))).toEqual([
      "import",
      "import",
    ]);
  });

  it("consent in academy A only: A imports, B skips the child", () => {
    const targets = [live("ten_a", "ath_1"), live("ten_b", "ath_2")];
    expect(planFanout(create, targets, answers({ ten_a: ["ath_1"] }))).toEqual([
      "import",
      "skipped_family_consent",
    ]);
    // Order does not matter: the skipped academy first, the importing one second.
    expect(planFanout(create, [...targets].reverse(), answers({ ten_a: ["ath_1"] }))).toEqual([
      "skipped_family_consent",
      "import",
    ]);
  });

  it("consent in neither academy: nothing is imported anywhere", () => {
    const targets = [live("ten_a", "ath_1"), live("ten_b", "ath_2")];
    expect(planFanout(create, targets, answers({}))).toEqual([
      "skipped_family_consent",
      "skipped_family_consent",
    ]);
    expect(planFanout(update, targets, answers({}))).toEqual([
      "skipped_family_consent",
      "skipped_family_consent",
    ]);
  });

  it("one academy's consent never stands for another academy holding the same child id", () => {
    const targets = [live("ten_a", "ath_1"), live("ten_b", "ath_1")];
    expect(planFanout(create, targets, answers({ ten_a: ["ath_1"] }))).toEqual([
      "import",
      "skipped_family_consent",
    ]);
    expect(planFanout(create, targets, answers({ ten_b: ["ath_1"] }))).toEqual([
      "skipped_family_consent",
      "import",
    ]);
  });

  it("consent for a sibling in the same academy does not cover the child", () => {
    const targets = [live("ten_a", "ath_1"), live("ten_a", "ath_2")];
    expect(planFanout(create, targets, answers({ ten_a: ["ath_2"] }))).toEqual([
      "skipped_family_consent",
      "import",
    ]);
  });

  it("a link that is not live imports nothing, whatever the consent", () => {
    const targets = [live("ten_a", "ath_1", "revoked"), gone("ten_b"), live("ten_c", "ath_3")];
    expect(planFanout(create, targets, answers({ ten_a: ["ath_1"], ten_c: ["ath_3"] }))).toEqual([
      "none",
      "none",
      "import",
    ]);
  });

  it("removals need no consent: a deauthorization revokes, a destroyed session is deleted", () => {
    const targets = [live("ten_a", "ath_1"), live("ten_b", "ath_2"), gone("ten_c")];
    expect(planFanout(deauthorized, targets, answers({}))).toEqual(["revoke", "revoke", "none"]);
    expect(planFanout(destroy, targets, answers({}))).toEqual(["destroy", "destroy", "none"]);
  });

  it("a delivery with nothing to fetch does nothing", () => {
    const targets = [live("ten_a", "ath_1")];
    expect(planFanout(userUpdate, targets, answers({ ten_a: ["ath_1"] }))).toEqual(["none"]);
    expect(
      planFanout({ ...create, sessionId: null }, targets, answers({ ten_a: ["ath_1"] })),
    ).toEqual(["none"]);
  });
});

describe("consent is asked for every importing academy before any import", () => {
  it("one question per academy, naming only that academy's children, once each", () => {
    const targets = [
      live("ten_a", "ath_1"),
      live("ten_b", "ath_2"),
      live("ten_a", "ath_1"),
      live("ten_a", "ath_4"),
      live("ten_c", "ath_3", "revoked"),
      gone("ten_d"),
    ];
    expect(Object.fromEntries(consentQuestions(create, targets))).toEqual({
      ten_a: ["ath_1", "ath_4"],
      ten_b: ["ath_2"],
    });
  });

  it("removals and deliveries with nothing to fetch ask nothing", () => {
    const targets = [live("ten_a", "ath_1"), live("ten_b", "ath_2")];
    expect(consentQuestions(deauthorized, targets).size).toBe(0);
    expect(consentQuestions(destroy, targets).size).toBe(0);
    expect(consentQuestions(userUpdate, targets).size).toBe(0);
  });

  it("an academy safety did not answer for counts as no consent (fails closed)", () => {
    const ask = answers({ ten_a: ["ath_1"] });
    expect(ask("ten_a", "ath_1")).toBe(true);
    expect(ask("ten_b", "ath_1")).toBe(false);
    expect(ask("ten_a", "ath_9")).toBe(false);
  });
});

describe("the delivery's outcome never hides a consent skip", () => {
  it("a skip in one academy wins over an import in another, in either order", () => {
    expect(deliveryOutcome(2, ["processed", "skipped_family_consent"])).toBe(
      "skipped_family_consent",
    );
    expect(deliveryOutcome(2, ["skipped_family_consent", "processed"])).toBe(
      "skipped_family_consent",
    );
  });

  it("a skip wins over a budget deferral and a removal", () => {
    expect(deliveryOutcome(3, ["deferred_budget", "skipped_family_consent", "none"])).toBe(
      "skipped_family_consent",
    );
  });

  it("an import anywhere, and no skip, is processed even when another academy was deferred", () => {
    expect(deliveryOutcome(2, ["deferred_budget", "processed"])).toBe("processed");
    expect(deliveryOutcome(2, ["processed", "processed"])).toBe("processed");
  });

  it("only deferrals read deferred_budget; removals or nothing to do read processed", () => {
    expect(deliveryOutcome(2, ["deferred_budget", "none"])).toBe("deferred_budget");
    expect(deliveryOutcome(2, ["none", "none"])).toBe("processed");
  });

  it("no academy holds the Footbar user: unknown_user", () => {
    expect(deliveryOutcome(0, [])).toBe("unknown_user");
  });
});

describe("an academy with wearables off: accepted and dropped (ACA-3064)", () => {
  const everyone = answers({ t1: ["a1"], t2: ["a2"] });
  const onlyT2 = moduleAnswerFrom(new Set(["t2"]));

  it("imports nothing where the module is off; the other academy imports as before", () => {
    expect(planFanout(create, [live("t1", "a1"), live("t2", "a2")], everyone, onlyT2)).toEqual([
      "skipped_module_off",
      "import",
    ]);
    expect(planFanout(update, [live("t1", "a1")], everyone, moduleAnswerFrom(new Set()))).toEqual([
      "skipped_module_off",
    ]);
  });

  it("asks no family consent where the module is off", () => {
    const asked = consentQuestions(create, [live("t1", "a1"), live("t2", "a2")], onlyT2);
    expect([...asked.keys()]).toEqual(["t2"]);
  });

  it("asks the module only for academies an import could reach", () => {
    expect(moduleQuestions(create, [live("t1", "a1"), gone("t2"), live("t1", "a3")])).toEqual([
      "t1",
    ]);
    expect(moduleQuestions(deauthorized, [live("t1", "a1")])).toEqual([]);
    expect(moduleQuestions(destroy, [live("t1", "a1")])).toEqual([]);
  });

  it("a removal still runs with the module off: it only takes away", () => {
    const off = moduleAnswerFrom(new Set());
    expect(planFanout(deauthorized, [live("t1", "a1")], everyone, off)).toEqual(["revoke"]);
    expect(planFanout(destroy, [live("t1", "a1")], everyone, off)).toEqual(["destroy"]);
  });

  it("without a module answer every academy is on (the plan before ACA-3064)", () => {
    expect(planFanout(create, [live("t1", "a1")], everyone)).toEqual(["import"]);
  });

  it("a dropped academy never hides another academy's consent skip", () => {
    expect(deliveryOutcome(2, ["none", "skipped_family_consent"])).toBe("skipped_family_consent");
    expect(deliveryOutcome(1, ["none"])).toBe("processed");
  });
});
