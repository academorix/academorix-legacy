import { describe, expect, it } from "vitest";

import {
  decisionNeedsReason,
  presenceLockMayBeOn,
  reviewDecisionNeedsReason,
  weakensVisitRules,
} from "../core/checklist";
import { VISIT_EXCEPTION_KINDS, isReauthRequired } from "../index";
import { createFixtureOversightApi } from "../core/fixture/index";
import { AUTHORITIES, failure, key, make } from "../testing/inspection-spine-test-kit";

/*
 * Real-use gate: a change that weakens the control on a visit asks for a second factor; one that keeps or
 * tightens it does not (`weakensVisitRules`, `saveVisitRules`).
 */

const base = {
  presenceLock: "on" as const,
  placeMarginMeters: 150,
  attemptsBeforeNotice: 3,
  reviewSamplePct: 10,
  maxVisitsPerInspectorInARow: 2,
  licenceCodeValidMinutes: 30,
  mysteryExtensionMaxMinutes: 120,
  foreignUnsentMaxDays: 14,
  immediateMeasureSecondPersonHours: 24,
  supervisorCodeMinutes: 15,
  codeAttempts: 5,
  pressWindowHours: 24,
  presenceChallengeMinutes: 5,
  deviceBindingMinutes: 10,
  mysteryRevealDays: 14,
  mysteryChecklistMinutes: 30,
  timeAccountingMonths: 12,
  immediateMeasureHours: 4,
  reportDays: 5,
};

describe("what weakens the rules for visits", () => {
  it("is the lock turned off, a wider margin, more attempts, a smaller sample or more visits in a row", () => {
    for (const change of [
      { presenceLock: "off" as const },
      { placeMarginMeters: 151 },
      { attemptsBeforeNotice: 4 },
      { reviewSamplePct: 9 },
      { maxVisitsPerInspectorInARow: 3 },
      { licenceCodeValidMinutes: 31 },
      { mysteryExtensionMaxMinutes: 121 },
      { foreignUnsentMaxDays: 15 },
      { immediateMeasureSecondPersonHours: 25 },
      { supervisorCodeMinutes: 16 },
      { codeAttempts: 6 },
      { pressWindowHours: 25 },
      { presenceChallengeMinutes: 6 },
      { deviceBindingMinutes: 11 },
      { mysteryRevealDays: 13 },
      { mysteryChecklistMinutes: 31 },
      { timeAccountingMonths: 11 },
      { immediateMeasureHours: 3 },
      { reportDays: 6 },
    ])
      expect(weakensVisitRules(base, { ...base, ...change }), JSON.stringify(change)).toBe(true);
  });

  it("is not no change, turning the lock on, a narrower margin, fewer attempts, a bigger sample or fewer visits in a row", () => {
    expect(weakensVisitRules(base, base)).toBe(false);
    expect(weakensVisitRules({ ...base, presenceLock: "off" }, base)).toBe(false);
    for (const change of [
      { placeMarginMeters: 100 },
      { attemptsBeforeNotice: 2 },
      { reviewSamplePct: 20 },
      { maxVisitsPerInspectorInARow: 1 },
      { licenceCodeValidMinutes: 10 },
      { mysteryExtensionMaxMinutes: 60 },
      { foreignUnsentMaxDays: 7 },
      { immediateMeasureSecondPersonHours: 12 },
      { supervisorCodeMinutes: 10 },
      { codeAttempts: 4 },
      { mysteryRevealDays: 21 },
      { mysteryChecklistMinutes: 20 },
      { timeAccountingMonths: 24 },
      { immediateMeasureHours: 8 },
      { reportDays: 3 },
    ])
      expect(weakensVisitRules(base, { ...base, ...change }), JSON.stringify(change)).toBe(false);
  });
});

describe("the weakening rule fails closed", () => {
  it("counts a missing, NaN or unexpected value as a weakening, never as a free pass", () => {
    const bad = (change: object) => ({ ...base, ...change }) as unknown as typeof base;
    for (const change of [
      { presenceLock: undefined },
      { presenceLock: "disabled" },
      { placeMarginMeters: undefined },
      { attemptsBeforeNotice: Number.NaN },
      { reviewSamplePct: undefined },
      { codeAttempts: "6" },
    ])
      expect(weakensVisitRules(base, bad(change)), JSON.stringify(change)).toBe(true);
    // The same values on the "before" side are not trusted either: nothing is let through for what is not known.
    expect(weakensVisitRules(bad({ codeAttempts: undefined }), base)).toBe(true);
    // A lock that was off may stay off and a strengthening change is still free.
    expect(
      weakensVisitRules({ ...base, presenceLock: "off" }, { ...base, presenceLock: "off" }),
    ).toBe(false);
    expect(weakensVisitRules(base, { ...base })).toBe(false);
  });
});

describe.each(AUTHORITIES)("saving the rules for visits (%s)", (authorityId) => {
  it("asks for a fresh step-up to turn the lock off, and not to turn it on", async () => {
    const t = make(authorityId);
    await t.official("head_of_licensing");
    await t.api.demo!.setDemoAuth({ stepUp: "stale", idempotencyKey: key() });
    // Tightening (or keeping) the control is never asked for a second factor, whatever the proof's age.
    const first = await t.api.getVisitRules();
    const tightened = await t.api.saveVisitRules({
      revision: first.revision,
      presenceLock: "on",
      idempotencyKey: key(),
    });
    expect(tightened.presenceLock).toBe("on");
    // Loosening it is refused until the person proves themselves again.
    const refused = await failure(() =>
      t.api.saveVisitRules({
        revision: tightened.revision,
        presenceLock: "off",
        idempotencyKey: key(),
      }),
    );
    expect(isReauthRequired(refused)).toBe(true);
    expect((await t.api.getVisitRules()).presenceLock).toBe("on");
  });
});

describe("the presence lock and the proof of the device", () => {
  it("may be on only with a real proof of the device", () => {
    expect(presenceLockMayBeOn("device")).toBe(true);
    expect(presenceLockMayBeOn("simulated")).toBe(false);
  });
});

describe.each(AUTHORITIES)("switching the presence lock on (%s)", (authorityId) => {
  const world = async (deviceProof?: "simulated" | "device") => {
    const t = make(authorityId, deviceProof ? { deviceProof } : {});
    await t.official("head_of_licensing");
    return t;
  };

  it("is refused while only the simulated proof exists, and the rest of the rules still save", async () => {
    const t = await world("simulated");
    const rules = await t.api.getVisitRules();
    expect(rules.deviceProof).toBe("simulated");
    expect(rules.presenceLock).toBe("off");
    const refused = await failure(() =>
      t.api.saveVisitRules({ revision: rules.revision, presenceLock: "on", idempotencyKey: key() }),
    );
    expect(refused.code).toBe("failed_precondition");
    expect(refused.reason).toBe("simulated_proof_only");
    expect((await t.api.getVisitRules()).presenceLock).toBe("off");
    // Another rule saves, and "off" asked for again is not a switching on.
    const saved = await t.api.saveVisitRules({
      revision: rules.revision,
      presenceLock: "off",
      reviewSamplePct: 20,
      idempotencyKey: key(),
    });
    expect(saved.reviewSamplePct).toBe(20);
    expect(saved.presenceLock).toBe("off");
  });

  it("is what the fixture does by default, with no option at all", async () => {
    const api = createFixtureOversightApi({ latencyMs: 0, authorityId });
    const [official] = (await api.demo!.listDemoOfficials()).filter(
      (o) => o.role === "head_of_licensing",
    );
    await api.demo!.signInAs({ officialId: official!.id, idempotencyKey: key() });
    const rules = await api.getVisitRules();
    expect(rules.deviceProof).toBe("simulated");
    const refused = await failure(() =>
      api.saveVisitRules({ revision: rules.revision, presenceLock: "on", idempotencyKey: key() }),
    );
    expect(refused.reason).toBe("simulated_proof_only");
  });

  it("is allowed with a real proof of the device", async () => {
    const t = await world("device");
    const rules = await t.api.getVisitRules();
    expect(rules.deviceProof).toBe("device");
    const saved = await t.api.saveVisitRules({
      revision: rules.revision,
      presenceLock: "on",
      idempotencyKey: key(),
    });
    expect(saved.presenceLock).toBe("on");
  });
});

describe("which decisions on an exception need a reason", () => {
  it("are an approved start, an accepted place, a dismissed closure and a lifted measure, and no other", () => {
    const needing = new Set([
      "start_approval:approve",
      "place_proposal:accept",
      "appears_permanently_closed:dismiss",
      "incident_measure:lift",
    ]);
    for (const kind of VISIT_EXCEPTION_KINDS)
      for (const decision of [
        undefined,
        "approve",
        "accept",
        "reject",
        "confirm",
        "dismiss",
        "lift",
        "acknowledge",
      ])
        expect(decisionNeedsReason(kind, decision), `${kind} ${decision}`).toBe(
          kind === "start_approval" || needing.has(`${kind}:${decision}`),
        );
  });
});

describe("which decisions on a visit's review need a reason", () => {
  it("are a follow-up, an escalation, and an acceptance of a tamper or off-site flag", () => {
    for (const decision of ["needs_follow_up", "escalated"])
      expect(reviewDecisionNeedsReason(decision, [])).toBe(true);
    expect(reviewDecisionNeedsReason("accepted", [])).toBe(false);
    expect(reviewDecisionNeedsReason("accepted", ["fast_answers", "random_sample"])).toBe(false);
    expect(reviewDecisionNeedsReason("accepted", ["tamper_signal"])).toBe(true);
    expect(reviewDecisionNeedsReason("accepted", ["fast_answers", "off_site_start"])).toBe(true);
  });
});

describe.each(AUTHORITIES)("the policy numbers are settings with defaults (%s)", (authorityId) => {
  it("start at their defaults, stay inside their ranges, and loosening one asks for a second factor", async () => {
    const t = make(authorityId);
    await t.official("head_of_licensing");
    const rules = await t.api.getVisitRules();
    expect(rules).toMatchObject({
      licenceCodeValidMinutes: 30,
      mysteryExtensionMaxMinutes: 120,
      foreignUnsentMaxDays: 14,
      immediateMeasureHours: 4,
      immediateMeasureSecondPersonHours: 24,
      supervisorCodeMinutes: 15,
      codeAttempts: 5,
      pressWindowHours: 24,
      presenceChallengeMinutes: 5,
      deviceBindingMinutes: 10,
    });
    const tooLong = await failure(() =>
      t.api.saveVisitRules({
        revision: rules.revision,
        foreignUnsentMaxDays: 31,
        idempotencyKey: key(),
      }),
    );
    expect(tooLong.code).toBe("invalid_argument");
    expect(tooLong.details.map((d) => d.field)).toEqual(["foreignUnsentMaxDays"]);
    // Tightening needs no second factor, loosening does.
    await t.api.demo!.setDemoAuth({ stepUp: "stale", idempotencyKey: key() });
    const tighter = await t.api.saveVisitRules({
      revision: rules.revision,
      licenceCodeValidMinutes: 10,
      mysteryExtensionMaxMinutes: 60,
      foreignUnsentMaxDays: 7,
      idempotencyKey: key(),
    });
    expect(tighter).toMatchObject({
      licenceCodeValidMinutes: 10,
      mysteryExtensionMaxMinutes: 60,
      foreignUnsentMaxDays: 7,
    });
    const looser = await failure(() =>
      t.api.saveVisitRules({
        revision: tighter.revision,
        licenceCodeValidMinutes: 60,
        idempotencyKey: key(),
      }),
    );
    expect(isReauthRequired(looser)).toBe(true);
    // A mystery visit revealed sooner is a loosening too (a longer wait is not).
    const sooner = await failure(() =>
      t.api.saveVisitRules({
        revision: tighter.revision,
        mysteryRevealDays: 7,
        idempotencyKey: key(),
      }),
    );
    expect(isReauthRequired(sooner)).toBe(true);
    const later = await t.api.saveVisitRules({
      revision: tighter.revision,
      mysteryRevealDays: 30,
      idempotencyKey: key(),
    });
    expect(later.mysteryRevealDays).toBe(30);
    // A measure that ends sooner and a report that may come later are loosenings too.
    for (const change of [{ immediateMeasureHours: 2 }, { reportDays: 10 }]) {
      const refused = await failure(() =>
        t.api.saveVisitRules({ revision: later.revision, ...change, idempotencyKey: key() }),
      );
      expect(isReauthRequired(refused), JSON.stringify(change)).toBe(true);
    }
    const stronger = await t.api.saveVisitRules({
      revision: later.revision,
      immediateMeasureHours: 8,
      reportDays: 3,
      idempotencyKey: key(),
    });
    expect(stronger).toMatchObject({ immediateMeasureHours: 8, reportDays: 3 });
  });
});
