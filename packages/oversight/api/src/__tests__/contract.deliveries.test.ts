import { describe, expect, it } from "vitest";

import { ALL_REACH } from "../testing/auth-test-kit";
import { collectMembers } from "../core/fixture/access";
import { DELIVERY_QUEUED_MS } from "../core/fixture/deliveries";
import { createFixtureOversightApi } from "../core/fixture/index";
import {
  isApiError,
  OVERSIGHT_METHOD_DOMAINS,
  OVERSIGHT_TEXT_KEYS,
  OVERSIGHT_WRITES,
  type Delivery,
} from "../index";

/*
 * DELIVERIES (apps/academorix/docs/src/internal/specs/oversight-api.md, 8.3): what became of the messages a schedule, a
 * reminder and an invitation queued, for both sample authorities. The fixture's clock is a
 * variable, so a message leaves the queue when the test says.
 */

const AUTHORITIES = ["auth_nysa", "auth_cryso"] as const;
const person = (id: string) => ({ kind: "official" as const, id });
const key = (() => {
  let n = 0;
  return () => `deliveries-test-${(n += 1)}`;
})();

const failure = async (run: () => Promise<unknown>) => {
  try {
    await run();
  } catch (error) {
    return error;
  }
  throw new Error("expected the call to fail");
};

function make(authorityId: string) {
  const clock = { at: Date.parse("2026-11-14T12:00:00Z") };
  const api = createFixtureOversightApi({ latencyMs: 0, authorityId, clock: () => clock.at });
  return {
    api,
    advance: (ms: number) => (clock.at += ms),
    async official(role: string) {
      const o = (await api.demo!.listDemoOfficials()).find((x) => x.role === role)!;
      await api.demo!.signInAs({ officialId: o.id, idempotencyKey: key() });
      return o;
    },
    async academyOf(name: string) {
      const rows = (await api.listAcademies({ limit: 100 })).items;
      return rows.find((r) => r.academy.id === `aca_${name}`)!.academy.id;
    },
  };
}

const states = (ds: readonly Delivery[] | undefined) => (ds ?? []).map((d) => d.state);

describe("the deliveries registry", () => {
  it("lists the calls in the reports domain, the retry as a write and the list as a read", () => {
    expect(OVERSIGHT_METHOD_DOMAINS.listScheduledRuns).toBe("reports");
    expect(OVERSIGHT_METHOD_DOMAINS.retryDelivery).toBe("reports");
    expect(OVERSIGHT_WRITES).toContain("retryDelivery");
    expect(OVERSIGHT_WRITES).not.toContain("listScheduledRuns");
  });

  it("has a catalogue sentence for every line of the audit log it writes", () => {
    for (const k of ["sent_scheduled_report", "sent_requirement_reminder", "retried_delivery"])
      expect(OVERSIGHT_TEXT_KEYS.auditText as readonly string[]).toContain(k);
  });
});

describe.each(AUTHORITIES)("deliveries (%s)", (authorityId) => {
  it("shows the sample sends of the schedules, one of them failed, and retries it", async () => {
    const t = make(authorityId);
    await t.official("head_of_licensing");
    const catalogue = await t.api.listReports();
    // Each sample schedule's line carries what became of its last send.
    for (const s of catalogue.scheduled)
      expect(s.lastSend?.deliveries?.length).toBe(s.lastSend?.recipients);
    const runs = await t.api.listScheduledRuns();
    expect(runs.total).toBe(3);
    // Newest first.
    const times = runs.items.map((r) => r.at);
    expect(times).toEqual([...times].sort().reverse());
    const week = runs.items.find((r) => r.scheduleId === "sch_inspections_week")!;
    expect(states(week.deliveries)).toEqual(["sent", "failed"]);
    const failed = week.deliveries[1]!;
    expect(failed).toMatchObject({ reason: "mailbox_full", attempts: 1, channel: "email" });
    expect(failed.to.kind).toBe("official");

    const again = await t.api.retryDelivery({ id: failed.id, idempotencyKey: key() });
    expect(again).toMatchObject({ id: failed.id, state: "queued", attempts: 2 });
    t.advance(DELIVERY_QUEUED_MS + 1);
    const after = (await t.api.listScheduledRuns({ scheduleId: "sch_inspections_week" })).items[0]!;
    expect(states(after.deliveries)).toEqual(["sent", "sent"]);
    // Nothing failed is left to retry, and a sent message is not sent again.
    expect(
      await failure(() => t.api.retryDelivery({ id: failed.id, idempotencyKey: key() })),
    ).toMatchObject({ code: "failed_precondition", reason: "not_failed" });
    await t.official("chairman");
    const audit = await t.api.listAuditEntries({ limit: 20 });
    expect(audit.items.some((a) => a.what.key === "retried_delivery")).toBe(true);
  });

  it("pages the runs with an opaque cursor and filters them by schedule", async () => {
    const t = make(authorityId);
    await t.official("head_of_licensing");
    const first = await t.api.listScheduledRuns({ limit: 2 });
    expect(first.items).toHaveLength(2);
    expect(first.nextCursor).toBeTruthy();
    const second = await t.api.listScheduledRuns({ limit: 2, cursor: first.nextCursor });
    expect(second.items).toHaveLength(1);
    expect(second.nextCursor).toBeUndefined();
    expect(new Set([...first.items, ...second.items].map((r) => r.id)).size).toBe(3);
    expect((await t.api.listScheduledRuns({ scheduleId: "sch_licences_expiring" })).total).toBe(1);
    expect(
      isApiError(
        await failure(() => t.api.listScheduledRuns({ cursor: "nope" })),
        "invalid_argument",
      ),
    ).toBe(true);
  });

  it("sends the first copy of a new schedule at once when asked, and the messages leave the queue", async () => {
    const t = make(authorityId);
    await t.official("head_of_licensing");
    const options = await t.api.getReportScheduleOptions();
    const input = {
      reportId: "licences_renewals",
      schedule: { every: "week" as const, weekday: 2, time: "08:00" },
      recipients: options.recipients.slice(0, 2).map((r) => person(r.id)),
      format: "csv" as const,
      editions: [options.editions[0]!],
    };
    // Without `sendNow` nothing has been sent yet, as before.
    const quiet = await t.api.scheduleReport({ ...input, idempotencyKey: key() });
    expect(quiet.lastSend).toBeNull();
    const k = key();
    const line = await t.api.scheduleReport({
      ...input,
      schedule: { every: "week", weekday: 3, time: "08:00" },
      sendNow: true,
      idempotencyKey: k,
    });
    expect(line.lastSend?.recipients).toBe(2);
    expect(states(line.lastSend?.deliveries)).toEqual(["queued", "queued"]);
    // A replay of the key sends nothing more.
    await t.api.scheduleReport({
      ...input,
      schedule: { every: "week", weekday: 3, time: "08:00" },
      sendNow: true,
      idempotencyKey: k,
    });
    const nowRuns = (await t.api.listScheduledRuns({ scheduleId: line.id })).items;
    expect(nowRuns).toHaveLength(1);
    expect(nowRuns[0]).toMatchObject({
      trigger: "now",
      reportId: "licences_renewals",
      format: "csv",
    });
    t.advance(DELIVERY_QUEUED_MS + 1);
    const sent = (await t.api.listReports()).scheduled.find((s) => s.id === line.id)!;
    expect(states(sent.lastSend?.deliveries)).toEqual(["sent", "sent"]);
    expect(sent.lastSend?.deliveries?.every((d) => d.attempts === 1)).toBe(true);
    await t.official("chairman");
    const audit = await t.api.listAuditEntries({ limit: 20 });
    const entry = audit.items.find((a) => a.what.key === "sent_scheduled_report")!;
    expect(entry.what.params).toMatchObject({ report: "licences_renewals", count: 2 });
    // Removing the schedule leaves the sends in the record.
    await t.api.removeReportSchedule({ scheduleId: line.id, idempotencyKey: key() });
    expect((await t.api.listScheduledRuns({ scheduleId: line.id })).total).toBe(1);
  });

  it("queues a requirement reminder and shows it on the requirement, and one academy's bounces", async () => {
    const t = make(authorityId);
    await t.official("head_of_licensing");
    const elite = await t.academyOf("elite");
    const requirementId = `${elite}~people.first_aid`;
    const reminded = await t.api.remindRequirement({ requirementId, idempotencyKey: key() });
    expect(states(reminded.deliveries)).toEqual(["queued"]);
    expect(reminded.deliveries[0]!.to).toEqual({ kind: "academy", id: elite });
    const view = async () => {
      const e = await t.api.getEntity({ kind: "requirement", id: requirementId });
      if (e.kind !== "requirement") throw new Error("not a requirement");
      return e;
    };
    expect(states((await view()).reminded?.deliveries)).toEqual(["queued"]);
    t.advance(DELIVERY_QUEUED_MS + 1);
    expect(states((await view()).reminded?.deliveries)).toEqual(["sent"]);

    // The academy configured as bounced: the contact address is stale.
    const falcons = await t.academyOf("falcons");
    const bad = await t.api.remindRequirement({
      requirementId: `${falcons}~people.first_aid`,
      idempotencyKey: key(),
    });
    t.advance(DELIVERY_QUEUED_MS + 1);
    const e = await t.api.getEntity({ kind: "requirement", id: `${falcons}~people.first_aid` });
    if (e.kind !== "requirement") throw new Error("not a requirement");
    expect(e.reminded?.deliveries).toEqual([
      expect.objectContaining({
        id: bad.deliveries[0]!.id,
        state: "bounced",
        reason: "mailbox_unknown",
      }),
    ]);
    // A bounce is not retried: the address is the thing to fix.
    expect(
      await failure(() =>
        t.api.retryDelivery({ id: bad.deliveries[0]!.id, idempotencyKey: key() }),
      ),
    ).toMatchObject({ code: "failed_precondition", reason: "hard_bounce" });
    await t.official("chairman");
    const audit = await t.api.listAuditEntries({ limit: 20 });
    expect(audit.items.filter((a) => a.what.key === "sent_requirement_reminder")).toHaveLength(2);
  });

  it("queues an invitation's message and shows sent, bounced and failed on the invitation", async () => {
    const t = make(authorityId);
    await t.official("head_of_licensing");
    const domain = (await t.api.getAccess()).invite.emailDomains[0]!;
    const invite = (local: string) =>
      t.api.inviteOfficial({
        email: `${local}@${domain}`,
        role: "analyst",
        admin: false,
        reach: ALL_REACH,
        extraRoles: [],
        idempotencyKey: key(),
      });
    const fine = await invite("sam.fine");
    const bounced = await invite("sam.bounce");
    const flaky = await invite("sam.fail");
    for (const o of [fine, bounced, flaky]) expect(states(o.deliveries)).toEqual(["queued"]);
    expect(fine.deliveries![0]!.to).toMatchObject({ kind: "address" });
    // The address is shown with its middle hidden.
    expect(fine.deliveries![0]!.to).toEqual({ kind: "address", masked: `s•••@${domain}` });
    t.advance(DELIVERY_QUEUED_MS + 1);
    const list = await collectMembers(t.api);
    const of = (local: string) => list.find((o) => o.email === `${local}@${domain}`)!;
    expect(states(of("sam.fine").deliveries)).toEqual(["sent"]);
    expect(of("sam.bounce").deliveries![0]).toMatchObject({
      state: "bounced",
      reason: "mailbox_unknown",
    });
    expect(of("sam.fail").deliveries![0]).toMatchObject({
      state: "failed",
      reason: "provider_unavailable",
    });
    // Only the failed one is sent again, and it goes.
    const id = of("sam.fail").deliveries![0]!.id;
    expect((await t.api.retryDelivery({ id, idempotencyKey: key() })).state).toBe("queued");
    t.advance(DELIVERY_QUEUED_MS + 1);
    const after = (await collectMembers(t.api)).find((o) => o.email === `sam.fail@${domain}`)!;
    expect(after.deliveries![0]).toMatchObject({ state: "sent", attempts: 2 });
  });

  it("keeps the sends to who may see them, and an unknown message to nobody", async () => {
    const t = make(authorityId);
    await t.official("head_of_licensing");
    const failed = (await t.api.listScheduledRuns()).items
      .flatMap((r) => r.deliveries)
      .find((d) => d.state === "failed")!;
    expect(
      isApiError(
        await failure(() => t.api.retryDelivery({ id: "dlv_none", idempotencyKey: key() })),
        "not_found",
      ),
    ).toBe(true);
    await t.official("call_centre");
    expect(isApiError(await failure(() => t.api.listScheduledRuns()), "permission_denied")).toBe(
      true,
    );
    expect(
      isApiError(
        await failure(() => t.api.retryDelivery({ id: failed.id, idempotencyKey: key() })),
        "permission_denied",
      ),
    ).toBe(true);
  });

  it("forgets the sends when the demo is reset", async () => {
    const t = make(authorityId);
    await t.official("head_of_licensing");
    const elite = await t.academyOf("elite");
    await t.api.remindRequirement({
      requirementId: `${elite}~people.first_aid`,
      idempotencyKey: key(),
    });
    await t.api.demo!.resetDemoData({ idempotencyKey: key() });
    await t.official("head_of_licensing");
    const e = await t.api.getEntity({ kind: "requirement", id: `${elite}~people.first_aid` });
    if (e.kind !== "requirement") throw new Error("not a requirement");
    expect(e.reminded).toBeNull();
    // The sample history is still there, with its failed delivery as it was.
    const failed = (await t.api.listScheduledRuns()).items
      .flatMap((r) => r.deliveries)
      .filter((d) => d.state === "failed");
    expect(failed).toHaveLength(1);
    expect(failed[0]!.attempts).toBe(1);
  });
});
