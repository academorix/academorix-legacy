import { describe, expect, it } from "vitest";

import { handshakeCodeOf } from "../core/fixture/demo-proofs";
import { publicCodeOf } from "../core/fixture/handshake";
import { licenceCodeOf } from "../core/fixture/presence";
import {
  AUTHORITIES,
  BROWSER,
  NEXT,
  ON_SITE,
  PHONE,
  ROUTINE,
  failure,
  items,
  key,
  make,
  type World,
} from "../testing/inspection-spine-test-kit";
import {
  OVERSIGHT_METHOD_DOMAINS,
  OVERSIGHT_STEP_UP,
  OVERSIGHT_WRITES,
  PRESENCE_CASES,
  type ItemAnswer,
} from "../index";

/*
 * The inspection spine, wave 1 (OVERSIGHT-INSPECTION-IMPACT.md sections 3.5 to 3.10): the proof of presence and
 * the sixteen ways through the lock, bound devices, visit mode, incidents, the rules for visits, the
 * review of visits, the handshake and the receipt, and the mystery visit. Written against `OversightApi`
 * and run for both sample authorities.
 */

const WRITES = [
  "issuePresenceChallenge",
  "stampVisit",
  "confirmPlaceByCode",
  "proposeVisitPlace",
  "decideVisitPlace",
  "recordAttemptedVisit",
  "reportVisitException",
  "decideVisitException",
  "cannotMakeVisit",
  "declareConflict",
  "requestSupervisorApproval",
  "approveVisitStart",
  "rescheduleVisit",
  "beginDeviceBinding",
  "completeDeviceBinding",
  "requestRebind",
  "approveRebind",
  "recordVisitEvents",
  "pauseVisit",
  "resumeVisit",
  "requestHelp",
  "reportIncident",
  "saveVisitRules",
  "decideVisitReview",
  "beginHandshake",
  "skipHandshake",
  "lookupHandshake",
  "confirmHandshake",
  "refuseHandshake",
  "requestPublicHandshakeCode",
  "completePublicHandshake",
  "signReceived",
  "planMysteryVisit",
  "submitMysteryChecklist",
  "extendMysteryChecklist",
  "revealMystery",
] as const;
const READS = [
  "checkPlace",
  "listVisitExceptions",
  "listBoundDevices",
  "getVisitTimeline",
  "getVisitTime",
  "getPackTimings",
  "getVisitRules",
  "listVisitReviews",
  "getVisitReceipt",
  "listMysteryScenarios",
  "listMysteryVisits",
  "getMysteryReveal",
] as const;

const representative = { role: "reception", displayName: "Maha" } as const;
const outcome = (answer: "met" | "not_met"): ItemAnswer => ({ kind: "outcome", answer });

/** The place of a visit, from its pack, as a position the phone gives. */
async function placeOf(t: World, inspectionId: string, offsetDegrees = 0) {
  const pack = await t.api.getVisitPack({ inspectionId });
  return {
    at: [pack.place.at[0] + offsetDegrees, pack.place.at[1]] as [number, number],
    accuracyM: 8,
  };
}

/** The supervisor turns the presence lock on. */
async function lockOn(t: World) {
  await t.official("head_of_licensing");
  const rules = await t.api.getVisitRules();
  await t.api.saveVisitRules({
    revision: rules.revision,
    presenceLock: "on",
    idempotencyKey: key(),
  });
}

describe("the registry of the spine", () => {
  it("lists the calls, the writes as writes, and the steps-up of the second person's decisions", () => {
    for (const m of WRITES) expect(OVERSIGHT_WRITES, m).toContain(m);
    for (const m of READS) expect(OVERSIGHT_WRITES, m).not.toContain(m);
    expect(OVERSIGHT_METHOD_DOMAINS.issuePresenceChallenge).toBe("session");
    expect(OVERSIGHT_METHOD_DOMAINS.lookupHandshake).toBe("academySide");
    expect(OVERSIGHT_METHOD_DOMAINS.saveVisitRules).toBe("settings");
    expect(OVERSIGHT_STEP_UP).toMatchObject({
      approveVisitStart: "approval",
      planMysteryVisit: "approval",
      approveRebind: "approval",
      beginDeviceBinding: "security_setting",
      completeDeviceBinding: "security_setting",
    });
    expect(PRESENCE_CASES).toHaveLength(16);
  });
});

describe.each(AUTHORITIES)("the proof of presence (%s)", (authorityId) => {
  it("stamps an event at the place: who, where and when, with no biometric in it", async () => {
    const t = make(authorityId);
    await t.official("inspector");
    const place = await placeOf(t, ON_SITE);
    const stamp = await t.stamp(ON_SITE, "start", { place });
    expect(stamp).toMatchObject({
      kind: "start",
      place: "at_place",
      distanceM: 0,
      accuracyM: 8,
      assurance: "native_attested",
      startAllowed: true,
      flags: [],
    });
    expect(stamp.serverReceivedAt).toBe(t.iso());
    expect(JSON.stringify(stamp)).not.toMatch(/face|finger|biometric(?!s_changed)/i);
  });

  it("works once per challenge, answers a repeated sequence number with the first stamp and refuses a late one", async () => {
    const t = make(authorityId);
    await t.official("inspector");
    const place = await placeOf(t, ON_SITE);
    const ch = await t.api.issuePresenceChallenge({
      purpose: "start",
      inspectionId: ON_SITE,
      idempotencyKey: key(),
    });
    const input = {
      inspectionId: ON_SITE,
      kind: "start" as const,
      challengeId: ch.challengeId,
      assertion: `demo-assertion:${PHONE[0]}:${ch.challenge}`,
      place,
      method: "position" as const,
      deviceTime: t.iso(),
      seq: 1,
      idempotencyKey: key(),
    };
    const first = await t.api.stampVisit(input);
    const again = await t.api.stampVisit({ ...input, idempotencyKey: key() });
    expect(again.stampId).toBe(first.stampId);
    const reused = await failure(() =>
      t.api.stampVisit({ ...input, seq: 2, idempotencyKey: key() }),
    );
    expect(reused.reason).toBe("challenge_used");
    const late = await t.api.issuePresenceChallenge({
      purpose: "close",
      inspectionId: ON_SITE,
      idempotencyKey: key(),
    });
    t.advance(6 * 60_000);
    const expired = await failure(() =>
      t.api.stampVisit({
        ...input,
        kind: "close",
        challengeId: late.challengeId,
        assertion: `demo-assertion:${PHONE[0]}:${late.challenge}`,
        seq: 3,
        deviceTime: t.iso(),
        idempotencyKey: key(),
      }),
    );
    expect(expired.reason).toBe("challenge_expired");
  });

  it("refuses a proof that does not match: another phone's, a made-up one, and a challenge of another kind", async () => {
    const t = make(authorityId);
    await t.official("inspector");
    const place = await placeOf(t, ON_SITE);
    const other = await failure(() => t.stamp(ON_SITE, "start", { place }, PHONE[1]));
    expect(other.code).toBe("permission_denied");
    expect(other.reason).toBe("assertion_invalid");
    const ch = await t.api.issuePresenceChallenge({
      purpose: "start",
      inspectionId: ON_SITE,
      idempotencyKey: key(),
    });
    const made = await failure(() =>
      t.api.stampVisit({
        inspectionId: ON_SITE,
        kind: "start",
        challengeId: ch.challengeId,
        assertion: "made-up",
        place,
        method: "position",
        deviceTime: t.iso(),
        seq: 1,
        idempotencyKey: key(),
      }),
    );
    expect(made.reason).toBe("assertion_invalid");
    const wrongKind = await failure(() =>
      t.api.stampVisit({
        inspectionId: ON_SITE,
        kind: "close",
        challengeId: ch.challengeId,
        assertion: `demo-assertion:${PHONE[0]}:${ch.challenge}`,
        place,
        method: "position",
        deviceTime: t.iso(),
        seq: 1,
        idempotencyKey: key(),
      }),
    );
    expect(wrongKind.reason).toBe("assertion_invalid");
  });

  it("signs an evidence or a close stamp made with no signal with the pack's challenge of its own purpose only", async () => {
    const t = make(authorityId);
    await t.official("inspector");
    const place = await placeOf(t, ON_SITE);
    const pack = await t.api.getVisitPack({ inspectionId: ON_SITE });
    const of = (purpose: "start" | "evidence" | "close") => {
      const found = pack.challenges.find((c) => c.purpose === purpose);
      if (!found) throw new Error(`the pack holds no ${purpose} challenge`);
      return found;
    };
    const offlineStamp = (
      kind: "evidence" | "close",
      ch: { challengeId: string; challenge: string },
      seq: number,
    ) =>
      t.api.stampVisit({
        inspectionId: ON_SITE,
        kind,
        challengeId: ch.challengeId,
        assertion: `demo-assertion:${PHONE[0]}:${ch.challenge}`,
        place,
        method: "position",
        deviceTime: t.iso(),
        seq,
        signals: { attestation: "unavailable", offline: true },
        idempotencyKey: key(),
      });
    const evidence = await offlineStamp("evidence", of("evidence"), 1);
    expect(evidence.flags).toContain("offline");
    const close = await offlineStamp("close", of("close"), 2);
    expect(close.flags).toContain("offline");
    // A start's challenge never signs an evidence stamp, and an evidence one never signs the close.
    const startsOne = await failure(() => offlineStamp("evidence", of("start"), 3));
    expect(startsOne.reason).toBe("assertion_invalid");
    const used = await failure(() => offlineStamp("close", of("evidence"), 4));
    expect(used.reason).toBe("assertion_invalid");
  });

  it("gives a browser the weaker assurance, flagged, and never blocks on it", async () => {
    const t = make(authorityId);
    await t.official("inspector");
    const place = await placeOf(t, ON_SITE);
    const stamp = await t.stamp(ON_SITE, "start", { place }, BROWSER[0]);
    expect(stamp.assurance).toBe("web_passkey");
    expect(stamp.flags).toContain("web_assurance");
    expect(stamp.startAllowed).toBe(true);
  });

  it("flags a start off site and, with the lock off, still lets it go on", async () => {
    const t = make(authorityId);
    await t.official("inspector");
    const place = await placeOf(t, ON_SITE, 0.01);
    const stamp = await t.stamp(ON_SITE, "start", { place });
    expect(stamp).toMatchObject({ place: "off_site", startAllowed: true });
    expect(stamp.flags).toContain("off_site");
    expect(stamp.distanceM!).toBeGreaterThan(500);
  });

  it("says no to a start off site once the supervisor has turned the lock on, and yes at the place", async () => {
    const t = make(authorityId);
    await lockOn(t);
    await t.official("inspector", 1);
    const far = await t.stamp(NEXT, "start", { place: await placeOf(t, NEXT, 0.01) }, PHONE[1]);
    expect(far).toMatchObject({ place: "off_site", startAllowed: false });
    const none = await failure(() =>
      t.api.startVisit({ inspectionId: NEXT, idempotencyKey: key() }),
    );
    expect(none.reason).toBe("place_not_confirmed");
    const refused = await failure(() =>
      t.api.startVisit({ inspectionId: NEXT, stampId: far.stampId, idempotencyKey: key() }),
    );
    expect(refused.reason).toBe("place_not_confirmed");
    const here = await t.stamp(NEXT, "start", { place: await placeOf(t, NEXT), seq: 2 }, PHONE[1]);
    expect(here.startAllowed).toBe(true);
    const started = await t.api.startVisit({
      inspectionId: NEXT,
      stampId: here.stampId,
      idempotencyKey: key(),
    });
    expect(started.state).toBe("in_progress");
    expect(started.presence).toMatchObject({
      lock: "on",
      startAllowed: true,
      place: "at_place",
      stampId: here.stampId,
    });
  });

  it("takes only a start stamp to start", async () => {
    const t = make(authorityId);
    await t.official("inspector", 1);
    const evidence = await t.stamp(NEXT, "evidence", { place: await placeOf(t, NEXT) }, PHONE[1]);
    const bad = await failure(() =>
      t.api.startVisit({ inspectionId: NEXT, stampId: evidence.stampId, idempotencyKey: key() }),
    );
    expect(bad.code).toBe("invalid_argument");
  });

  it("says how far the inspector is and whether the start is unlocked, and records nothing", async () => {
    const t = make(authorityId);
    await t.official("inspector");
    const near = await t.api.checkPlace({
      inspectionId: ON_SITE,
      place: await placeOf(t, ON_SITE),
    });
    expect(near).toMatchObject({
      state: "at_place",
      distanceM: 0,
      marginM: 150,
      canStart: true,
      lock: "off",
    });
    const far = await t.api.checkPlace({
      inspectionId: ON_SITE,
      place: await placeOf(t, ON_SITE, 0.01),
    });
    expect(far.state).toBe("off_site");
    expect(far.navigateTo).toHaveLength(2);
    expect(
      (
        await failure(() =>
          t.api.checkPlace({ inspectionId: ON_SITE, place: { at: [181, 0], accuracyM: 1 } }),
        )
      ).code,
    ).toBe("invalid_argument");
    await lockOn(t);
    await t.official("inspector");
    expect(
      (await t.api.checkPlace({ inspectionId: ON_SITE, place: await placeOf(t, ON_SITE, 0.01) }))
        .canStart,
    ).toBe(false);
  });

  it("starts by the code on the academy's own display when the signal is weak, and not without it", async () => {
    const t = make(authorityId);
    await lockOn(t);
    await t.official("inspector", 1);
    const far = await placeOf(t, NEXT, 0.05);
    const without = await failure(() =>
      t.stamp(NEXT, "start", { method: "licence_code", place: far }, PHONE[1]),
    );
    expect(without.reason).toBe("code_not_confirmed");
    const wrong = await failure(() =>
      t.api.confirmPlaceByCode({ inspectionId: NEXT, code: "000000", idempotencyKey: key() }),
    );
    expect(wrong.code).toBe("permission_denied");
    expect(wrong.reason).toBe("code_invalid");
    const proof = await t.api.confirmPlaceByCode({
      inspectionId: NEXT,
      code: licenceCodeOf({ academy: "falcons", branch: 0 }, t.clock.at),
      idempotencyKey: key(),
    });
    expect(proof.attemptsLeft).toBe(4);
    const stamp = await t.stamp(
      NEXT,
      "start",
      { method: "licence_code", place: far, seq: 2 },
      PHONE[1],
    );
    expect(stamp).toMatchObject({ place: "by_code", startAllowed: true });
    // The confirmation proves the place for a while only: a later stamp asks for the code again.
    // How long is the authority's setting (default 30 minutes), read by the inspector like every rule.
    const valid = (await t.api.getVisitRules()).licenceCodeValidMinutes;
    expect(valid).toBe(30);
    const half = (valid * 60_000) / 2;
    t.advance(half);
    await t.api.extendSession();
    t.advance(half + 60_000);
    const later = await failure(() =>
      t.stamp(NEXT, "close", { method: "licence_code", place: far, seq: 3 }, PHONE[1]),
    );
    expect(later.reason).toBe("code_not_confirmed");
  });

  it("locks the code after five wrong tries", async () => {
    const t = make(authorityId);
    await t.official("inspector", 1);
    for (let n = 0; n < 5; n += 1)
      await failure(() =>
        t.api.confirmPlaceByCode({ inspectionId: NEXT, code: "000000", idempotencyKey: key() }),
      );
    const locked = await failure(() =>
      t.api.confirmPlaceByCode({
        inspectionId: NEXT,
        code: licenceCodeOf({ academy: "falcons", branch: 0 }, t.clock.at),
        idempotencyKey: key(),
      }),
    );
    expect(locked.reason).toBe("code_attempts");
  });

  it("locks the code after the tries the authority's setting allows, five by default", async () => {
    const t = make(authorityId);
    await t.official("head_of_licensing");
    const rules = await t.api.getVisitRules();
    expect(rules.codeAttempts).toBe(5);
    // Tightening is a setting like any other and needs no second factor.
    await t.api.saveVisitRules({
      revision: rules.revision,
      codeAttempts: 3,
      idempotencyKey: key(),
    });
    await t.official("inspector", 1);
    for (let n = 0; n < 3; n += 1)
      await failure(() =>
        t.api.confirmPlaceByCode({ inspectionId: NEXT, code: "000000", idempotencyKey: key() }),
      );
    const locked = await failure(() =>
      t.api.confirmPlaceByCode({
        inspectionId: NEXT,
        code: licenceCodeOf({ academy: "falcons", branch: 0 }, t.clock.at),
        idempotencyKey: key(),
      }),
    );
    expect(locked.reason).toBe("code_attempts");
  });

  it("lets a stamp's challenge and a phone's binding live as long as the authority's settings say (5 and 10 minutes by default)", async () => {
    const t = make(authorityId);
    await t.official("head_of_licensing");
    const rules = await t.api.getVisitRules();
    expect([rules.presenceChallengeMinutes, rules.deviceBindingMinutes]).toEqual([5, 10]);
    await t.api.saveVisitRules({
      revision: rules.revision,
      presenceChallengeMinutes: 2,
      idempotencyKey: key(),
    });
    await t.official("inspector");
    const ch = await t.api.issuePresenceChallenge({
      purpose: "start",
      inspectionId: ON_SITE,
      idempotencyKey: key(),
    });
    expect(Date.parse(ch.expiresAt) - t.clock.at).toBe(2 * 60_000);
  });

  it("starts with a supervisor's one-time code and a reason, once", async () => {
    const t = make(authorityId);
    await t.official("inspector", 1);
    const ask = await t.api.requestSupervisorApproval({
      inspectionId: NEXT,
      reason: "The signal is weak and the place is hard to reach.",
      idempotencyKey: key(),
    });
    expect(ask).toMatchObject({ kind: "start_approval", state: "open" });
    const twice = await failure(() =>
      t.api.requestSupervisorApproval({
        inspectionId: NEXT,
        reason: "Asking a second time for it.",
        idempotencyKey: key(),
      }),
    );
    expect(twice.reason).toBe("already_asked");
    const short = await failure(() =>
      t.api.requestSupervisorApproval({ inspectionId: NEXT, reason: "no", idempotencyKey: key() }),
    );
    expect(short.code).toBe("invalid_argument");
    await t.official("head_of_licensing");
    const approval = await t.api.approveVisitStart({
      exceptionId: ask.id,
      reason: "Confirmed with the academy by telephone.",
      idempotencyKey: key(),
    });
    expect(approval.code).toMatch(/^\d{6}$/);
    const again = await failure(() =>
      t.api.approveVisitStart({
        exceptionId: ask.id,
        reason: "Approving it a second time.",
        idempotencyKey: key(),
      }),
    );
    expect(again.reason).toBe("already_decided");
    await t.official("inspector", 1);
    const wrong = await failure(() =>
      t.stamp(NEXT, "start", { method: "supervisor_code", supervisorCode: "000000" }, PHONE[1]),
    );
    expect(wrong.reason).toBe("code_invalid");
    const stamp = await t.stamp(
      NEXT,
      "start",
      { method: "supervisor_code", supervisorCode: approval.code, seq: 2 },
      PHONE[1],
    );
    expect(stamp).toMatchObject({ place: "by_code", startAllowed: true });
  });

  /** The inspector asks, the head of licensing approves, the inspector is back: the code of the approval. */
  async function approvedCode(t: World): Promise<string> {
    await t.official("inspector", 1);
    const ask = await t.api.requestSupervisorApproval({
      inspectionId: NEXT,
      reason: "The signal is weak and the place is hard to reach.",
      idempotencyKey: key(),
    });
    await t.official("head_of_licensing");
    const approval = await t.api.approveVisitStart({
      exceptionId: ask.id,
      reason: "Confirmed with the academy by telephone.",
      idempotencyKey: key(),
    });
    await t.official("inspector", 1);
    return approval.code;
  }

  it("a supervisor's code works for a start stamp only: an evidence or close stamp with it is refused and costs no try", async () => {
    const t = make(authorityId);
    const code = await approvedCode(t);
    for (const [kind, seq] of [
      ["evidence", 1],
      ["close", 1],
    ] as const) {
      const refused = await failure(() =>
        t.stamp(NEXT, kind, { method: "supervisor_code", supervisorCode: code, seq }, PHONE[1]),
      );
      expect(refused.code, kind).toBe("permission_denied");
      expect(refused.reason, kind).toBe("code_invalid");
    }
    // The refused kinds neither used the code nor counted as wrong tries: the start still opens.
    const start = await t.stamp(
      NEXT,
      "start",
      { method: "supervisor_code", supervisorCode: code },
      PHONE[1],
    );
    expect(start).toMatchObject({ place: "by_code", startAllowed: true });
  });

  it("a supervisor's code is used up by the first start stamp it passes", async () => {
    const t = make(authorityId);
    const code = await approvedCode(t);
    const first = await t.stamp(
      NEXT,
      "start",
      { method: "supervisor_code", supervisorCode: code },
      PHONE[1],
    );
    expect(first).toMatchObject({ place: "by_code", startAllowed: true });
    const second = await failure(() =>
      t.stamp(NEXT, "start", { method: "supervisor_code", supervisorCode: code, seq: 2 }, PHONE[1]),
    );
    expect(second.code).toBe("permission_denied");
    expect(second.reason).toBe("code_invalid");
  });

  it("five wrong supervisor codes lock the code: the next try, even with the right code, is failed_precondition code_attempts", async () => {
    const t = make(authorityId);
    const code = await approvedCode(t);
    const wrong = code === "000000" ? "111111" : "000000";
    for (let n = 1; n <= 5; n += 1) {
      const refused = await failure(() =>
        t.stamp(
          NEXT,
          "start",
          { method: "supervisor_code", supervisorCode: wrong, seq: n },
          PHONE[1],
        ),
      );
      expect(refused.code, `try ${n}`).toBe("permission_denied");
      expect(refused.reason, `try ${n}`).toBe("code_invalid");
    }
    const locked = await failure(() =>
      t.stamp(NEXT, "start", { method: "supervisor_code", supervisorCode: code, seq: 6 }, PHONE[1]),
    );
    expect(locked.code).toBe("failed_precondition");
    expect(locked.reason).toBe("code_attempts");
    // Still locked on the next try.
    const again = await failure(() =>
      t.stamp(NEXT, "start", { method: "supervisor_code", supervisorCode: code, seq: 7 }, PHONE[1]),
    );
    expect(again.reason).toBe("code_attempts");
  });

  it("proposes the right place from where the inspector stands, and the office decides", async () => {
    const t = make(authorityId);
    await t.official("inspector");
    const sign = await t.photo("new-sign.jpg");
    const proposal = await t.api.proposeVisitPlace({
      inspectionId: ON_SITE,
      place: { at: [55.31, 25.21], accuracyM: 10 },
      signFileId: sign.fileId,
      idempotencyKey: key(),
    });
    expect(proposal).toMatchObject({ state: "waiting", finding: "address_differs" });
    expect(proposal.distanceM).toBeGreaterThan(0);
    const checklist = await t.api.getVisitChecklist({ inspectionId: ON_SITE });
    expect(
      checklist.findings.some(
        (f) => f.outsideChecklist && f.standardKey === "licensing.trade_licence",
      ),
    ).toBe(true);
    const denied = await failure(() =>
      t.api.decideVisitPlace({
        proposalId: proposal.proposalId,
        decision: "accept",
        idempotencyKey: key(),
      }),
    );
    expect(denied.code).toBe("permission_denied");
    const head = await t.official("head_of_licensing");
    // Accepting a place needs a reason; the refusal changes nothing.
    const noReason = await failure(() =>
      t.api.decideVisitPlace({
        proposalId: proposal.proposalId,
        decision: "accept",
        idempotencyKey: key(),
      }),
    );
    expect(noReason.code).toBe("invalid_argument");
    expect(noReason.details.map((d) => d.field)).toEqual(["reason"]);
    const accepted = await t.api.decideVisitPlace({
      proposalId: proposal.proposalId,
      decision: "accept",
      reason: "The branch moved and the new address is on file.",
      idempotencyKey: key(),
    });
    expect(accepted).toMatchObject({ state: "accepted", decidedBy: { id: head.id } });
    // The reason given is kept with the decision, on the exception row the office reads.
    const [row] = (await t.api.listVisitExceptions({ kind: "place_proposal" })).items;
    expect(row).toMatchObject({
      state: "decided",
      decisionReason: "The branch moved and the new address is on file.",
    });
    const again = await failure(() =>
      t.api.decideVisitPlace({
        proposalId: proposal.proposalId,
        decision: "reject",
        idempotencyKey: key(),
      }),
    );
    expect(again.reason).toBe("already_decided");
  });

  it("makes a visit read only for its inspector once it is given to someone else, but never refuses a call for help", async () => {
    const t = make(authorityId);
    await t.official("inspector");
    const checklist = await t.api.getVisitChecklist({ inspectionId: ON_SITE });
    await t.api.declareConflict({ inspectionId: ON_SITE, kind: "other", idempotencyKey: key() });
    const answer = await failure(() =>
      t.api.answerChecklistItem({
        inspectionId: ON_SITE,
        itemId: items(checklist)[0]!.id,
        answer: "met",
        idempotencyKey: key(),
      }),
    );
    expect(answer.reason).toBe("visit_reassigned");
    const pause = await failure(() =>
      t.api.pauseVisit({ inspectionId: ON_SITE, reason: "break", idempotencyKey: key() }),
    );
    expect(pause.reason).toBe("visit_reassigned");
    // A call for help is a safety call: it still goes through.
    const help = await t.api.requestHelp({ inspectionId: ON_SITE, idempotencyKey: key() });
    expect(help.supervisorTold).toBe(true);
    // A visit not yet started and given away cannot be started either.
    await t.official("inspector", 1);
    await t.api.declareConflict({ inspectionId: NEXT, kind: "other", idempotencyKey: key() });
    const start = await failure(() =>
      t.api.startVisit({ inspectionId: NEXT, idempotencyKey: key() }),
    );
    expect(start.reason).toBe("visit_reassigned");
  });

  it("counts attempted visits for the academy and sends a notice at the authority's number", async () => {
    const t = make(authorityId);
    await t.official("inspector");
    // Each attempt has its own picture of the gate: a picture proves one record only.
    const gate = await t.photo("gate.jpg");
    const attempt = async (picture = t.photo("gate-again.jpg")) =>
      t.api.recordAttemptedVisit({
        inspectionId: ON_SITE,
        gateFileId: (await picture).fileId,
        reason: "closed_gate",
        idempotencyKey: key(),
      });
    const first = await attempt(Promise.resolve(gate));
    expect(first).toMatchObject({
      attempts: 1,
      attemptsBeforeNotice: 3,
      revisitSuggested: true,
      noticeSent: false,
    });
    // The first picture cannot prove a second record, and cannot be deleted while it proves one.
    const reused = await failure(() => attempt(Promise.resolve(gate)));
    expect(reused.reason).toBe("proof_picture_used");
    const inUse = await failure(() =>
      t.api.deleteFile({ fileId: gate.fileId, idempotencyKey: key() }),
    );
    expect(inUse.reason).toBe("file_in_use");
    await attempt();
    const third = await attempt();
    expect(third).toMatchObject({ attempts: 3, revisitSuggested: false, noticeSent: true });
  });

  it("reports a refused entry by role as a finding and a closure for a licensing officer to decide", async () => {
    const t = make(authorityId);
    await t.official("inspector");
    const refused = await t.api.reportVisitException({
      inspectionId: ON_SITE,
      kind: "entry_refused",
      refusedByRole: "reception",
      idempotencyKey: key(),
    });
    expect(refused).toMatchObject({
      kind: "entry_refused",
      detail: { refusedByRole: "reception" },
    });
    const checklist = await t.api.getVisitChecklist({ inspectionId: ON_SITE });
    expect(
      checklist.findings.some((f) => f.outsideChecklist && f.what === "Entry was refused."),
    ).toBe(true);
    const badRole = await failure(() =>
      t.api.reportVisitException({
        inspectionId: ON_SITE,
        kind: "entry_refused",
        refusedByRole: "x" as never,
        idempotencyKey: key(),
      }),
    );
    expect(badRole.code).toBe("invalid_argument");
    const person = await failure(() =>
      t.api.reportVisitException({
        inspectionId: ON_SITE,
        kind: "entry_refused",
        refusedByRole: "owner",
        nameAsGiven: "a@b.example",
        idempotencyKey: key(),
      }),
    );
    expect(person.reason).toBe("person_in_text");
    const photo = await t.photo("closed.jpg");
    const closed = await t.api.reportVisitException({
      inspectionId: ON_SITE,
      kind: "appears_permanently_closed",
      evidenceFileId: photo.fileId,
      idempotencyKey: key(),
    });
    await t.official("head_of_licensing");
    const page = await t.api.listVisitExceptions({ state: "open" });
    expect(page.items.map((e) => e.kind).sort()).toEqual([
      "appears_permanently_closed",
      "entry_refused",
    ]);
    expect(page.items.every((e) => e.canDecide && e.counted)).toBe(true);
    expect(page.items.every((e) => e.summary.key === e.kind)).toBe(true);
    const wrong = await failure(() =>
      t.api.decideVisitException({
        exceptionId: closed.id,
        decision: "acknowledge",
        idempotencyKey: key(),
      }),
    );
    expect(wrong.code).toBe("invalid_argument");
    // Dismissing a closure needs a reason (confirming one does not); the refusal changes nothing.
    const dismissBare = await failure(() =>
      t.api.decideVisitException({
        exceptionId: closed.id,
        decision: "dismiss",
        idempotencyKey: key(),
      }),
    );
    expect(dismissBare.code).toBe("invalid_argument");
    expect(dismissBare.details.map((d) => d.field)).toEqual(["reason"]);
    const decided = await t.api.decideVisitException({
      exceptionId: closed.id,
      decision: "confirm",
      idempotencyKey: key(),
    });
    expect(decided).toMatchObject({ state: "decided", decision: "confirm" });
    const ack = await t.api.decideVisitException({
      exceptionId: refused.id,
      decision: "acknowledge",
      idempotencyKey: key(),
    });
    expect(ack.state).toBe("decided");
    const inspector = await failure(async () => {
      await t.official("inspector");
      return t.api.listVisitExceptions();
    });
    expect(inspector.code).toBe("permission_denied");
  });

  it("pages the exceptions by cursor and filters by kind", async () => {
    const t = make(authorityId);
    await t.official("inspector");
    for (const role of ["owner", "coach"] as const)
      await t.api.reportVisitException({
        inspectionId: ON_SITE,
        kind: "entry_refused",
        refusedByRole: role,
        idempotencyKey: key(),
      });
    await t.official("head_of_licensing");
    const first = await t.api.listVisitExceptions({ limit: 1 });
    expect(first.items).toHaveLength(1);
    expect(first.total).toBe(2);
    const second = await t.api.listVisitExceptions({ limit: 1, cursor: first.nextCursor });
    expect(second.items[0]!.id).not.toBe(first.items[0]!.id);
    expect(second.nextCursor).toBeUndefined();
    expect((await t.api.listVisitExceptions({ kind: "conflict" })).items).toEqual([]);
  });

  it("returns a visit to the pool after the safety prompt, and shows it as reassigned", async () => {
    const t = make(authorityId);
    await t.official("inspector", 1);
    const unsafe = await failure(() =>
      t.api.cannotMakeVisit({
        inspectionId: NEXT,
        reason: "breakdown",
        safetyAcknowledged: false,
        idempotencyKey: key(),
      }),
    );
    expect(unsafe.reason).toBe("safety_unconfirmed");
    const done = await t.api.cannotMakeVisit({
      inspectionId: NEXT,
      reason: "breakdown",
      safetyAcknowledged: true,
      idempotencyKey: key(),
    });
    expect(done).toMatchObject({ returnedToPool: true, routeReplanned: true });
    const checklist = await t.api.getVisitChecklist({ inspectionId: NEXT });
    expect(typeof checklist.reassignedAt).toBe("string");
    const home = await t.api.getInspectorHome();
    expect(home.visits.find((v) => v.inspection.id === NEXT)?.reassignedAt).toBe(
      checklist.reassignedAt,
    );
  });

  it("keeps a declared conflict where the planner reads it, and refuses the pair", async () => {
    const t = make(authorityId);
    const b = await t.official("inspector");
    await t.api.declareConflict({ inspectionId: ON_SITE, kind: "family", idempotencyKey: key() });
    await t.official("head_of_licensing");
    const options = await t.api.getInspectionPlanOptions({ academyId: "aca_ace_tennis" });
    expect(options.inspectors.find((i) => i.inspector.id === b.id)?.conflict).toBe(true);
    const plan = await failure(() =>
      t.api.planInspection({
        academyId: "aca_ace_tennis",
        branchId: "br_ace_tennis_1",
        visitKind: "routine",
        date: "2026-12-03",
        time: "10:00",
        inspectorId: b.id,
        revision: options.revision,
        idempotencyKey: key(),
      }),
    );
    expect(plan.reason).toBe("conflict_of_interest");
  });

  it("moves an interrupted visit, and not one that is over", async () => {
    const t = make(authorityId);
    await t.official("head_of_licensing");
    const moved = await t.api.rescheduleVisit({
      inspectionId: NEXT,
      date: "2026-11-15",
      time: "10:00",
      reason: "interrupted",
      idempotencyKey: key(),
    });
    expect(moved.previous).toEqual({ date: "2026-11-14", time: "17:30" });
    expect(moved.inspection).toMatchObject({ date: "2026-11-15", time: "10:00" });
    const day = await t.api.listInspections({ from: "2026-11-15", to: "2026-11-15" });
    expect(day.items.some((i) => i.id === NEXT)).toBe(true);
    const past = await failure(() =>
      t.api.rescheduleVisit({
        inspectionId: NEXT,
        date: "2026-11-01",
        time: "10:00",
        reason: "other",
        idempotencyKey: key(),
      }),
    );
    expect(past.code).toBe("invalid_argument");
    const over = await failure(() =>
      t.api.rescheduleVisit({
        inspectionId: ROUTINE,
        date: "2026-12-01",
        time: "10:00",
        reason: "other",
        idempotencyKey: key(),
      }),
    );
    expect(over.reason).toBe("visit_closed");
  });
});

describe.each(AUTHORITIES)("bound devices (%s)", (authorityId) => {
  it("shows an inspector their own devices and a manager everyone's", async () => {
    const t = make(authorityId);
    await t.official("inspector");
    const own = await t.api.listBoundDevices();
    expect(own.devices.map((d) => d.kind).sort()).toEqual(["native", "web"]);
    expect(own.canApprove).toBe(false);
    expect(JSON.stringify(own)).not.toMatch(/publicKey|biometric/i);
    expect((await failure(() => t.api.listBoundDevices({ scope: "authority" }))).code).toBe(
      "permission_denied",
    );
    await t.official("head_of_licensing");
    const all = await t.api.listBoundDevices({ scope: "authority" });
    expect(all.devices.length).toBeGreaterThanOrEqual(4);
    expect(all.canApprove).toBe(true);
  });

  it("binds a new device with a challenge and a key id", async () => {
    const t = make(authorityId);
    await t.official("head_of_licensing");
    const begun = await t.api.beginDeviceBinding({
      name: "iPad",
      kind: "native",
      platform: "ios",
      idempotencyKey: key(),
    });
    expect(begun.relyingParty.name).toBeTruthy();
    const mismatch = await failure(() =>
      t.api.beginDeviceBinding({
        name: "Mac",
        kind: "web",
        platform: "ios",
        idempotencyKey: key(),
      }),
    );
    expect(mismatch.code).toBe("invalid_argument");
    const person = await failure(() =>
      t.api.beginDeviceBinding({
        name: "a@b.example",
        kind: "native",
        platform: "ios",
        idempotencyKey: key(),
      }),
    );
    expect(person.reason).toBe("person_in_text");
    const empty = await failure(() =>
      t.api.completeDeviceBinding({
        bindingId: begun.bindingId,
        publicKeyId: "",
        idempotencyKey: key(),
      }),
    );
    expect(empty.code).toBe("invalid_argument");
    const device = await t.api.completeDeviceBinding({
      bindingId: begun.bindingId,
      publicKeyId: "key_new_1",
      idempotencyKey: key(),
    });
    // A completion that says nothing of the attestation is stored as unavailable, never as ok.
    expect(device).toMatchObject({ name: "iPad", state: "active", attestation: "unavailable" });
    const twice = await failure(() =>
      t.api.completeDeviceBinding({
        bindingId: begun.bindingId,
        publicKeyId: "key_new_2",
        idempotencyKey: key(),
      }),
    );
    expect(twice.reason).toBe("already_done");
    expect((await t.api.listBoundDevices()).devices).toHaveLength(1);
  });

  it("does not bind a second phone on the official's word: a manager approves a rebind first", async () => {
    const t = make(authorityId);
    await t.official("inspector");
    const second = await t.api.beginDeviceBinding({
      name: "Pixel",
      kind: "native",
      platform: "android",
      idempotencyKey: key(),
    });
    const early = await failure(() =>
      t.api.completeDeviceBinding({
        bindingId: second.bindingId,
        publicKeyId: "key_new_3",
        attestation: "ok",
        idempotencyKey: key(),
      }),
    );
    expect(early.reason).toBe("rebind_required");
    const rebind = await t.api.requestRebind({
      deviceId: PHONE[0],
      reason: "new_phone",
      idempotencyKey: key(),
    });
    await t.official("head_of_licensing");
    await t.api.approveRebind({ rebindId: rebind.id, decision: "approve", idempotencyKey: key() });
    await t.official("inspector");
    const replaced = await t.api.completeDeviceBinding({
      bindingId: second.bindingId,
      publicKeyId: "key_new_3",
      attestation: "ok",
      idempotencyKey: key(),
    });
    expect(replaced).toMatchObject({ name: "Pixel", state: "active", attestation: "ok" });
    const phones = (await t.api.listBoundDevices()).devices.filter((d) => d.kind === "native");
    expect(phones.filter((d) => d.state === "active")).toHaveLength(1);
  });

  it("ends the old device when a manager approves a rebind, and never approves one's own", async () => {
    const t = make(authorityId);
    await t.official("inspector");
    const request = await t.api.requestRebind({
      deviceId: PHONE[0],
      reason: "new_phone",
      idempotencyKey: key(),
    });
    expect(request.state).toBe("waiting");
    const twice = await failure(() =>
      t.api.requestRebind({ deviceId: PHONE[0], reason: "lost", idempotencyKey: key() }),
    );
    expect(twice.reason).toBe("already_requested");
    await t.official("head_of_licensing");
    const approved = await t.api.approveRebind({
      rebindId: request.id,
      decision: "approve",
      idempotencyKey: key(),
    });
    expect(approved.state).toBe("approved");
    await t.official("inspector");
    const phone = (await t.api.listBoundDevices()).devices.find((d) => d.id === PHONE[0])!;
    expect(phone.state).toBe("ended");
    // An ended device cannot ask again (a decline would have brought it back to life).
    const again = await failure(() =>
      t.api.requestRebind({ deviceId: PHONE[0], reason: "lost", idempotencyKey: key() }),
    );
    expect(again.reason).toBe("device_not_bound");
    const place = await placeOf(t, ON_SITE);
    const stale = await failure(() => t.stamp(ON_SITE, "start", { place }));
    expect(stale.reason).toBe("device_not_bound");
  });

  it("lets a declined rebind leave the device working, and refuses one's own", async () => {
    const t = make(authorityId);
    await t.official("inspector");
    const request = await t.api.requestRebind({
      deviceId: BROWSER[0],
      reason: "biometrics_changed",
      idempotencyKey: key(),
    });
    await t.official("head_of_licensing");
    await t.api.approveRebind({ rebindId: request.id, decision: "decline", idempotencyKey: key() });
    await t.official("inspector");
    expect((await t.api.listBoundDevices()).devices.find((d) => d.id === BROWSER[0])?.state).toBe(
      "active",
    );
    await t.official("head_of_licensing");
    const begun = await t.api.beginDeviceBinding({
      name: "iPad",
      kind: "native",
      platform: "ios",
      idempotencyKey: key(),
    });
    const mine = await t.api.completeDeviceBinding({
      bindingId: begun.bindingId,
      publicKeyId: "key_head",
      idempotencyKey: key(),
    });
    const own = await t.api.requestRebind({
      deviceId: mine.id,
      reason: "new_phone",
      idempotencyKey: key(),
    });
    const refused = await failure(() =>
      t.api.approveRebind({ rebindId: own.id, decision: "approve", idempotencyKey: key() }),
    );
    expect(refused.reason).toBe("same_approver");
  });
});

describe.each(AUTHORITIES)("visit mode, time and incidents (%s)", (authorityId) => {
  it("keeps the events the app sends, once each by device and sequence number", async () => {
    const t = make(authorityId);
    await t.official("inspector");
    const events = [
      { seq: 1, at: t.iso(), kind: "section_opened" as const, ref: "licensing" },
      { seq: 2, at: t.iso(), kind: "app_left" as const },
    ];
    expect(
      await t.api.recordVisitEvents({ inspectionId: ON_SITE, events, idempotencyKey: key() }),
    ).toEqual({
      accepted: 2,
      duplicates: 0,
      lastSeq: 2,
    });
    expect(
      await t.api.recordVisitEvents({ inspectionId: ON_SITE, events, idempotencyKey: key() }),
    ).toEqual({
      accepted: 0,
      duplicates: 2,
      lastSeq: 2,
    });
    const bad = (sent: unknown[]) =>
      failure(() =>
        t.api.recordVisitEvents({
          inspectionId: ON_SITE,
          events: sent as never,
          idempotencyKey: key(),
        }),
      );
    expect((await bad([])).code).toBe("invalid_argument");
    expect((await bad([{ seq: 3, at: t.iso(), kind: "dance" }])).code).toBe("invalid_argument");
    expect(
      (await bad([{ seq: 3, at: t.iso(), kind: "section_opened", ref: "two words" }])).code,
    ).toBe("invalid_argument");
  });

  it("needs a started visit", async () => {
    const t = make(authorityId);
    await t.official("inspector", 1);
    const early = await failure(() =>
      t.api.recordVisitEvents({
        inspectionId: NEXT,
        events: [{ seq: 1, at: t.iso(), kind: "section_opened" }],
        idempotencyKey: key(),
      }),
    );
    expect(early.reason).toBe("not_started");
  });

  it("ends a pause that is still open when the visit is closed, so the time on site stops changing", async () => {
    const t = make(authorityId);
    await t.official("inspector");
    await t.answerAll(ON_SITE);
    await t.api.pauseVisit({ inspectionId: ON_SITE, reason: "break", idempotencyKey: key() });
    t.advance(2 * 60_000);
    await t.api.closeVisit({ inspectionId: ON_SITE, receipt: "declined", idempotencyKey: key() });
    const atClose = await t.api.getVisitTime({ inspectionId: ON_SITE });
    expect(atClose.paused).toBe(false);
    t.advance(5 * 60_000);
    const later = await t.api.getVisitTime({ inspectionId: ON_SITE });
    expect(later.onSiteSeconds).toBe(atClose.onSiteSeconds);
  });

  it("pauses with a reason, blocks answers while paused and resumes", async () => {
    const t = make(authorityId);
    await t.official("inspector");
    const pack = await t.api.getVisitPack({ inspectionId: ON_SITE });
    const paused = await t.api.pauseVisit({
      inspectionId: ON_SITE,
      reason: "break",
      idempotencyKey: key(),
    });
    expect(paused).toMatchObject({ mode: "paused", pauseReason: "break" });
    expect((await t.api.getVisitChecklist({ inspectionId: ON_SITE })).mode).toBe("paused");
    const twice = await failure(() =>
      t.api.pauseVisit({ inspectionId: ON_SITE, reason: "break", idempotencyKey: key() }),
    );
    expect(twice.reason).toBe("already_paused");
    const answer = await failure(() =>
      t.api.submitItemAnswer({
        inspectionId: ON_SITE,
        itemKey: "fence_no_gap",
        packVersionId: pack.packRef.packVersionId,
        value: outcome("met"),
        seq: 1,
        capturedAt: t.iso(),
        idempotencyKey: key(),
      }),
    );
    expect(answer.reason).toBe("visit_paused");
    expect((await t.api.resumeVisit({ inspectionId: ON_SITE, idempotencyKey: key() })).mode).toBe(
      "active",
    );
    const notPaused = await failure(() =>
      t.api.resumeVisit({ inspectionId: ON_SITE, idempotencyKey: key() }),
    );
    expect(notPaused.reason).toBe("not_paused");
  });

  it("tells the supervisor when the inspector asks for help, and stops the visit", async () => {
    const t = make(authorityId);
    await t.official("inspector");
    const place = await placeOf(t, ON_SITE);
    const help = await t.api.requestHelp({
      inspectionId: ON_SITE,
      place,
      idempotencyKey: key(),
    });
    expect(help).toMatchObject({ supervisorTold: true, placeShared: true, visitStopped: true });
    expect((await t.api.getVisitChecklist({ inspectionId: ON_SITE })).mode).toBe("paused");
    await t.official("head_of_licensing");
    const page = await t.api.listVisitExceptions({ kind: "help_requested" });
    expect(page.items).toHaveLength(1);
    // The position the inspector shared reaches the supervisor on the row (placeShared is not just a word).
    expect(page.items[0]?.detail?.place).toEqual({ at: place.at, accuracyM: place.accuracyM });
    // Acknowledged, the position is gone from the record: it was for the supervisor who answers the request.
    const done = await t.api.decideVisitException({
      exceptionId: page.items[0]!.id,
      decision: "acknowledge",
      idempotencyKey: key(),
    });
    expect(done.state).toBe("decided");
    expect(done.detail?.place).toBeUndefined();
    const after = await t.api.listVisitExceptions({ kind: "help_requested" });
    expect(after.items[0]?.detail?.place).toBeUndefined();
  });

  it("keeps no position on a help request made without one, and refuses a position with no accuracy", async () => {
    const t = make(authorityId);
    await t.official("inspector");
    const bad = await failure(() =>
      t.api.requestHelp({
        inspectionId: ON_SITE,
        place: { at: [55.3, 25.2] } as never,
        idempotencyKey: key(),
      }),
    );
    expect(bad.code).toBe("invalid_argument");
    const help = await t.api.requestHelp({ inspectionId: ON_SITE, idempotencyKey: key() });
    expect(help.placeShared).toBe(false);
    await t.official("head_of_licensing");
    const page = await t.api.listVisitExceptions({ kind: "help_requested" });
    expect(page.items).toHaveLength(1);
    expect(page.items[0]?.detail?.place).toBeUndefined();
  });

  it("shows the inspector only the time on site and what is kept, and the office the timeline", async () => {
    const t = make(authorityId);
    await t.official("inspector");
    const start = t.iso();
    const end = new Date(t.clock.at + 400_000).toISOString();
    await t.api.recordVisitEvents({
      inspectionId: ON_SITE,
      events: [
        { seq: 1, at: start, kind: "app_left" },
        { seq: 2, at: end, kind: "app_returned" },
      ],
      idempotencyKey: key(),
    });
    const time = await t.api.getVisitTime({ inspectionId: ON_SITE });
    expect(time).toMatchObject({ startedAt: "15:32", onSiteSeconds: 4080, paused: false });
    expect(time.timeAccounting).toEqual({ retentionMonths: 12, keptForReview: true });
    expect(JSON.stringify(time)).not.toMatch(/fastAnswers|outOfApp/);
    const denied = await failure(() => t.api.getVisitTimeline({ inspectionId: ON_SITE }));
    expect(denied.code).toBe("permission_denied");
    await t.official("head_of_licensing");
    const timeline = await t.api.getVisitTimeline({ inspectionId: ON_SITE });
    expect(timeline.entries.map((e) => e.seq)).toEqual([1, 2]);
    expect(timeline.analysis.outOfAppSeconds).toBe(400);
    expect(timeline.flags).toContain("long_out_of_app");
    expect(timeline.visitKind).toBe("follow_up");
  });

  it("gives the usual minutes of every pack", async () => {
    const t = make(authorityId);
    await t.official("head_of_licensing");
    const timings = await t.api.getPackTimings();
    expect(timings.timings).toHaveLength(10);
    expect(timings.timings.every((x) => x.usualMinutes >= 15)).toBe(true);
    expect(timings.defaultMinutes).toBe(120);
  });

  it("records an incident by kind, role and age band, with no name and no text for a worry about a child", async () => {
    const t = make(authorityId);
    await t.official("inspector");
    const base = {
      inspectionId: ON_SITE,
      actionTaken: ["first_aid_given"],
      involved: ["athlete"],
      at: t.iso(),
      where: "pitch",
    } as const;
    const injury = await t.api.reportIncident({
      ...base,
      kind: "injury",
      ageBand: "8_11",
      groupKey: "u10",
      note: "A fall on the wet grass.",
      idempotencyKey: key(),
    });
    expect(injury).toMatchObject({ kind: "injury", dutyOfficerAlerted: false });
    // A worry about a child takes no detail at all: only the visit, the time and whether the report was made.
    const bare = { inspectionId: ON_SITE, kind: "child_safety_worry", at: t.iso() } as const;
    const worry = await t.api.reportIncident({
      ...bare,
      statutoryReportMade: true,
      idempotencyKey: key(),
    });
    expect(worry.statutoryReport).toMatchObject({ recorded: true });
    expect(worry.statutoryReport?.by?.id).toBeTruthy();
    const text = await failure(() =>
      t.api.reportIncident({ ...bare, note: "Something happened.", idempotencyKey: key() }),
    );
    expect(text.reason).toBe("text_not_accepted");
    // Every detail field is refused for a worry, one by one (an empty list is the same as none).
    for (const [field, value] of [
      ["actionTaken", ["first_aid_given"]],
      ["involved", ["athlete"]],
      ["ageBand", "8_11"],
      ["groupKey", "u10"],
      ["where", "pitch"],
    ] as const) {
      const refused = await failure(() =>
        t.api.reportIncident({ ...bare, [field]: value, idempotencyKey: key() } as never),
      );
      expect(refused, field).toMatchObject({
        code: "invalid_argument",
        reason: "detail_not_accepted",
      });
    }
    expect(
      (
        await t.api.reportIncident({
          ...bare,
          actionTaken: [],
          involved: [],
          statutoryReportMade: false,
          idempotencyKey: key(),
        })
      ).kind,
    ).toBe("child_safety_worry");
    const person = await failure(() =>
      t.api.reportIncident({
        ...base,
        kind: "injury",
        note: "Call parent@example.org.",
        idempotencyKey: key(),
      }),
    );
    expect(person.reason).toBe("person_in_text");
    const band = await failure(() =>
      t.api.reportIncident({
        ...base,
        kind: "injury",
        involved: ["coach"],
        ageBand: "u8",
        idempotencyKey: key(),
      }),
    );
    expect(band.code).toBe("invalid_argument");
    const group = await failure(() =>
      t.api.reportIncident({ ...base, kind: "injury", groupKey: "U 10!", idempotencyKey: key() }),
    );
    expect(group.code).toBe("invalid_argument");
    const statutory = await failure(() =>
      t.api.reportIncident({
        ...base,
        kind: "injury",
        statutoryReportMade: true,
        idempotencyKey: key(),
      }),
    );
    expect(statutory.code).toBe("invalid_argument");
    const closed = JSON.stringify([injury, worry]);
    expect(closed).not.toMatch(/"(athleteName|childName|firstName|lastName|dateOfBirth|dob)"/i);
  });

  it("takes only a published group key (u and the age, mixed, adult) and refuses a word that could be a child's name", async () => {
    const t = make(authorityId);
    await t.official("inspector");
    const base = {
      inspectionId: ON_SITE,
      kind: "injury",
      actionTaken: ["first_aid_given"],
      involved: ["athlete"],
      at: t.iso(),
      where: "pitch",
    } as const;
    for (const groupKey of ["ahmed", "sara2012", "Sara", "u", "u100", "u10x"]) {
      const refused = await failure(() =>
        t.api.reportIncident({ ...base, groupKey, idempotencyKey: key() }),
      );
      expect(refused.code, groupKey).toBe("invalid_argument");
      expect(
        refused.details.map((d) => d.field),
        groupKey,
      ).toEqual(["groupKey"]);
    }
    for (const groupKey of ["u10", "mixed", "adult"]) {
      const record = await t.api.reportIncident({ ...base, groupKey, idempotencyKey: key() });
      expect(record.kind, groupKey).toBe("injury");
    }
  });

  it("alerts the duty officer to an immediate danger: a measure for a fixed time, then a second person", async () => {
    const t = make(authorityId);
    await t.official("inspector");
    const record = await t.api.reportIncident({
      inspectionId: ON_SITE,
      kind: "immediate_danger",
      actionTaken: ["area_cleared"],
      involved: ["unknown"],
      at: t.iso(),
      where: "pool",
      idempotencyKey: key(),
    });
    expect(record).toMatchObject({
      dutyOfficerAlerted: true,
      measure: { state: "waiting_duty_officer" },
    });
    await t.official("head_of_licensing");
    const [row] = (await t.api.listVisitExceptions({ kind: "incident_measure" })).items;
    expect(row!.state).toBe("open");
    const started = await t.api.decideVisitException({
      exceptionId: row!.id,
      decision: "confirm",
      idempotencyKey: key(),
    });
    expect(started.state).toBe("open");
    expect(started.detail?.measureEndsAt).toBeTruthy();
    expect(started.detail?.secondPersonDueBy).toBeTruthy();
    const same = await failure(() =>
      t.api.decideVisitException({
        exceptionId: row!.id,
        decision: "confirm",
        idempotencyKey: key(),
      }),
    );
    expect(same.reason).toBe("same_approver");
    // Lifting a measure that is in force needs a reason; the refusal leaves it in force.
    const liftBare = await failure(() =>
      t.api.decideVisitException({
        exceptionId: row!.id,
        decision: "lift",
        idempotencyKey: key(),
      }),
    );
    expect(liftBare.code).toBe("invalid_argument");
    expect(liftBare.details.map((d) => d.field)).toEqual(["reason"]);
    const lifted = await t.api.decideVisitException({
      exceptionId: row!.id,
      decision: "lift",
      reason: "The danger has passed and the site was checked.",
      idempotencyKey: key(),
    });
    expect(lifted).toMatchObject({
      state: "decided",
      decision: "lift",
      decisionReason: "The danger has passed and the site was checked.",
    });
  });
});

describe.each(AUTHORITIES)("the rules for visits and the review of visits (%s)", (authorityId) => {
  it("reads the recommended rules and lets only an administrator of settings change them", async () => {
    const t = make(authorityId);
    await t.official("head_of_licensing");
    const rules = await t.api.getVisitRules();
    expect(rules).toMatchObject({
      presenceLock: "off",
      placeMarginMeters: 150,
      attemptsBeforeNotice: 3,
      reviewSamplePct: 10,
      mysteryRevealDays: 14,
      maxVisitsPerInspectorInARow: 2,
      reportDays: 5,
      mysteryChecklistMinutes: 30,
      timeAccountingMonths: 12,
      canEdit: true,
    });
    const saved = await t.api.saveVisitRules({
      revision: rules.revision,
      placeMarginMeters: 200,
      idempotencyKey: key(),
    });
    expect(saved.placeMarginMeters).toBe(200);
    expect(saved.revision).not.toBe(rules.revision);
    const stale = await failure(() =>
      t.api.saveVisitRules({
        revision: rules.revision,
        placeMarginMeters: 250,
        idempotencyKey: key(),
      }),
    );
    expect(stale.code).toBe("aborted");
    expect(stale.reason).toBe("stale_revision");
    const bad = await failure(() =>
      t.api.saveVisitRules({
        revision: saved.revision,
        placeMarginMeters: 5,
        idempotencyKey: key(),
      }),
    );
    expect(bad.code).toBe("invalid_argument");
    await t.official("inspector");
    expect((await t.api.getVisitRules()).canEdit).toBe(false);
    const denied = await failure(() =>
      t.api.saveVisitRules({ placeMarginMeters: 100, idempotencyKey: key() }),
    );
    expect(denied.code).toBe("permission_denied");
    expect((await t.api.getVisitPack({ inspectionId: ON_SITE })).place.marginM).toBe(200);
  });

  it("queues flagged visits and a share of clean ones, and decides each once", async () => {
    const t = make(authorityId);
    await t.official("head_of_licensing");
    const rules = await t.api.getVisitRules();
    await t.api.saveVisitRules({
      revision: rules.revision,
      reviewSamplePct: 100,
      idempotencyKey: key(),
    });
    const page = await t.api.listVisitReviews({ state: "waiting" });
    expect(page.items.length).toBeGreaterThan(0);
    expect(page.items.every((r) => r.flags.length > 0 && r.state === "waiting")).toBe(true);
    const row = page.items[0]!;
    const escalate = await failure(() =>
      t.api.decideVisitReview({ reviewId: row.id, decision: "escalated", idempotencyKey: key() }),
    );
    expect(escalate.code).toBe("invalid_argument");
    const decided = await t.api.decideVisitReview({
      reviewId: row.id,
      decision: "accepted",
      idempotencyKey: key(),
    });
    expect(decided).toMatchObject({ state: "decided", decision: "accepted" });
    const again = await failure(() =>
      t.api.decideVisitReview({ reviewId: row.id, decision: "accepted", idempotencyKey: key() }),
    );
    expect(again.reason).toBe("already_decided");
    await t.official("inspector");
    expect((await failure(() => t.api.listVisitReviews())).code).toBe("permission_denied");
  });
});

describe.each(AUTHORITIES)("the audit of what happens on a visit (%s)", (authorityId) => {
  it("records closing, an incident, a help request, a skipped handshake and an acknowledgement, with no detail", async () => {
    const t = make(authorityId);
    await t.official("inspector");
    await t.api.requestHelp({ inspectionId: ON_SITE, idempotencyKey: key() });
    await t.api.reportIncident({
      inspectionId: ON_SITE,
      kind: "child_safety_worry",
      at: t.iso(),
      idempotencyKey: key(),
    });
    await t.api.skipHandshake({
      inspectionId: ON_SITE,
      phase: "close",
      reason: "other",
      idempotencyKey: key(),
    });
    await t.api.resumeVisit({ inspectionId: ON_SITE, idempotencyKey: key() });
    await t.answerAll(ON_SITE);
    await t.api.closeVisit({ inspectionId: ON_SITE, receipt: "declined", idempotencyKey: key() });
    await t.official("head_of_licensing");
    const [help] = (await t.api.listVisitExceptions({ kind: "help_requested" })).items;
    await t.api.decideVisitException({
      exceptionId: help!.id,
      decision: "acknowledge",
      idempotencyKey: key(),
    });
    await t.official("chairman");
    const page = await t.api.listAuditEntries({ kind: "inspection", limit: 100 });
    const keys = page.items.map((e) => e.what.key);
    for (const expected of [
      "visit_exception_recorded",
      "incident_reported",
      "handshake_skipped",
      "visit_closed",
      "exception_acknowledged",
    ])
      expect(keys, expected).toContain(expected);
    // No line says what kind of incident it was.
    expect(JSON.stringify(page.items)).not.toMatch(/child_safety|safeguard|worry/i);
  });
});

describe.each(AUTHORITIES)("the time of an incident (%s)", (authorityId) => {
  const worry = (t: World, at: string) =>
    t.api.reportIncident({
      inspectionId: ON_SITE,
      kind: "child_safety_worry",
      at,
      idempotencyKey: key(),
    });

  it("keeps the device's time, never later than the server's, and the time it was received", async () => {
    const t = make(authorityId);
    await t.official("inspector");
    // A phone that runs fast: the time is taken at the moment it arrives, the report is not refused.
    const ahead = await worry(t, new Date(t.clock.at + 3 * 3_600_000).toISOString());
    expect(ahead.receivedAt).toBe(t.iso());
    expect(ahead.at).toBe(ahead.receivedAt);
    // A worry noticed offline arrives days late: it is kept, with the device's time and the real arrival.
    const old = new Date(t.clock.at - 2 * 86_400_000).toISOString();
    const late = await worry(t, old);
    expect(late.at).toBe(old);
    expect(late.receivedAt).toBe(t.iso());
    expect(Date.parse(late.at)).toBeLessThan(Date.parse(late.receivedAt));
  });
});

describe.each(AUTHORITIES)("accepting a flagged visit (%s)", (authorityId) => {
  it("needs a reason when the visit carried a tamper signal, and a clean acceptance needs none", async () => {
    const t = make(authorityId);
    await t.official("inspector");
    await t.stamp(ON_SITE, "start", {
      place: await placeOf(t, ON_SITE),
      signals: { mockLocation: true },
    });
    await t.answerAll(ON_SITE);
    await t.api.closeVisit({ inspectionId: ON_SITE, receipt: "declined", idempotencyKey: key() });
    await t.official("head_of_licensing");
    const rules = await t.api.getVisitRules();
    await t.api.saveVisitRules({
      revision: rules.revision,
      reviewSamplePct: 100,
      idempotencyKey: key(),
    });
    const rows = (await t.api.listVisitReviews({ state: "waiting" })).items;
    const flagged = rows.find((r) => r.inspectionId === ON_SITE);
    expect(flagged?.flags).toContain("tamper_signal");
    const bare = await failure(() =>
      t.api.decideVisitReview({
        reviewId: flagged!.id,
        decision: "accepted",
        idempotencyKey: key(),
      }),
    );
    expect(bare.code).toBe("invalid_argument");
    expect(bare.details.map((d) => d.field)).toEqual(["reason"]);
    const accepted = await t.api.decideVisitReview({
      reviewId: flagged!.id,
      decision: "accepted",
      reason: "The phone was replaced the day before and the new one was bound.",
      idempotencyKey: key(),
    });
    expect(accepted).toMatchObject({ state: "decided", decision: "accepted" });
    // A visit with no tamper or off-site flag is accepted with no reason, as before.
    const clean = rows.find(
      (r) => r.id !== flagged!.id && r.flags.every((f) => f === "random_sample"),
    );
    expect(clean).toBeDefined();
    const cleanDecided = await t.api.decideVisitReview({
      reviewId: clean!.id,
      decision: "accepted",
      idempotencyKey: key(),
    });
    expect(cleanDecided.state).toBe("decided");
  });
});

describe.each(AUTHORITIES)("the handshake and the receipt (%s)", (authorityId) => {
  async function begin(t: World, phase: "start" | "close" = "start") {
    await t.official("inspector");
    const seed = await t.api.beginHandshake({
      inspectionId: ON_SITE,
      phase,
      idempotencyKey: key(),
    });
    return { seed, code: handshakeCodeOf(seed.seed, t.clock.at) };
  }

  it("hands the phone a seed, and the academy sees the inspector, the authority and the kind", async () => {
    const t = make(authorityId);
    const b = await t.official("inspector");
    const { seed, code } = await begin(t);
    expect(seed).toMatchObject({ phase: "start", rotateSeconds: 30 });
    expect(seed.publicToken).toMatch(/^pt_/);
    await t.academy("aca_ace_tennis");
    const lookup = await t.api.lookupHandshake({ code, idempotencyKey: key() });
    expect(lookup).toMatchObject({ phase: "start", kind: "follow_up" });
    expect(lookup.inspector.name).toEqual(b.name);
    expect(lookup.inspector.picture).toBeTruthy();
    expect(lookup.authority.shortName).toBeTruthy();
    expect(JSON.stringify(lookup)).not.toMatch(/position|flag|mystery/i);
  });

  it("confirms with who stands for the academy, once, and both sides hold it", async () => {
    const t = make(authorityId);
    const { code } = await begin(t);
    await t.academy("aca_ace_tennis");
    const confirmation = await t.api.confirmHandshake({
      code,
      representative,
      idempotencyKey: key(),
    });
    expect(confirmation).toMatchObject({ phase: "start", representative });
    const used = await failure(() =>
      t.api.confirmHandshake({ code, representative, idempotencyKey: key() }),
    );
    expect(used.code).toBe("not_found");
    const bad = await failure(() =>
      t.api.confirmHandshake({
        code,
        representative: { role: "x" as never, displayName: "Maha" },
        idempotencyKey: key(),
      }),
    );
    expect(bad.code).toBe("invalid_argument");
    await t.official("inspector");
    const checklist = await t.api.getVisitChecklist({ inspectionId: ON_SITE });
    expect(checklist.handshake).toEqual({ start: "confirmed", close: "not_started" });
    const skip = await failure(() =>
      t.api.skipHandshake({
        inspectionId: ON_SITE,
        phase: "start",
        reason: "camera_failed",
        idempotencyKey: key(),
      }),
    );
    expect(skip.reason).toBe("already_confirmed");
  });

  it("writes the academy's answer for a phase once: a new seed cannot turn a confirmed start into a refusal", async () => {
    const t = make(authorityId);
    const first = await begin(t);
    await t.academy("aca_ace_tennis");
    await t.api.confirmHandshake({ code: first.code, representative, idempotencyKey: key() });
    // The inspector asks again (a second seed for the same phase): the academy answering it changes nothing.
    t.advance(1_000);
    const second = await begin(t);
    await t.academy("aca_ace_tennis");
    const confirmAgain = await failure(() =>
      t.api.confirmHandshake({ code: second.code, representative, idempotencyKey: key() }),
    );
    expect(confirmAgain.reason).toBe("already_confirmed");
    const refuse = await failure(() =>
      t.api.refuseHandshake({ code: second.code, reason: "other", idempotencyKey: key() }),
    );
    expect(refuse.reason).toBe("already_confirmed");
    await t.official("inspector");
    expect((await t.api.getVisitChecklist({ inspectionId: ON_SITE })).handshake).toMatchObject({
      start: "confirmed",
    });
  });

  it("settles nothing on a visit that is closed", async () => {
    const t = make(authorityId);
    const { code } = await begin(t, "close");
    await t.answerAll(ON_SITE);
    await t.api.closeVisit({ inspectionId: ON_SITE, receipt: "declined", idempotencyKey: key() });
    await t.academy("aca_ace_tennis");
    const late = await failure(() =>
      t.api.confirmHandshake({ code, representative, idempotencyKey: key() }),
    );
    expect(late.reason).toBe("visit_closed");
  });

  it("gives one answer for a code that is wrong, expired, used or another academy's", async () => {
    const t = make(authorityId);
    const { code } = await begin(t);
    await t.academy("aca_karate");
    const other = await failure(() => t.api.lookupHandshake({ code, idempotencyKey: key() }));
    await t.academy("aca_ace_tennis");
    const wrong = await failure(() =>
      t.api.lookupHandshake({ code: "000000", idempotencyKey: key() }),
    );
    expect(other.code).toBe("not_found");
    expect(wrong.code).toBe("not_found");
    expect(other.message).toBe(wrong.message);
    t.advance(61 * 60_000);
    const expired = await failure(() => t.api.lookupHandshake({ code, idempotencyKey: key() }));
    expect(expired.message).toBe(wrong.message);
  });

  it("limits the tries", async () => {
    const t = make(authorityId);
    await begin(t);
    await t.academy("aca_ace_tennis");
    for (let n = 0; n < 9; n += 1)
      expect(
        (await failure(() => t.api.lookupHandshake({ code: "000000", idempotencyKey: key() })))
          .code,
      ).toBe("not_found");
    // The tenth wrong code shuts the lookup.
    const limited = await failure(() =>
      t.api.lookupHandshake({ code: "000000", idempotencyKey: key() }),
    );
    expect(limited.code).toBe("resource_exhausted");
    expect(limited.reason).toBe("too_many_attempts");
  });

  it("shuts the lookup ten minutes after ten wrong codes: a correct code is refused while it holds and works after", async () => {
    const t = make(authorityId);
    const { seed } = await begin(t);
    await t.academy("aca_ace_tennis");
    for (let n = 0; n < 10; n += 1)
      await failure(() => t.api.lookupHandshake({ code: "000000", idempotencyKey: key() }));
    const correct = () => handshakeCodeOf(seed.seed, t.clock.at);
    const held = await failure(() =>
      t.api.lookupHandshake({ code: correct(), idempotencyKey: key() }),
    );
    expect(held.code).toBe("resource_exhausted");
    expect(held.reason).toBe("too_many_attempts");
    // Nine minutes on: still shut. The academy's session may have ended meanwhile, so it signs in again.
    t.advance(9 * 60_000);
    await t.academy("aca_ace_tennis");
    const stillHeld = await failure(() =>
      t.api.lookupHandshake({ code: correct(), idempotencyKey: key() }),
    );
    expect(stillHeld.reason).toBe("too_many_attempts");
    // Past the ten minutes: the correct code works again.
    t.advance(61_000);
    await t.academy("aca_ace_tennis");
    const lookup = await t.api.lookupHandshake({ code: correct(), idempotencyKey: key() });
    expect(lookup).toMatchObject({ phase: "start", kind: "follow_up" });
  });

  it("counts the tries of one academy apart from another's", async () => {
    const t = make(authorityId);
    const { seed } = await begin(t);
    await t.academy("aca_karate");
    for (let n = 0; n < 10; n += 1)
      await failure(() => t.api.lookupHandshake({ code: "000000", idempotencyKey: key() }));
    await t.academy("aca_ace_tennis");
    const lookup = await t.api.lookupHandshake({
      code: handshakeCodeOf(seed.seed, t.clock.at),
      idempotencyKey: key(),
    });
    expect(lookup.phase).toBe("start");
  });

  it("records a refusal as obstruction, and the visit goes on", async () => {
    const t = make(authorityId);
    const { code } = await begin(t);
    await t.academy("aca_ace_tennis");
    const bad = await failure(() =>
      t.api.refuseHandshake({ code, reason: "no" as never, idempotencyKey: key() }),
    );
    expect(bad.code).toBe("invalid_argument");
    const refusal = await t.api.refuseHandshake({
      code,
      reason: "cannot_verify",
      idempotencyKey: key(),
    });
    expect(refusal.recordedAs).toBe("obstruction");
    await t.official("inspector");
    expect((await t.api.getVisitChecklist({ inspectionId: ON_SITE })).handshake?.start).toBe(
      "refused",
    );
    await t.official("head_of_licensing");
    expect((await t.api.listVisitExceptions({ kind: "entry_refused" })).items).toHaveLength(1);
  });

  it("lets the inspector skip it with a reason, and not start the close before the start", async () => {
    const t = make(authorityId);
    await t.official("inspector");
    const skip = await t.api.skipHandshake({
      inspectionId: ON_SITE,
      phase: "close",
      reason: "academy_off_system",
      idempotencyKey: key(),
    });
    expect(skip).toMatchObject({ phase: "close", recordedAs: "not_confirmed" });
    expect((await t.api.getVisitChecklist({ inspectionId: ON_SITE })).handshake?.close).toBe(
      "skipped",
    );
    const reveal = await failure(() =>
      t.api.beginHandshake({
        inspectionId: ON_SITE,
        phase: "reveal" as never,
        idempotencyKey: key(),
      }),
    );
    expect(reveal.code).toBe("invalid_argument");
    await t.official("inspector", 1);
    const early = await failure(() =>
      t.api.beginHandshake({ inspectionId: NEXT, phase: "close", idempotencyKey: key() }),
    );
    expect(early.reason).toBe("not_started");
  });

  it("confirms on the public page with a one-time code, saying nothing before it", async () => {
    const t = make(authorityId);
    const { seed } = await begin(t);
    const known = await t.api.requestPublicHandshakeCode({
      token: seed.publicToken,
      idempotencyKey: key(),
    });
    const unknown = await t.api.requestPublicHandshakeCode({
      token: "pt_unknown",
      idempotencyKey: key(),
    });
    expect(known).toEqual(unknown);
    expect(known.sent).toBe(true);
    const wrong = await failure(() =>
      t.api.completePublicHandshake({
        token: seed.publicToken,
        code: "000000",
        representative,
        idempotencyKey: key(),
      }),
    );
    const noToken = await failure(() =>
      t.api.completePublicHandshake({
        token: "pt_unknown",
        code: "000000",
        representative,
        idempotencyKey: key(),
      }),
    );
    expect(wrong.reason).toBe("code_invalid");
    expect(noToken.message).toBe(wrong.message);
    const done = await t.api.completePublicHandshake({
      token: seed.publicToken,
      code: publicCodeOf(seed.handshakeId),
      representative,
      idempotencyKey: key(),
    });
    expect(done.kind).toBe("follow_up");
    expect(done.inspector.name.en).toBeTruthy();
    expect(Object.keys(done).sort()).toEqual(["authority", "confirmedAt", "inspector", "kind"]);
    await t.official("inspector");
    expect((await t.api.getVisitChecklist({ inspectionId: ON_SITE })).handshake?.start).toBe(
      "confirmed",
    );
  });

  it("locks the public page after five wrong codes", async () => {
    const t = make(authorityId);
    const { seed } = await begin(t);
    await t.api.requestPublicHandshakeCode({ token: seed.publicToken, idempotencyKey: key() });
    for (let n = 0; n < 5; n += 1)
      await failure(() =>
        t.api.completePublicHandshake({
          token: seed.publicToken,
          code: "000000",
          representative,
          idempotencyKey: key(),
        }),
      );
    const locked = await failure(() =>
      t.api.completePublicHandshake({
        token: seed.publicToken,
        code: publicCodeOf(seed.handshakeId),
        representative,
        idempotencyKey: key(),
      }),
    );
    expect(locked.reason).toBe("too_many_attempts");
  });

  it("opens the locked public page again with a new code asked after the wait, and not before", async () => {
    const t = make(authorityId);
    const { seed } = await begin(t);
    const ask = () =>
      t.api.requestPublicHandshakeCode({ token: seed.publicToken, idempotencyKey: key() });
    const wrong = () =>
      failure(() =>
        t.api.completePublicHandshake({
          token: seed.publicToken,
          code: "000000",
          representative,
          idempotencyKey: key(),
        }),
      );
    const right = () =>
      t.api.completePublicHandshake({
        token: seed.publicToken,
        code: publicCodeOf(seed.handshakeId),
        representative,
        idempotencyKey: key(),
      });
    await ask();
    for (let n = 0; n < 5; n += 1) await wrong();
    expect((await failure(right)).reason).toBe("too_many_attempts");
    // Asked again at once: the same answer as ever, and still locked (asking in a loop gains nothing).
    expect((await ask()).sent).toBe(true);
    expect((await failure(right)).reason).toBe("too_many_attempts");
    // Asked after the wait: the five tries start again, and the right code is taken.
    t.advance(31_000);
    expect((await ask()).sent).toBe(true);
    expect((await right()).confirmedAt).toBeTruthy();
  });

  it("shows the academy the visit's receipt and lets it sign Received once, with its assurance", async () => {
    const t = make(authorityId);
    await t.academy("aca_karate");
    expect((await failure(() => t.api.getVisitReceipt({ visitId: ON_SITE }))).code).toBe(
      "not_found",
    );
    await t.academy("aca_ace_tennis");
    const receipt = await t.api.getVisitReceipt({ visitId: ON_SITE });
    expect(receipt).toMatchObject({ visitId: ON_SITE, kind: "follow_up", state: "waiting" });
    expect(receipt.inspector.picture).toBeTruthy();
    const bad = await failure(() =>
      t.api.signReceived({
        visitId: ON_SITE,
        decision: "agreed" as never,
        representative,
        idempotencyKey: key(),
      }),
    );
    expect(bad.code).toBe("invalid_argument");
    const signed = await t.api.signReceived({
      visitId: ON_SITE,
      decision: "received",
      representative,
      idempotencyKey: key(),
    });
    expect(signed).toMatchObject({ state: "received", assurance: "web_passkey", representative });
    const twice = await failure(() =>
      t.api.signReceived({
        visitId: ON_SITE,
        decision: "received",
        representative,
        idempotencyKey: key(),
      }),
    );
    expect(twice.reason).toBe("already_answered");
    await t.official("inspector");
    await t.answerAll(ON_SITE);
    const closed = await t.api.closeVisit({
      inspectionId: ON_SITE,
      receipt: "received",
      idempotencyKey: key(),
    });
    expect(closed.report?.assurance).toBe("web_passkey");
  });

  it("shows no receipt for a visit that has not begun", async () => {
    const t = make(authorityId);
    await t.academy("aca_falcons");
    expect((await failure(() => t.api.getVisitReceipt({ visitId: NEXT }))).code).toBe("not_found");
  });
});

describe.each(AUTHORITIES)("the mystery visit (%s)", (authorityId) => {
  const window = { from: "2026-11-16T08:00:00+04:00", to: "2026-11-17T20:00:00+04:00" };
  const answers = (strangerCouldWalkIn = false) =>
    [
      { itemKey: "visitor_asked_who", value: { kind: "yes_no", yes: true } },
      { itemKey: "visitor_signed_in", value: { kind: "yes_no", yes: true } },
      { itemKey: "licence_displayed", value: { kind: "yes_no", yes: true } },
      { itemKey: "coach_with_group", value: { kind: "yes_no", yes: true } },
      { itemKey: "stranger_reach_pitches", value: { kind: "yes_no", yes: strangerCouldWalkIn } },
    ] as { itemKey: string; value: ItemAnswer }[];

  async function planned(t: World) {
    const b = await t.official("inspector");
    await t.official("head_of_licensing");
    const visit = await t.api.planMysteryVisit({
      academyId: "aca_swim_new",
      branchId: "br_swim_new_1",
      scenarioKey: "parent_trial",
      window,
      inspectorId: b.id,
      idempotencyKey: key(),
    });
    return visit;
  }
  it("is stamped only inside its window, in order and once per kind", async () => {
    const t = make(authorityId);
    const visit = await planned(t);
    await t.official("inspector");
    const silent = { placeDeclined: { reason: "indoors" }, silent: true };
    const beforeStart = await failure(() => t.stamp(visit.id, "close", silent));
    expect(beforeStart.reason).toBe("not_started");
    await t.stamp(visit.id, "start", silent);
    const again = await failure(() => t.stamp(visit.id, "start", { ...silent, seq: 2 }));
    expect(again.reason).toBe("already_started");
    await t.stamp(visit.id, "close", silent);
    const twice = await failure(() => t.stamp(visit.id, "close", { ...silent, seq: 2 }));
    expect(twice.reason).toBe("already_done");
    // Outside the window (it starts tomorrow) nothing is stamped.
    const inspector = await t.official("inspector");
    await t.official("head_of_licensing");
    const later = await t.api.planMysteryVisit({
      academyId: "aca_swim_new",
      branchId: "br_swim_new_1",
      scenarioKey: "parent_trial",
      window: { from: "2026-11-18T08:00:00+04:00", to: "2026-11-19T20:00:00+04:00" },
      inspectorId: inspector.id,
      idempotencyKey: key(),
    });
    await t.official("inspector");
    const early = await failure(() => t.stamp(later.id, "start", silent));
    expect(early.reason).toBe("window_closed");
  });

  /** The inspector stamps the start and the end silently. */
  async function stampBoth(t: World, id: string) {
    await t.official("inspector");
    for (const kind of ["start", "close"] as const)
      await t.stamp(id, kind, { placeDeclined: { reason: "indoors" }, silent: true });
  }

  it("is never given a handshake: asking for one answers as for a visit that does not exist", async () => {
    const t = make(authorityId);
    const visit = await planned(t);
    await t.official("inspector");
    for (const phase of ["start", "close"] as const)
      expect(
        (
          await failure(() =>
            t.api.beginHandshake({ inspectionId: visit.id, phase, idempotencyKey: key() }),
          )
        ).code,
      ).toBe("not_found");
    const none = await failure(() =>
      t.api.beginHandshake({ inspectionId: "ins_none", phase: "start", idempotencyKey: key() }),
    );
    expect(none.code).toBe("not_found");
  });

  it("is for those with the restricted right only", async () => {
    const t = make(authorityId);
    await t.official("head_of_licensing");
    expect((await t.api.listMysteryScenarios()).map((s) => s.key).sort()).toEqual([
      "camp_enquiry",
      "parent_trial",
    ]);
    await t.official("inspector");
    expect((await failure(() => t.api.listMysteryScenarios())).code).toBe("permission_denied");
    await t.official("call_centre");
    expect((await failure(() => t.api.listMysteryVisits())).code).toBe("permission_denied");
    const b = await t.official("inspector");
    const denied = await failure(() =>
      t.api.planMysteryVisit({
        academyId: "aca_swim_new",
        branchId: "br_swim_new_1",
        scenarioKey: "parent_trial",
        window,
        inspectorId: b.id,
        idempotencyKey: key(),
      }),
    );
    expect(denied.code).toBe("permission_denied");
  });

  it("plans a scenario with an inspector the academy has not met, and keeps it out of every list of visits", async () => {
    const t = make(authorityId);
    const visit = await planned(t);
    expect(visit).toMatchObject({
      state: "planned",
      scenario: { key: "parent_trial" },
      findings: 0,
    });
    expect((await t.api.listMysteryVisits()).map((v) => v.id)).toEqual([visit.id]);
    const calendar = await t.api.listInspections({ from: "2026-11-01", to: "2026-12-31" });
    expect(calendar.items.some((i) => i.id === visit.id)).toBe(false);
    expect((await failure(() => t.api.getVisitChecklist({ inspectionId: visit.id }))).code).toBe(
      "not_found",
    );
    await t.official("inspector");
    expect((await t.api.listMysteryVisits()).map((v) => v.id)).toEqual([visit.id]);
    expect((await t.api.getInspectorHome()).visits.some((v) => v.inspection.id === visit.id)).toBe(
      false,
    );
    await t.official("inspector", 1);
    expect(await t.api.listMysteryVisits()).toEqual([]);
    await t.academy("aca_swim_new");
    expect((await t.api.getAcademyVisits()).visits.some((v) => v.id === visit.id)).toBe(false);
    expect((await t.api.getMysteryReveal()).reveals).toEqual([]);
  });

  it("refuses an inspector the academy has met, a scenario that is unknown and a window in the past", async () => {
    const t = make(authorityId);
    const b = await t.official("inspector");
    await t.official("head_of_licensing");
    const plan = (over: object) =>
      t.api.planMysteryVisit({
        academyId: "aca_swim_new",
        branchId: "br_swim_new_1",
        scenarioKey: "parent_trial",
        window,
        inspectorId: b.id,
        idempotencyKey: key(),
        ...over,
      });
    const known = await failure(() => plan({ academyId: "aca_elite", branchId: "br_elite_1" }));
    expect(known.reason).toBe("inspector_known");
    // An inspector whose own reach does not cover the branch is never assigned to it: no inspector is exempt.
    const other = await t.official("inspector", 1);
    await t.official("head_of_licensing");
    const outside = await failure(() => plan({ inspectorId: other.id }));
    expect(outside.code).toBe("invalid_argument");
    expect(outside.details.map((d) => d.field)).toEqual(["inspectorId"]);
    expect((await failure(() => plan({ scenarioKey: "nope" }))).code).toBe("invalid_argument");
    expect(
      (
        await failure(() =>
          plan({ window: { from: "2026-11-01T08:00:00+04:00", to: "2026-11-02T08:00:00+04:00" } }),
        )
      ).code,
    ).toBe("invalid_argument");
    expect((await failure(() => plan({ window: { from: window.to, to: window.from } }))).code).toBe(
      "invalid_argument",
    );
  });

  it("is stamped silently, answered after leaving, and refused before", async () => {
    const t = make(authorityId);
    const visit = await planned(t);
    await t.official("inspector");
    const early = await failure(() =>
      t.api.submitMysteryChecklist({
        visitId: visit.id,
        answers: answers(),
        idempotencyKey: key(),
      }),
    );
    expect(early.reason).toBe("not_started");
    const loud = await failure(() =>
      t.stamp(visit.id, "start", { placeDeclined: { reason: "indoors" } }),
    );
    expect(loud.code).toBe("invalid_argument");
    const start = await t.stamp(visit.id, "start", {
      placeDeclined: { reason: "indoors" },
      silent: true,
    });
    expect(start).toMatchObject({ place: "declined", silent: true });
    expect((await t.api.listMysteryVisits())[0]!.state).toBe("on_site");
    const notLeft = await failure(() =>
      t.api.submitMysteryChecklist({
        visitId: visit.id,
        answers: answers(),
        idempotencyKey: key(),
      }),
    );
    expect(notLeft.reason).toBe("not_ready");
    await t.stamp(visit.id, "close", { placeDeclined: { reason: "indoors" }, silent: true });
    expect((await t.api.listMysteryVisits())[0]).toMatchObject({ state: "checklist_due" });
    const few = await failure(() =>
      t.api.submitMysteryChecklist({
        visitId: visit.id,
        answers: answers().slice(1),
        idempotencyKey: key(),
      }),
    );
    expect(few.code).toBe("invalid_argument");
    const done = await t.api.submitMysteryChecklist({
      visitId: visit.id,
      answers: answers(true),
      idempotencyKey: key(),
    });
    expect(done).toMatchObject({ state: "submitted", findings: 1 });
    const again = await failure(() =>
      t.api.submitMysteryChecklist({
        visitId: visit.id,
        answers: answers(),
        idempotencyKey: key(),
      }),
    );
    expect(again.reason).toBe("already_answered");
  });

  it("closes the window thirty minutes after leaving, unless a supervisor extends it", async () => {
    const t = make(authorityId);
    const visit = await planned(t);
    await stampBoth(t, visit.id);
    t.advance(31 * 60_000);
    // The inspector's session ended with the wait: sign in again, as the same inspector.
    await t.official("inspector");
    expect((await t.api.listMysteryVisits())[0]!.state).toBe("window_closed");
    const late = await failure(() =>
      t.api.submitMysteryChecklist({
        visitId: visit.id,
        answers: answers(),
        idempotencyKey: key(),
      }),
    );
    expect(late.reason).toBe("window_closed");
    const denied = await failure(() =>
      t.api.extendMysteryChecklist({
        visitId: visit.id,
        minutes: 15,
        reason: "The inspector was held up at the gate by the academy.",
        idempotencyKey: key(),
      }),
    );
    expect(denied.code).toBe("permission_denied");
    await t.official("head_of_licensing");
    // More time needs a reason, and the reason names no person.
    for (const reason of [
      undefined,
      "too short",
      "Ask Ahmed's father at ahmed@example.org to wait.",
    ]) {
      const refused = await failure(() =>
        t.api.extendMysteryChecklist({
          visitId: visit.id,
          minutes: 15,
          reason: reason as never,
          idempotencyKey: key(),
        }),
      );
      expect(refused.code, String(reason)).toBe("invalid_argument");
      expect(
        refused.details.map((d) => d.field),
        String(reason),
      ).toEqual(["reason"]);
    }
    const extended = await t.api.extendMysteryChecklist({
      visitId: visit.id,
      minutes: 15,
      reason: "The inspector was held up at the gate by the academy.",
      idempotencyKey: key(),
    });
    expect(extended.state).toBe("checklist_due");
    // The extra time is capped at two hours in all, and each grant leaves an audit line.
    const tooMuch = await failure(() =>
      t.api.extendMysteryChecklist({
        visitId: visit.id,
        minutes: 110,
        reason: "The inspector was held up at the gate by the academy.",
        idempotencyKey: key(),
      }),
    );
    expect(tooMuch.code).toBe("invalid_argument");
    expect(tooMuch.details.map((d) => d.field)).toEqual(["minutes"]);
    await t.api.extendMysteryChecklist({
      visitId: visit.id,
      minutes: 105,
      reason: "The inspector was held up at the gate by the academy.",
      idempotencyKey: key(),
    });
    await t.official("chairman");
    const audit = await t.api.listAuditEntries({ kind: "inspection", limit: 100 });
    expect(audit.items.filter((e) => e.what.key === "restricted_record_changed").length).toBe(3);
    await t.official("inspector");
    expect(
      (
        await t.api.submitMysteryChecklist({
          visitId: visit.id,
          answers: answers(),
          idempotencyKey: key(),
        })
      ).state,
    ).toBe("submitted");
  });

  it("tells the academy only at the reveal, and what was found, with an announced follow-up", async () => {
    const t = make(authorityId);
    const visit = await planned(t);
    await stampBoth(t, visit.id);
    await t.api.submitMysteryChecklist({
      visitId: visit.id,
      answers: answers(true),
      idempotencyKey: key(),
    });
    await t.official("head_of_licensing");
    const early = await failure(() =>
      t.api.revealMystery({ visitId: "mys_0", idempotencyKey: key() }),
    );
    expect(early.code).toBe("not_found");
    const revealed = await t.api.revealMystery({ visitId: visit.id, idempotencyKey: key() });
    expect(revealed.state).toBe("revealed");
    const twice = await failure(() =>
      t.api.revealMystery({ visitId: visit.id, idempotencyKey: key() }),
    );
    expect(twice.reason).toBe("already_done");
    await t.academy("aca_swim_new");
    const reveals = (await t.api.getMysteryReveal()).reveals;
    expect(reveals).toHaveLength(1);
    expect(reveals[0]).toMatchObject({
      visitId: visit.id,
      findings: 1,
      next: "announced_follow_up",
    });
    await t.academy("aca_karate");
    expect((await t.api.getMysteryReveal()).reveals).toEqual([]);
  });

  it("will not be revealed before the checklist", async () => {
    const t = make(authorityId);
    const visit = await planned(t);
    const early = await failure(() =>
      t.api.revealMystery({ visitId: visit.id, idempotencyKey: key() }),
    );
    expect(early.reason).toBe("not_submitted");
  });
});
