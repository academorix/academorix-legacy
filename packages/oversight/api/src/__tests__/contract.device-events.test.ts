import { describe, expect, it } from "vitest";

import { createFixtureOversightApi } from "../core/fixture/index";
import {
  DEVICE_AUDIT_EVENT_FIELDS,
  isApiError,
  OVERSIGHT_METHOD_DOMAINS,
  OVERSIGHT_TEXT_KEYS,
  OVERSIGHT_WRITES,
  type DeviceAuditEvent,
} from "../index";

/*
 * A device's audit event (ACA-862): the discard of another official's sealed items from a shared
 * device is recorded on the server once, with ids, a count and a day only. Run for both sample
 * authorities.
 */

const AUTHORITIES = ["auth_nysa", "auth_cryso"] as const;

const key = (() => {
  let n = 0;
  return () => `device-events-test-${(n += 1)}`;
})();

async function make(authorityId: string) {
  const api = createFixtureOversightApi({ latencyMs: 0, authorityId });
  const officials = await api.demo!.listDemoOfficials();
  const byRole = (role: string, nth = 0) => {
    const official = officials.filter((o) => o.role === role)[nth];
    if (!official) throw new Error(`no sample official ${nth} with role ${role}`);
    return official;
  };
  return {
    api,
    officials,
    byRole,
    async signInAs(role: string, nth = 0) {
      const official = byRole(role, nth);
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

const STEP_UP = `stp_${"0123456789abcdef".repeat(2)}`;

function eventOf(
  actorId: string,
  officialIds: string[],
  clientEventId = "dev_AAAAAAAAAAAAAAAAAAAAAA",
): DeviceAuditEvent {
  return {
    event: "inspection.foreign_unsent.discarded",
    clientEventId,
    actorId,
    stepUpId: STEP_UP,
    count: 3,
    officialIds,
    deletionDay: "2026-11-14",
  };
}

describe("the device audit event's place in the contract", () => {
  it("is a write of the inspections domain whose line has a catalogue key", () => {
    expect(OVERSIGHT_WRITES).toContain("reportDeviceEvent");
    expect(OVERSIGHT_METHOD_DOMAINS.reportDeviceEvent).toBe("inspections");
    expect(OVERSIGHT_TEXT_KEYS.auditText).toContain("foreign_unsent_discarded");
    expect([...DEVICE_AUDIT_EVENT_FIELDS].sort()).toEqual(
      [
        "actorId",
        "clientEventId",
        "count",
        "deletionDay",
        "event",
        "officialIds",
        "stepUpId",
      ].sort(),
    );
  });
});

describe.each(AUTHORITIES)("a device's audit event (%s)", (authorityId) => {
  it("records one audit line for one discard; a replay of the same event id adds none", async () => {
    const { api, officials, signInAs } = await make(authorityId);
    const me = await signInAs("inspector");
    const other = officials.find((o) => o.id !== me.id && o.role === "inspector")!;
    const event = eventOf(me.id, [other.id]);

    const first = await api.reportDeviceEvent({ ...event, idempotencyKey: key() });
    expect(first).toMatchObject({ clientEventId: event.clientEventId, recorded: true });
    // The same event again, as a device that never heard the first answer: a new key, the same id.
    const again = await api.reportDeviceEvent({ ...event, idempotencyKey: key() });
    expect(again).toEqual({ ...first, recorded: false });

    await signInAs("chairman");
    const log = await api.listAuditEntries({ limit: 100 });
    const lines = log.items.filter((line) => line.what.key === "foreign_unsent_discarded");
    expect(lines).toHaveLength(1);
    const [line] = lines;
    expect(line!.id).toBe(first.auditId);
    expect(line!.kind).toBe("inspection");
    expect(line!.reference).toBe(STEP_UP);
    expect(line!.actor).toMatchObject({ kind: "official" });
    expect((line!.actor as { official: { id: string } }).official.id).toBe(me.id);
    expect(line!.what.params).toEqual({ count: 3, day: "2026-11-14", officials: other.id });
  });

  it("rejects a payload that carries an item's content, and records nothing", async () => {
    const { api, officials, signInAs } = await make(authorityId);
    const me = await signInAs("inspector");
    const other = officials.find((o) => o.id !== me.id && o.role === "inspector")!;
    const event = eventOf(me.id, [other.id], "dev_BBBBBBBBBBBBBBBBBBBBBB");
    for (const extra of [
      { items: [{ inspectionId: "ins_today_3", itemId: "fence_no_gap", answer: "not_met" }] },
      { value: { note: "gate open" } },
      { data: "c2VhbGVk", iv: "AAAAAAAAAAAAAAAA" },
    ]) {
      const refused = await failure(() =>
        api.reportDeviceEvent({ ...event, ...extra, idempotencyKey: key() } as never),
      );
      expect(isApiError(refused, "invalid_argument")).toBe(true);
      expect((refused as { details: { field: string }[] }).details[0]!.field).toBe(
        Object.keys(extra)[0],
      );
    }
    for (const wrong of [
      { event: "inspection.items.read" },
      { clientEventId: "1" },
      { stepUpId: "step-up" },
      { count: 0 },
      { officialIds: [] },
      { officialIds: [me.id] },
      { deletionDay: "14 Nov" },
    ]) {
      const refused = await failure(() =>
        api.reportDeviceEvent({ ...event, ...wrong, idempotencyKey: key() } as never),
      );
      expect(isApiError(refused, "invalid_argument")).toBe(true);
    }

    await signInAs("chairman");
    const log = await api.listAuditEntries({ limit: 100 });
    expect(log.items.some((line) => line.what.key === "foreign_unsent_discarded")).toBe(false);
  });

  it("answers not_found for an official outside the caller's authority or another actor", async () => {
    const { api, officials, signInAs } = await make(authorityId);
    const me = await signInAs("inspector");
    const colleague = officials.find((o) => o.id !== me.id)!;

    // An official the caller's authority does not have, named among the items' owners.
    const unknown = await failure(() =>
      api.reportDeviceEvent({
        ...eventOf(me.id, ["ofc_other_authority"], "dev_CCCCCCCCCCCCCCCCCCCCCC"),
        idempotencyKey: key(),
      }),
    );
    expect(isApiError(unknown, "not_found")).toBe(true);

    // Another official as the actor: a device reports its own official's discard only, with
    // the same answer as an id that does not exist.
    for (const actorId of [colleague.id, "ofc_other_authority"]) {
      const refused = await failure(() =>
        api.reportDeviceEvent({
          ...eventOf(actorId, [me.id], "dev_DDDDDDDDDDDDDDDDDDDDDD"),
          idempotencyKey: key(),
        }),
      );
      expect(isApiError(refused, "not_found")).toBe(true);
      expect((refused as Error).message).toBe((unknown as Error).message);
    }
  });

  it("keeps each authority's events apart: another authority neither sees nor replays them", async () => {
    const { api, officials, signInAs } = await make(authorityId);
    const elsewhere = await make(AUTHORITIES.find((a) => a !== authorityId)!);
    const me = await signInAs("inspector");
    const colleague = officials.find((o) => o.id !== me.id && o.role === "inspector")!;
    const event = eventOf(me.id, [colleague.id], "dev_FFFFFFFFFFFFFFFFFFFFFF");
    const here = await api.reportDeviceEvent({ ...event, idempotencyKey: key() });
    expect(here.recorded).toBe(true);

    // The other authority's chairman does not see the line.
    await elsewhere.signInAs("chairman");
    const theirLog = await elsewhere.api.listAuditEntries({ limit: 100 });
    expect(theirLog.items.some((line) => line.what.key === "foreign_unsent_discarded")).toBe(false);

    // The same event id sent there by one of its own officials is not a replay of this one:
    // it is that authority's own first event, recorded in its own log.
    const there = await elsewhere.signInAs("inspector");
    const other = elsewhere.officials.find((o) => o.id !== there.id && o.role === "inspector")!;
    const answer = await elsewhere.api.reportDeviceEvent({
      ...eventOf(there.id, [other.id], event.clientEventId),
      idempotencyKey: key(),
    });
    expect(answer.recorded).toBe(true);
  });

  it("is refused for a role that makes no visits", async () => {
    const { api, officials, signInAs } = await make(authorityId);
    const chairman = await signInAs("chairman");
    const other = officials.find((o) => o.id !== chairman.id)!;
    const refused = await failure(() =>
      api.reportDeviceEvent({
        ...eventOf(chairman.id, [other.id], "dev_GGGGGGGGGGGGGGGGGGGGGG"),
        idempotencyKey: key(),
      }),
    );
    expect(isApiError(refused, "permission_denied")).toBe(true);
  });
});
