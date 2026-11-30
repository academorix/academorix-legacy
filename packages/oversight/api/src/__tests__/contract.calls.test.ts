import { describe, expect, it } from "vitest";

import { createFixtureOversightApi } from "../core/fixture/index";
import { isApiError, OVERSIGHT_METHOD_DOMAINS, OVERSIGHT_WRITES } from "../index";

const AUTHORITIES = ["auth_nysa", "auth_cryso"] as const;

const key = (() => {
  let n = 0;
  return () => `calls-test-${(n += 1)}`;
})();

function make(authorityId: string) {
  const api = createFixtureOversightApi({ latencyMs: 0, authorityId });
  return {
    api,
    async signInAs(role: string) {
      const official = (await api.demo!.listDemoOfficials()).find((o) => o.role === role);
      if (!official) throw new Error(`no sample official with role ${role}`);
      await api.demo!.signInAs({ officialId: official.id, idempotencyKey: key() });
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

const TEXT = "The caller asked to join in October and was told to wait, and no one answered twice.";
const PHONE = "+971 50 000 0047";

/*
 * CALLS (board CcCallCentre), in the style of contract.test.ts: written against `OversightApi`,
 * run for both sample authorities.
 */
for (const authorityId of AUTHORITIES) {
  describe(`call centre: ${authorityId}`, () => {
    const paused = async (t: ReturnType<typeof make>) => {
      const list = await t.api.listAcademies({ limit: 100 });
      return list.items.find((a) => a.licence.status === "paused")!;
    };

    it("is the call centre's own section, and answers nobody else", async () => {
      expect(OVERSIGHT_METHOD_DOMAINS.getCallDesk).toBe("calls");
      for (const m of ["logComplaint", "logUnlicensedOperator", "logSafetyCall"] as const)
        expect(OVERSIGHT_WRITES).toContain(m);
      const t = make(authorityId);
      await t.signInAs("call_centre");
      const session = await t.api.getSession();
      expect(session.can.sections[0]).toBe("calls");
      expect(session.can.logCalls).toBe(true);
      const other = make(authorityId);
      await other.signInAs("head_of_licensing");
      const denied = await failure(() => other.api.getCallDesk());
      expect(isApiError(denied, "permission_denied")).toBe(true);
    });

    it("looks an academy up by name or number and gives what a family could read, with what to say", async () => {
      const t = make(authorityId);
      await t.signInAs("call_centre");
      const target = await paused(t);
      const byName = await t.api.lookupCallAcademy({ query: target.academy.name.en.slice(0, 6) });
      expect(byName.outcome).toBe("found");
      const hit = byName.matches.find((m) => m.academy.id === target.academy.id)!;
      expect(hit.licenceStatus).toBe("paused");
      const byNumber = await t.api.lookupCallAcademy({ query: hit.licenceNumber });
      expect(byNumber.matches.map((m) => m.academy.id)).toEqual([target.academy.id]);
      const view = await t.api.getCallAcademy({ academyId: target.academy.id });
      expect(view.facts.licence.status).toBe("paused");
      expect(view.facts.licence.number).toBe(hit.licenceNumber);
      expect(view.script.say.key).toBe("paused_appeal");
      expect(view.script.ifAsked?.key).toBe("paused_appeal");
      expect(view.script.existingMembers?.key).toBe("paused");
      expect(view.complaints.items).toHaveLength(2);
      expect(view.complaints.last12Months).toBe(2);
      expect(view.passTo.academyToldWithinWorkingDays).toBe(2);
      // Nothing a family could not see: no score, no number about children or staff.
      expect(JSON.stringify(view.facts)).not.toMatch(/"score"|"athletes"/);
    });

    it("answers none for an academy the register does not have, and refuses a query that is too short", async () => {
      const t = make(authorityId);
      await t.signInAs("call_centre");
      const none = await t.api.lookupCallAcademy({ query: "XX-0000-9999" });
      expect(none).toMatchObject({ outcome: "none", matches: [] });
      const short = await failure(() => t.api.lookupCallAcademy({ query: "a" }));
      expect(isApiError(short, "invalid_argument")).toBe(true);
    });

    it("logs a complaint once per key, keeps the number masked and tells the academy only when the caller agrees", async () => {
      const t = make(authorityId);
      await t.signInAs("call_centre");
      const target = await paused(t);
      const bad = await failure(() =>
        t.api.logComplaint({
          academyId: target.academy.id,
          relation: "parent_or_guardian",
          topic: "communication",
          text: "Call me back on +971 50 000 0047 please about the coach",
          academyMayBeTold: true,
          idempotencyKey: key(),
        }),
      );
      expect(isApiError(bad, "invalid_argument")).toBe(true);
      const k = key();
      const input = {
        academyId: target.academy.id,
        relation: "parent_or_guardian" as const,
        topic: "communication" as const,
        text: TEXT,
        callbackNumber: PHONE,
        academyMayBeTold: true,
        idempotencyKey: k,
      };
      const first = await t.api.logComplaint(input);
      expect(await t.api.logComplaint(input)).toEqual(first);
      expect(first.callback?.masked).toBe("+971 50 ••• 0047");
      expect(first.academyTold).not.toBeNull();
      expect(first.status).toBe("passed_to_licensing");
      expect(JSON.stringify(first)).not.toContain("000 0047");
      const quiet = await t.api.logComplaint({
        ...input,
        academyMayBeTold: false,
        idempotencyKey: key(),
      });
      expect(quiet.academyTold).toBeNull();
      expect(quiet.status).toBe("logged");
      const view = await t.api.getCallAcademy({ academyId: target.academy.id });
      expect(view.complaints.items).toHaveLength(4);
      expect(view.complaints.items[0]!.id).not.toBe(view.complaints.items[1]!.id);
      expect((await t.api.getCallDesk()).logged.complaints).toBe(2);
    });

    it("raises a serious alert for an unlicensed operator and for a safety call, and the safeguarding counts follow", async () => {
      const t = make(authorityId);
      await t.signInAs("call_centre");
      const before = (await t.api.getSession()).counts.alerts!;
      const short = await failure(() =>
        t.api.logUnlicensedOperator({ description: "too short", idempotencyKey: key() }),
      );
      expect(isApiError(short, "invalid_argument")).toBe(true);
      const logged = await t.api.logUnlicensedOperator({
        description:
          "Trains children at a hall near the market, called Sunrise Sports on its flyers.",
        idempotencyKey: key(),
      });
      expect(logged.alertRaised).toBe(true);
      const target = await paused(t);
      const safety = await t.api.logSafetyCall({
        academyId: target.academy.id,
        handling: "transferred",
        idempotencyKey: key(),
      });
      expect(safety).toMatchObject({
        alertRaised: true,
        academyTold: false,
        handling: "transferred",
      });
      const after = (await t.api.getSession()).counts.alerts!;
      expect(after).toEqual({ open: before.open + 2, serious: before.serious + 2 });
      const bad = await failure(() =>
        t.api.logSafetyCall({ handling: "later" as never, idempotencyKey: key() }),
      );
      expect(isApiError(bad, "invalid_argument")).toBe(true);
      // No name and no detail: only a time, a count and who logged it.
      expect(Object.keys(safety).sort()).toEqual(
        ["academyTold", "alertRaised", "at", "by", "handling", "id"].sort(),
      );

      await t.signInAs("safeguarding_lead");
      const view = await t.api.getSafeguarding();
      expect(view.kpis.concernsRaised30Days).toEqual({ kind: "exact", n: 18 });
      const row = view.byAcademy!.items.find((r) => r.academy.id === target.academy.id)!;
      expect(row.concerns30Days).toBe(2);
      // The academy is not told: nothing about the call is in its own page.
      expect(JSON.stringify(view)).not.toMatch(/"(callback|text|description)"/);
    });

    it("forgets what was logged when the demo is reset", async () => {
      const t = make(authorityId);
      await t.signInAs("call_centre");
      await t.api.logSafetyCall({ handling: "self", idempotencyKey: key() });
      expect((await t.api.getCallDesk()).logged.safety).toBe(1);
      await t.api.demo!.resetDemoData({ idempotencyKey: key() });
      await t.signInAs("call_centre");
      expect((await t.api.getCallDesk()).logged.safety).toBe(0);
    });
  });
}
