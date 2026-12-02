import { describe, expect, it } from "vitest";

import { createFixtureOversightApi } from "../core/fixture/index";
import {
  isApiError,
  OVERSIGHT_METHOD_DOMAINS,
  OVERSIGHT_WRITES,
  type OversightApi,
} from "../index";

/*
 * SETUP domain and the first run (design canvas, board CcFirstRun), in the style of
 * contract.test.ts: written against `OversightApi`, run for both sample authorities.
 */

const AUTHORITIES = ["auth_nysa", "auth_cryso"] as const;

const key = (() => {
  let n = 0;
  return () => `setup-test-${(n += 1)}`;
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
    firstRun: (on: boolean) =>
      api.demo!.setDemoShow({ show: "firstRun", on, idempotencyKey: key() }),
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

/** No shape of the first run may hold a figure about children. */
const childFigures = (api: OversightApi) =>
  api.getFirstRun().then((view) => JSON.stringify(view).match(/"kind":"(value|suppressed)"/));

describe.each(AUTHORITIES)("first run (%s)", (authorityId) => {
  it("lists its calls in the registry", () => {
    expect(OVERSIGHT_METHOD_DOMAINS.getFirstRun).toBe("setup");
    expect(OVERSIGHT_METHOD_DOMAINS.remindWaitingAcademies).toBe("setup");
    expect(OVERSIGHT_WRITES).toContain("remindWaitingAcademies");
  });

  it("is off until the demo shows it, and reset switches it off again", async () => {
    const { api, signInAs, firstRun } = make(authorityId);
    await signInAs("head_of_licensing");
    expect((await api.getSession())!.setup).toBeNull();
    expect(await api.demo!.getDemoShows()).toEqual({
      firstRun: false,
      safeguardingWithoutTriage: false,
      registerBeforeFirstCycle: false,
      brandNotPublished: false,
      betaGate: false,
      connectionLost: false,
    });
    const before = await failure(() => api.getFirstRun());
    expect(isApiError(before, "failed_precondition")).toBe(true);
    expect((before as { reason?: string }).reason).toBe("setup_finished");

    await firstRun(true);
    expect((await api.demo!.getDemoShows()).firstRun).toBe(true);
    expect((await api.getSession())!.setup).toMatchObject({ done: 4, of: 6 });

    await api.demo!.resetDemoData({ idempotencyKey: key() });
    expect((await api.demo!.getDemoShows()).firstRun).toBe(false);
  });

  it("gives the board's first day to the head of licensing", async () => {
    const { api, signInAs, firstRun } = make(authorityId);
    await signInAs("head_of_licensing");
    await firstRun(true);
    const view = await api.getFirstRun();
    expect(view.steps).toEqual({ done: 4, of: 6 });
    expect(view.academies).toEqual({ invited: 12, linked: 5, onPortal: 3, waiting: 4 });
    expect(view.pack).toEqual({ version: "1", publishedOn: "2026-11-12", standards: 28 });
    expect(view.evidence).toEqual({ academies: 5, requirementsEach: 28, dueFrom: "2026-12-01" });
    expect(view.waiting.academies).toHaveLength(4);
    expect(view.waiting.reminded).toBeNull();
    expect(view.waiting.canRemind).toBe(true);
    expect(await childFigures(api)).toBeNull();
  });

  it("empties the queues: the rail counts are 0 and nothing was inspected yet", async () => {
    const { api, signInAs, firstRun } = make(authorityId);
    await signInAs("head_of_licensing");
    await firstRun(true);
    const session = (await api.getSession())!;
    for (const count of Object.values(session.counts)) {
      if (count === null) continue;
      expect(typeof count === "number" ? count : count.open).toBe(0);
    }
    expect(await api.getRiskList({})).toEqual([]);
  });

  it("cuts the waiting academies to the caller's reach", async () => {
    const whole = make(authorityId);
    await whole.signInAs("head_of_licensing");
    await whole.firstRun(true);
    const all = (await whole.api.getFirstRun()).waiting.academies.map((a) => a.id);

    const { api, signInAs, firstRun } = make(authorityId);
    await signInAs("inspector");
    await firstRun(true);
    const session = (await api.getSession())!;
    const canSeeOverview = session.can.sections.includes("overview");
    // Without the overview section the server refuses the read.
    const refusal = canSeeOverview ? null : await failure(() => api.getFirstRun());
    expect(canSeeOverview || isApiError(refusal, "permission_denied")).toBe(true);
    if (!canSeeOverview) return;
    const mine = await api.getFirstRun();
    expect(mine.academies.invited).toBeLessThan(12);
    expect(mine.waiting.academies.length).toBeLessThan(all.length);
    for (const a of mine.waiting.academies) expect(all).toContain(a.id);
    // An inspector does not manage licences: the server says so, and enforces it.
    expect(mine.waiting.canRemind).toBe(false);
  });

  it("sends one reminder a day, and only for a role that manages licences", async () => {
    const { api, signInAs, firstRun } = make(authorityId);
    await signInAs("head_of_licensing");
    await firstRun(true);
    const sent = await api.remindWaitingAcademies({ idempotencyKey: key() });
    expect(sent.reminded).not.toBeNull();
    expect(sent.canRemind).toBe(false);
    expect((await api.getFirstRun()).waiting.reminded).toEqual(sent.reminded);

    const again = await failure(() => api.remindWaitingAcademies({ idempotencyKey: key() }));
    expect(isApiError(again, "failed_precondition")).toBe(true);
    expect((again as { reason?: string }).reason).toBe("already_reminded");

    await signInAs("inspector");
    const denied = await failure(() => api.remindWaitingAcademies({ idempotencyKey: key() }));
    expect(isApiError(denied, "permission_denied")).toBe(true);
  });

  it("replays a reminder with the same key without sending twice", async () => {
    const { api, signInAs, firstRun } = make(authorityId);
    await signInAs("head_of_licensing");
    await firstRun(true);
    const idempotencyKey = key();
    const first = await api.remindWaitingAcademies({ idempotencyKey });
    expect(await api.remindWaitingAcademies({ idempotencyKey })).toEqual(first);
  });

  it("refuses the reminder once set-up is over, and needs a session", async () => {
    const { api, signInAs } = make(authorityId);
    expect(isApiError(await failure(() => api.getFirstRun()), "unauthenticated")).toBe(true);
    await signInAs("head_of_licensing");
    const over = await failure(() => api.remindWaitingAcademies({ idempotencyKey: key() }));
    expect(isApiError(over, "failed_precondition")).toBe(true);
    expect((over as { reason?: string }).reason).toBe("setup_finished");
  });
});
