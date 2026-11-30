import { describe, expect, it } from "vitest";

import { createFixtureOversightApi } from "../core/fixture/index";
import { isApiError, OVERSIGHT_METHOD_DOMAINS, OVERSIGHT_WRITES } from "../index";

const AUTHORITIES = ["auth_nysa", "auth_cryso"] as const;

const key = (() => {
  let n = 0;
  return () => `appeal-test-${(n += 1)}`;
})();

function make(authorityId: string) {
  const api = createFixtureOversightApi({ latencyMs: 0, authorityId });
  return {
    api,
    async signInAs(role: string, nth = 0) {
      const official = (await api.demo!.listDemoOfficials()).filter((o) => o.role === role)[nth];
      if (!official) throw new Error(`no sample official ${nth} with role ${role}`);
      await api.demo!.signInAs({ officialId: official.id, idempotencyKey: key() });
      return official;
    },
  };
}

const failure = async (run: () => Promise<unknown>) => {
  try {
    await run();
  } catch (error) {
    return error;
  }
  throw new Error("expected the call to fail");
};

const reasonOf = (error: unknown) => (error as { reason?: string }).reason;

const REASONS = "The renewed check was verified and the coach left sessions on the day.";

/*
 * APPEALS and the enforcement ladder (boards CcAppeal and CcEnforcementMap), in the style of
 * contract.test.ts: written against `OversightApi`, run for both sample authorities.
 */
for (const authorityId of AUTHORITIES) {
  describe(`appeals and the ladder: ${authorityId}`, () => {
    const caseOf = async (t: ReturnType<typeof make>, serial: string) => {
      const list = await t.api.listCases();
      return list.items.find((c) => c.id.endsWith(`-${serial}`))!.id;
    };

    it("lists every call in the cases domain, and the writes as writes", () => {
      for (const m of [
        "getAppeal",
        "getAppealEffect",
        "fileAppeal",
        "scheduleAppealHearing",
        "decideLateAppeal",
        "proposeAppealDecision",
        "confirmAppealDecision",
        "getEnforcementLadder",
      ] as const)
        expect(OVERSIGHT_METHOD_DOMAINS[m]).toBe("cases");
      expect(OVERSIGHT_WRITES).toContain("proposeAppealDecision");
      expect(OVERSIGHT_WRITES).not.toContain("getAppeal");
    });

    it("reads the window to appeal from the profile, and the sample cases agree with it", async () => {
      const t = make(authorityId);
      await t.signInAs("head_of_licensing");
      const { profile } = await t.api.getSession();
      expect(profile.appealWindowDays.fine).toBe(14);
      expect(profile.appealWindowDays.measure).toBe(30);
      const measureCase = await caseOf(t, "2026-027");
      const appeal = await t.api.getAppeal({ caseId: measureCase });
      expect(appeal.against.step).toBe("measure");
      expect(appeal.window.days).toBe(profile.appealWindowDays.measure);
      expect(appeal.window.endsOn).toBe("2026-12-04");
      expect(appeal.window.onTime).toBe(true);
      expect(appeal.decisionDue).toBe("2026-12-06");
      expect(appeal.status).toBe("in_progress");
      const late = await t.api.getAppeal({ caseId: await caseOf(t, "2026-031") });
      expect(late.against.step).toBe("warning");
      expect(late.window.days).toBe(profile.appealWindowDays.warning);
      expect(late.window.endsOn).toBe("2026-11-11");
      expect(late.window.onTime).toBe(false);
      expect(late.window.daysLate).toBe(2);
      expect(late.status).toBe("late_waiting");
    });

    it("keeps off the committee everybody who issued, approved or inspected in the case", async () => {
      const t = make(authorityId);
      await t.signInAs("head_of_licensing");
      const appeal = await t.api.getAppeal({ caseId: await caseOf(t, "2026-027") });
      const seated = appeal.committee.members.map((m) => m.official.id);
      expect(appeal.committee.members).toHaveLength(3);
      expect(appeal.committee.members[0]!.seat).toBe("chair");
      for (const left of appeal.committee.left) expect(seated).not.toContain(left.official.id);
      expect(appeal.committee.left.map((l) => l.why).sort()).toEqual([
        "approved",
        "inspected",
        "issued",
      ]);
    });

    it("answers not_found for a case with no appeal, outside reach and for a role with no seat", async () => {
      const t = make(authorityId);
      await t.signInAs("head_of_licensing");
      const none = await caseOf(t, "2026-036");
      const noAppeal = await failure(() => t.api.getAppeal({ caseId: none }));
      expect(isApiError(noAppeal, "not_found")).toBe(true);
      const unknown = await failure(() => t.api.getAppeal({ caseId: "nope" }));
      expect((noAppeal as Error).message).toBe((unknown as Error).message);
      const call = make(authorityId);
      await call.signInAs("call_centre");
      const denied = await failure(() =>
        call.api.getAppeal({ caseId: none.replace("036", "027") }),
      );
      expect(isApiError(denied, "not_found")).toBe(true);
    });

    it("lets only the committee chair accept or decline a late appeal, with a reason", async () => {
      const t = make(authorityId);
      await t.signInAs("head_of_licensing");
      const caseId = await caseOf(t, "2026-031");
      const denied = await failure(() =>
        t.api.decideLateAppeal({
          caseId,
          outcome: "accepted",
          reason: REASONS,
          idempotencyKey: key(),
        }),
      );
      // The head of licensing is not on the committee, so the case does not even show a seat.
      expect(isApiError(denied, "permission_denied")).toBe(true);
      const chair = make(authorityId);
      await chair.signInAs("safeguarding_lead");
      const short = await failure(() =>
        chair.api.decideLateAppeal({
          caseId,
          outcome: "accepted",
          reason: "too short",
          idempotencyKey: key(),
        }),
      );
      expect(isApiError(short, "invalid_argument")).toBe(true);
      const before = await chair.api.getAppeal({ caseId });
      expect(before.can.decideLate).toBe(true);
      const after = await chair.api.decideLateAppeal({
        caseId,
        outcome: "accepted",
        reason: REASONS,
        idempotencyKey: key(),
      });
      expect(after.status).toBe("in_progress");
      expect(after.lateRuling?.outcome).toBe("accepted");
      expect(after.hearing).not.toBeNull();
      expect(after.can.decideLate).toBe(false);
      const again = await failure(() =>
        chair.api.decideLateAppeal({
          caseId,
          outcome: "declined",
          reason: REASONS,
          idempotencyKey: key(),
        }),
      );
      expect(reasonOf(again)).toBe("not_late");
    });

    it("makes a decision final when two of three agree, and then the case and the register follow it", async () => {
      const t = make(authorityId);
      await t.signInAs("head_of_licensing");
      const caseId = await caseOf(t, "2026-027");
      const effect = await t.api.getAppealEffect({ caseId, outcome: "vary", newEnd: "2027-01-14" });
      expect(effect.problems).toEqual([]);
      expect(effect.register.before.appealInProgress).toBe(true);
      expect(effect.register.after.measure?.until).toBe("2027-01-14");
      const longer = await t.api.getAppealEffect({ caseId, outcome: "vary", newEnd: "2027-03-01" });
      expect(longer.problems).toEqual([{ field: "newEnd", reason: "not_shorter" }]);

      const chair = make(authorityId);
      // The chair is the committee's first seat; the same fixture instance carries the state.
      await chair.signInAs("safeguarding_lead");
      const invalid = await failure(() =>
        chair.api.proposeAppealDecision({
          caseId,
          outcome: "vary",
          newEnd: "2027-03-01",
          reasons: REASONS,
          idempotencyKey: key(),
        }),
      );
      expect(isApiError(invalid, "invalid_argument")).toBe(true);
      const proposed = await chair.api.proposeAppealDecision({
        caseId,
        outcome: "vary",
        newEnd: "2027-01-14",
        reasons: REASONS,
        idempotencyKey: key(),
      });
      expect(proposed.status).toBe("decision_proposed");
      expect(proposed.decision?.confirmations.filter((c) => c.status === "confirmed")).toHaveLength(
        1,
      );
      expect(proposed.can.confirm).toBe(false);
      const twice = await failure(() =>
        chair.api.proposeAppealDecision({
          caseId,
          outcome: "uphold",
          reasons: REASONS,
          idempotencyKey: key(),
        }),
      );
      expect(reasonOf(twice)).toBe("already_recorded");
      const stillOpen = await chair.api.getCase({ caseId }).catch((e) => e);
      // The chair has no cases section: the case page is not theirs, the appeal is.
      expect(isApiError(stillOpen, "permission_denied")).toBe(true);
    });

    it("moves the case, its timeline and the counts once the decision stands", async () => {
      const api = createFixtureOversightApi({ latencyMs: 0, authorityId });
      const as = async (role: string, nth = 0) => {
        const o = (await api.demo!.listDemoOfficials()).filter((x) => x.role === role)[nth]!;
        await api.demo!.signInAs({ officialId: o.id, idempotencyKey: key() });
      };
      await as("head_of_licensing");
      const caseId = (await api.listCases()).items.find((c) => c.id.endsWith("-2026-027"))!.id;
      const appealsBefore = (await api.listCases()).summary.appeals;
      await as("safeguarding_lead");
      await api.proposeAppealDecision({
        caseId,
        outcome: "vary",
        newEnd: "2027-01-14",
        reasons: REASONS,
        idempotencyKey: key(),
      });
      await as("analyst");
      const nope = await failure(() =>
        api.confirmAppealDecision({ caseId, method: "bogus" as never, idempotencyKey: key() }),
      );
      expect(isApiError(nope, "invalid_argument")).toBe(true);
      const decided = await api.confirmAppealDecision({
        caseId,
        method: "passkey",
        idempotencyKey: key(),
      });
      expect(decided.status).toBe("decided");
      expect(decided.decision?.reference).toMatch(/-004$/);
      const again = await failure(() =>
        api.confirmAppealDecision({ caseId, method: "passkey", idempotencyKey: key() }),
      );
      expect(isApiError(again, "failed_precondition")).toBe(true);
      await as("head_of_licensing");
      const view = await api.getCase({ caseId });
      expect(view.measure?.until).toBe("2027-01-14");
      expect(view.publicRegister.appealInProgress).toBe(false);
      expect(view.publicRegister.measure?.until).toBe("2027-01-14");
      expect(view.timeline.at(-1)).toMatchObject({ kind: "appeal", reason: REASONS });
      const list = await api.listCases();
      expect(list.summary.appeals).toBe(appealsBefore - 1);
      expect(list.items.find((c) => c.id === caseId)?.step).not.toBe("appeal");
    });

    it("records an appeal an academy sent, once per key, late or in time", async () => {
      const t = make(authorityId);
      await t.signInAs("head_of_licensing");
      const caseId = await caseOf(t, "2026-036");
      const bad = await failure(() =>
        t.api.fileAppeal({ caseId, grounds: "short", idempotencyKey: key() }),
      );
      expect(isApiError(bad, "invalid_argument")).toBe(true);
      const k = key();
      const first = await t.api.fileAppeal({
        caseId,
        grounds: "We ran every session within ratio since the new assistant coach started.",
        documents: 1,
        idempotencyKey: k,
      });
      const replay = await t.api.fileAppeal({
        caseId,
        grounds: "We ran every session within ratio since the new assistant coach started.",
        documents: 1,
        idempotencyKey: k,
      });
      expect(replay).toEqual(first);
      expect(first.against.step).toBe("warning");
      expect(first.status).toBe("in_progress");
      expect(first.hearing).not.toBeNull();
      const second = await failure(() =>
        t.api.fileAppeal({
          caseId,
          grounds: "A second appeal against the same warning, which must be refused.",
          idempotencyKey: key(),
        }),
      );
      expect(reasonOf(second)).toBe("appeal_exists");
      const list = await t.api.listCases();
      expect(list.summary.appeals).toBe(2);
    });

    it("sends the ladder with the authority's own windows, limits and a live example", async () => {
      const t = make(authorityId);
      await t.signInAs("head_of_licensing");
      const { profile } = await t.api.getSession();
      const ladder = await t.api.getEnforcementLadder();
      expect(ladder.rows.map((r) => r.key)).toEqual([
        "opened",
        "notice",
        "warning",
        "fine_reference",
        "pause",
        "suspension",
        "revoke",
        "ban",
        "appeal",
        "closed",
      ]);
      expect(ladder.settings.appealWindowDays).toEqual(profile.appealWindowDays);
      expect(ladder.rows.find((r) => r.key === "warning")?.appealDays).toBe(
        profile.appealWindowDays.warning,
      );
      expect(ladder.rows.find((r) => r.key === "pause")?.maxMonths).toBe(
        profile.enforcement.measureMaxMonths.pause,
      );
      expect(ladder.settings.fineSchedule?.currency).toBe(profile.fineCurrency);
      expect(ladder.summary.open).toBe(14);
      expect(ladder.example?.caseId.endsWith("-2026-027")).toBe(true);
      expect(ladder.example!.issued.by.id).not.toBe(ladder.example!.approved.by.id);
      const call = make(authorityId);
      await call.signInAs("call_centre");
      const denied = await failure(() => call.api.getEnforcementLadder());
      expect(isApiError(denied, "permission_denied")).toBe(true);
    });
  });
}
