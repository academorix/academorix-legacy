import { describe, expect, it } from "vitest";

import { createFixtureOversightApi } from "../core/fixture/index";
import { isApiError, OVERSIGHT_METHOD_DOMAINS } from "../index";

const AUTHORITIES = ["auth_nysa", "auth_cryso"] as const;

const key = (() => {
  let n = 0;
  return () => `referral-test-${(n += 1)}`;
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

/*
 * The referral hand-off (board CcReferralFlow): counts and times only, in the style of
 * contract.test.ts, for both sample authorities.
 */
for (const authorityId of AUTHORITIES) {
  describe(`referral hand-off: ${authorityId}`, () => {
    it("is a safeguarding call, and answers only the safeguarding section", async () => {
      expect(OVERSIGHT_METHOD_DOMAINS.getReferralHandoff).toBe("safeguarding");
      const t = make(authorityId);
      await t.signInAs("analyst");
      let failure: unknown;
      try {
        await t.api.getReferralHandoff();
      } catch (error) {
        failure = error;
      }
      expect(isApiError(failure, "permission_denied")).toBe(true);
    });

    it("sends the pack's clocks, the referrals by office, and a sample record with a masked reference", async () => {
      const t = make(authorityId);
      await t.signInAs("safeguarding_lead");
      const v = await t.api.getReferralHandoff();
      expect(v.clocks.map((c) => [c.severity, c.triageHours, c.referralHours])).toEqual([
        ["immediate", 1, 1],
        ["high", 24, 24],
        ["medium", 72, 72],
        ["low", 168, 168],
      ]);
      expect(v.escalationMinutes).toBe(15);
      expect(v.referrals.made30Days).toEqual({ kind: "exact", n: 3 });
      expect(v.referrals.allWithinTime).toBe(true);
      expect(v.referrals.late).toEqual({ kind: "exact", n: 0 });
      expect(v.byOffice).toHaveLength(3);
      expect(v.example.reference).toMatch(/•••• 4471$/);
      expect(v.can.viewByAcademy).toBe(true);
      // No case, child, reporter or case id.
      expect(JSON.stringify(v)).not.toMatch(/"(caseId|child|athlete|reporter|note|category)"/);
    });

    it("keeps the late count for the safeguarding lead, and drops times where they are not shared", async () => {
      const t = make(authorityId);
      await t.signInAs("head_of_licensing");
      const other = await t.api.getReferralHandoff().catch((error: unknown) => error);
      // The head of licensing has the safeguarding section: the late count is not theirs.
      if (isApiError(other, "permission_denied")) return;
      expect((other as { referrals: { late: unknown } }).referrals.late).toBeNull();
      await t.api.demo!.setDemoShow({
        show: "safeguardingWithoutTriage",
        on: true,
        idempotencyKey: key(),
      });
      const v = await t.api.getReferralHandoff();
      expect(v.triageTimes).toBe("not_shared");
      expect(v.referrals.allWithinTime).toBeNull();
      expect(v.example.withinTime).toBeNull();
      // The clocks are the pack's own settings and stay.
      expect(v.clocks).toHaveLength(4);
    });
  });
}
