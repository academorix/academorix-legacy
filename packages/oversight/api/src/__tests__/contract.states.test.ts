import { describe, expect, it } from "vitest";

import { createFixtureOversightApi } from "../core/fixture/index";
import { isApiError, type DemoShow } from "../index";

/*
 * The states of an authority the design canvas added in version 11 (boards CcSafeguardingModes,
 * PubRegisterFirst, CcBrandStates), in the style of contract.test.ts: written against
 * `OversightApi`, run for both sample authorities. Each is decided by the server; the demo
 * switches it on for the sample world.
 */

const AUTHORITIES = ["auth_nysa", "auth_cryso"] as const;

const key = (() => {
  let n = 0;
  return () => `states-test-${(n += 1)}`;
})();

function make(authorityId: string) {
  const api = createFixtureOversightApi({ latencyMs: 0, authorityId });
  return {
    api,
    async signInAs(role: string, nth = 0) {
      const official = (await api.demo!.listDemoOfficials()).filter((o) => o.role === role)[nth];
      if (!official) throw new Error(`no sample official ${nth} with role ${role}`);
      await api.demo!.signInAs({ officialId: official.id, idempotencyKey: key() });
    },
    show: (show: DemoShow, on = true) => api.demo!.setDemoShow({ show, on, idempotencyKey: key() }),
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

describe.each(AUTHORITIES)("safeguarding without triage times (%s)", (authorityId) => {
  it("shares triage times by default", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("safeguarding_lead");
    const view = await api.getSafeguarding();
    expect(view.triageTimes).toBe("shared");
    expect(view.kpis.triage).not.toBeNull();
    expect(view.kpis.triageOverdueNow).not.toBeNull();
  });

  it("sends no triage time at all where they are not shared", async () => {
    const { api, signInAs, show } = make(authorityId);
    await signInAs("safeguarding_lead");
    const shared = await api.getSafeguarding();
    await show("safeguardingWithoutTriage");
    const view = await api.getSafeguarding();
    expect(view.triageTimes).toBe("not_shared");
    expect(view.kpis.triage).toBeNull();
    expect(view.kpis.triageOverdueNow).toBeNull();
    expect(view.kpis.referralsAllWithinTime).toBeNull();
    expect(view.overdue).toEqual([]);
    expect(view.bySeverity).toEqual([]);
    for (const office of view.byOffice) {
      expect(office.triage).toBeNull();
      expect(office.triageOverdueNow).toBeNull();
    }
    for (const row of view.byAcademy!.items) {
      expect(row.triage12Months).toBeNull();
      expect(row.overdueNow).toBeNull();
      expect(row.overdue).toBeUndefined();
    }
    // What is not a triage time is the same as before.
    expect(view.kpis.concernsRaised30Days).toEqual(shared.kpis.concernsRaised30Days);
    expect(view.kpis.referrals30Days).toEqual(shared.kpis.referrals30Days);
    expect(view.kpis.namedLead).toEqual(shared.kpis.namedLead);
    expect(view.kpis.training).toEqual(shared.kpis.training);
    expect(view.withoutLead).toEqual(shared.withoutLead);
  });

  it("keeps triage times off the wall, the overview and the minister's report", async () => {
    const { api, signInAs, show } = make(authorityId);
    await signInAs("chairman");
    await show("safeguardingWithoutTriage");
    expect((await api.getWall()).safeguarding.triagedOnTime).toBeNull();
    const overview = await api.getOverview();
    expect(overview.safety.triagedOnTime).toBeNull();
    expect(overview.safety.referrals.allWithinTime).toBeNull();
    const report = await api.getMinisterReport();
    expect(report.safety.triagedOnTime).toBeNull();
    expect(report.safety.referrals.allWithinTime).toBeNull();
  });

  it("raises no alert from a triage time", async () => {
    const { api, signInAs, show } = make(authorityId);
    await signInAs("safeguarding_lead");
    const ref = { kind: "alert", id: "alr_safeguarding_triage" } as const;
    await expect(api.getEntity(ref)).resolves.toMatchObject({ kind: "alert" });
    await show("safeguardingWithoutTriage");
    expect(isApiError(await failure(() => api.getEntity(ref)), "not_found")).toBe(true);
    await signInAs("chairman");
    expect((await api.getWall()).alerts.top.map((a) => a.id)).not.toContain(ref.id);
  });
});

describe.each(AUTHORITIES)("the register before the first full cycle (%s)", (authorityId) => {
  it("shows standards results by default", async () => {
    const { api } = make(authorityId);
    expect((await api.getRegisterContext()).standardsResults).toEqual({ shown: true });
    const page = await api.searchRegister();
    expect(page.items.every((card) => card.band !== null)).toBe(true);
  });

  it("sends no band word before the first cycle, to anyone", async () => {
    const { api, show } = make(authorityId);
    const before = await api.searchRegister();
    await show("registerBeforeFirstCycle");
    expect((await api.getRegisterContext()).standardsResults).toEqual({
      shown: false,
      from: "2027-06-30",
    });
    const page = await api.searchRegister();
    expect(page.total).toBe(before.total);
    for (const card of page.items) {
      expect(card.band).toBeNull();
      const entry = await api.getRegisterEntry({ slug: card.slug });
      expect(entry.band).toBeNull();
      expect(entry.standards).toBeNull();
      expect(entry.badge).toBe(false);
      // The licence and the final inspections stay public.
      expect(entry.licence).toEqual(card.licence);
      expect(entry.inspections.length).toBeGreaterThan(0);
      expect(JSON.stringify(entry)).not.toMatch(/"(meets|improving|below|provisional)"/);
    }
  });
});

describe.each(AUTHORITIES)("a brand that is not published (%s)", (authorityId) => {
  it("is published for both sample authorities", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    expect((await api.getSession()).authority.brand.published).toBe(true);
  });

  it("says so on every answer that carries the authority", async () => {
    const { api, signInAs, show } = make(authorityId);
    await signInAs("head_of_licensing");
    await show("brandNotPublished");
    expect((await api.getSession()).authority.brand.published).toBe(false);
    expect((await api.getSession())!.authority.brand.published).toBe(false);
    expect((await api.getRegisterContext()).authority.brand.published).toBe(false);
    await show("brandNotPublished", false);
    expect((await api.getSession()).authority.brand.published).toBe(true);
  });

  it("refuses a state the demo does not know", async () => {
    const { api } = make(authorityId);
    const unknown = await failure(() =>
      api.demo!.setDemoShow({ show: "nope" as DemoShow, on: true, idempotencyKey: key() }),
    );
    expect(isApiError(unknown, "not_found")).toBe(true);
  });
});
