import { describe, expect, it } from "vitest";

import { createFixtureOversightApi } from "./fixture/index";
import { isApiError } from "./index";

/*
 * ALERTS (board CcAlerts), in the style of contract.test.ts: written against `OversightApi` and
 * run for both sample authorities. The list is cut to reach before it counts, a safeguarding
 * alert is only a row that exists for anyone but the safeguarding role, and what an official does
 * with an alert is kept by the server and shows in the wall's figures.
 */

const AUTHORITIES = ["auth_nysa", "auth_cryso"] as const;

const key = (() => {
  let n = 0;
  return () => `alerts-test-${(n += 1)}`;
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

const LONG = "The figures were checked against the academy's own records and agree.";

describe.each(AUTHORITIES)("alerts (%s)", (authorityId) => {
  it("lists the board's 23 open alerts, serious first and newest first, 4 of them serious", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const view = await api.listAlerts({ limit: 100 });
    expect(view.counts).toMatchObject({ open: 23, serious: 4 });
    expect(view.total).toBe(23);
    expect(view.items).toHaveLength(23);
    const rank = { serious: 0, warning: 1, info: 2 } as const;
    const order = view.items.map((a) => rank[a.level]);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    // The pinned safeguarding alert leads; inside a level the newest comes first.
    expect(view.items[0]!.pinned).toBe(true);
    const warnings = view.items.filter((a) => a.level === "warning").map((a) => a.since);
    expect(warnings).toEqual([...warnings].sort().reverse());
    // Numbers are the authority's own and unique.
    expect(new Set(view.items.map((a) => a.number)).size).toBe(23);
  });

  it("adds up to the wall's figures, per level, for every role that has both", async () => {
    for (const role of ["head_of_licensing", "chairman", "safeguarding_lead"]) {
      const { api, signInAs } = make(authorityId);
      await signInAs(role);
      const [wall, list] = await Promise.all([api.getWall(), api.listAlerts({ limit: 100 })]);
      const by = (level: string) => list.items.filter((a) => a.level === level).length;
      expect(by("serious"), role).toBe(wall.alerts.serious);
      expect(by("warning"), role).toBe(wall.alerts.warning);
      expect(by("info"), role).toBe(wall.alerts.info);
    }
  });

  it("cuts to the caller's reach before counting, and refuses a scope outside it", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("inspector", 0);
    const session = await api.getSession();
    const view = await api.listAlerts({ limit: 100 });
    const wall = await api.getWall();
    expect(view.total).toBe(wall.alerts.open);
    expect(view.counts.open).toBe(session.counts.alerts!.open);
    expect(view.total).toBeLessThan(23);
    const offices = session.profile.organisation.offices.map((o) => o.id);
    const outside = offices.find((id) => !session.reach.officeIds.includes(id))!;
    const error = await failure(() => api.listAlerts({ scope: outside }));
    expect(isApiError(error, "not_found")).toBe(true);
  });

  it("shows a safeguarding alert only as a row, and its academy only to the safeguarding role", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const view = await api.listAlerts({ limit: 100 });
    const row = view.items.find((a) => a.signal === "safeguarding_alert")!;
    expect(row).toMatchObject({ restricted: true, canOpen: false, academy: null, areaId: null });
    expect(row.can).toEqual({ acknowledge: false, assign: false, dismiss: false });
    // A search never matches its academy: the answer cannot give it away.
    const academy = (await api.listAcademies({ limit: 100 })).items.find(
      (r) => r.academy.name.en.length > 5,
    )!;
    expect(academy).toBeDefined();
    const entity = await failure(() => api.getEntity({ kind: "alert", id: row.id }));
    expect(isApiError(entity, "not_found")).toBe(true);
    const ack = await failure(() =>
      api.acknowledgeAlert({ alertId: row.id, idempotencyKey: key() }),
    );
    expect(isApiError(ack, "not_found")).toBe(true);

    const lead = make(authorityId);
    await lead.signInAs("safeguarding_lead");
    const own = (await lead.api.listAlerts({ limit: 100 })).items.find(
      (a) => a.signal === "safeguarding_alert",
    )!;
    expect(own.restricted).toBe(false);
    expect(own.academy).not.toBeNull();
    const name = own.academy!.name.en.toLowerCase().slice(0, 8);
    expect((await lead.api.listAlerts({ search: name })).total).toBeGreaterThan(0);
    const other = await api.listAlerts({ search: name });
    expect(other.items.find((a) => a.signal === "safeguarding_alert")).toBeUndefined();
  });

  it("gives a role without the section nothing, and a role without the capability no actions", async () => {
    const analyst = make(authorityId);
    await analyst.signInAs("analyst");
    const denied = await failure(() => analyst.api.listAlerts());
    expect(isApiError(denied, "permission_denied")).toBe(true);

    const desk = make(authorityId);
    await desk.signInAs("call_centre");
    const view = await desk.api.listAlerts({ limit: 100 });
    expect(view.total).toBeGreaterThan(0);
    expect(view.items.every((a) => !a.can.acknowledge && !a.can.assign && !a.can.dismiss)).toBe(
      true,
    );
    const target = view.items.find((a) => !a.restricted)!;
    const error = await failure(() =>
      desk.api.acknowledgeAlert({ alertId: target.id, idempotencyKey: key() }),
    );
    expect(isApiError(error, "permission_denied")).toBe(true);
  });

  it("filters by level, signal, assignee and search, and counts the caller's own", async () => {
    const { api, signInAs } = make(authorityId);
    const me = await signInAs("head_of_licensing");
    const serious = await api.listAlerts({ level: "serious", limit: 100 });
    expect(serious.total).toBe(4);
    const ratio = await api.listAlerts({ signal: "sessions_below_ratio" });
    expect(ratio.items.every((a) => a.signal === "sessions_below_ratio")).toBe(true);
    const mine = await api.listAlerts({ tab: "mine" });
    expect(mine.total).toBe(mine.counts.mine);
    expect(mine.total).toBe(3);
    expect(mine.items.every((a) => a.assignedTo?.id === me.id)).toBe(true);
    const unassigned = await api.listAlerts({ assignee: "unassigned", limit: 100 });
    expect(unassigned.items.every((a) => a.assignedTo === null)).toBe(true);
    const number = serious.items[1]!.number;
    expect((await api.listAlerts({ search: number })).items.map((a) => a.number)).toEqual([number]);
    expect((await api.listAlerts({ search: "no such academy" })).total).toBe(0);
    const page = await api.listAlerts({ limit: 8 });
    expect(page.items).toHaveLength(8);
    expect(page.nextCursor).toBeDefined();
    const next = await api.listAlerts({ limit: 8, cursor: page.nextCursor });
    expect(next.items[0]!.id).not.toBe(page.items[0]!.id);
  });

  it("acknowledges and assigns for real, and the same key changes nothing twice", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const target = (await api.listAlerts({ limit: 100 })).items.find(
      (a) => a.can.acknowledge && !a.assignedTo,
    )!;
    const k = key();
    const first = await api.acknowledgeAlert({ alertId: target.id, idempotencyKey: k });
    expect(first.acknowledged).not.toBeNull();
    expect(first.can.acknowledge).toBe(false);
    expect(await api.acknowledgeAlert({ alertId: target.id, idempotencyKey: k })).toEqual(first);
    const after = (await api.listAlerts({ limit: 100 })).items.find((a) => a.id === target.id)!;
    expect(after.acknowledged).not.toBeNull();
    expect((await api.listAlerts({ limit: 100 })).counts.open).toBe(23);

    const view = await api.listAlerts();
    const to = view.assignees[0]!;
    const assigned = await api.assignAlert({
      alertId: target.id,
      officialId: to.id,
      idempotencyKey: key(),
    });
    expect(assigned.assignedTo?.id).toBe(to.id);
    const entity = await api.getEntity({ kind: "alert", id: target.id });
    expect(entity.kind === "alert" && entity.assignedTo?.id).toBe(to.id);
    const none = await api.assignAlert({
      alertId: target.id,
      officialId: null,
      idempotencyKey: key(),
    });
    expect(none.assignedTo).toBeNull();
  });

  it("refuses to assign an alert to an official who cannot see it", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const view = await api.listAlerts({ limit: 100 });
    const inspectorB = view.assignees.find((o) => o.name.en.length > 0)!;
    expect(inspectorB).toBeDefined();
    const officials = await api.demo!.listDemoOfficials();
    const b = officials.filter((o) => o.role === "inspector")[0]!;
    const c = officials.filter((o) => o.role === "inspector")[1]!;
    const northern = view.items.find((a) => a.assignedTo?.id === c.id && !a.restricted)!;
    const error = await failure(() =>
      api.assignAlert({ alertId: northern.id, officialId: b.id, idempotencyKey: key() }),
    );
    expect(isApiError(error, "failed_precondition")).toBe(true);
    expect(isApiError(error) && error.reason).toBe("assignee_out_of_reach");
    const lead = officials.find((o) => o.role === "safeguarding_lead")!;
    const notLead = view.items.find((a) => a.signal === "sessions_below_ratio")!;
    expect(
      (await api.assignAlert({ alertId: notLead.id, officialId: lead.id, idempotencyKey: key() }))
        .assignedTo?.id,
    ).toBe(lead.id);
  });

  it("dismisses with a written reason, and the wall, the session and the lists follow", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const before = await api.getWall();
    const target = (await api.listAlerts({ limit: 100 })).items.find(
      (a) => a.level === "warning" && a.can.dismiss,
    )!;
    const short = await failure(() =>
      api.dismissAlert({
        alertId: target.id,
        reason: "other",
        note: "too short",
        ifReturns: "next_week",
        idempotencyKey: key(),
      }),
    );
    expect(isApiError(short, "invalid_argument")).toBe(true);
    expect(isApiError(short) && short.details.map((d) => d.field)).toEqual(["note"]);

    const done = await api.dismissAlert({
      alertId: target.id,
      reason: "handled_in_case",
      note: LONG,
      ifReturns: "only_if_worse",
      idempotencyKey: key(),
    });
    expect(done.dismissed?.reason).toBe("handled_in_case");
    expect(done.can).toEqual({ acknowledge: false, assign: false, dismiss: false });

    const after = await api.getWall();
    expect(after.alerts.open).toBe(before.alerts.open - 1);
    expect(after.alerts.warning).toBe(before.alerts.warning - 1);
    expect((await api.getSession()).counts.alerts!.open).toBe(22);
    const open = await api.listAlerts({ limit: 100 });
    expect(open.counts.open).toBe(22);
    expect(open.items.find((a) => a.id === target.id)).toBeUndefined();
    const dismissed = await api.listAlerts({ tab: "dismissed" });
    expect(dismissed.items.map((a) => a.id)).toContain(target.id);
    expect(dismissed.counts.dismissed).toBe(4);
    // A second dismissal is refused: it is not open any more.
    const again = await failure(() =>
      api.dismissAlert({
        alertId: target.id,
        reason: "other",
        note: LONG,
        ifReturns: "next_week",
        idempotencyKey: key(),
      }),
    );
    expect(isApiError(again, "failed_precondition")).toBe(true);
    // The line is in the audit log with the official's name, never a reason text.
    const log = await api.listAuditEntries({ limit: 100 }).catch(() => null);
    if (log) expect(JSON.stringify(log)).not.toContain(LONG);
  });

  it("opens an alert's drawer with its rule, figures, history and story", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const row = (await api.listAlerts({ signal: "sessions_below_ratio" })).items[0]!;
    const entity = await api.getEntity({ kind: "alert", id: row.id });
    if (entity.kind !== "alert") throw new Error("expected an alert");
    expect(entity.number).toBe(row.number);
    expect(entity.detail.rule.key).toBe("sessions_below_ratio");
    expect(entity.detail.figures.map((f) => f.key)).toEqual([
      "sessions_run",
      "below_ratio",
      "tolerance",
    ]);
    expect(entity.detail.history).toHaveLength(6);
    expect(entity.detail.byAgeBand.map((b) => b.band)).toEqual(["8_11", "12_15"]);
    expect(entity.detail.story.length).toBeGreaterThanOrEqual(2);
    expect(entity.detail.standing).toBeDefined();
    // Sessions and adults are counted: nothing of a child's identity is in the answer.
    expect(JSON.stringify(entity)).not.toMatch(/athlete_name|dateOfBirth/);
  });

  it("forgets the demo's alert actions when the demo is reset", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const target = (await api.listAlerts({ limit: 100 })).items.find((a) => a.can.acknowledge)!;
    await api.acknowledgeAlert({ alertId: target.id, idempotencyKey: key() });
    await api.demo!.resetDemoData({ idempotencyKey: key() });
    await signInAs("head_of_licensing");
    const row = (await api.listAlerts({ limit: 100 })).items.find((a) => a.id === target.id)!;
    expect(row.acknowledged).toBeNull();
  });
});
