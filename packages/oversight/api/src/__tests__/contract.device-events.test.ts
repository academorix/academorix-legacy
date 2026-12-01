import { describe, expect, it } from "vitest";

import { AUTHORITIES, apiFailure, DAY, HOUR, key, makeAuth, START } from "../testing/auth-test-kit";
import { stepUpIdOf, type StepUpProof } from "../core/device-vault/index";
import {
  DEVICE_AUDIT_EVENT_FIELDS,
  OVERSIGHT_METHOD_DOMAINS,
  OVERSIGHT_TEXT_KEYS,
  OVERSIGHT_WRITES,
  type AuditEntry,
  type DeviceAuditEvent,
  type OversightApi,
} from "../index";

/*
 * A device's audit event (ACA-862): the discard of another official's sealed items from a shared
 * device is recorded on the server once, with ids, a count and a day only. The step-up id it names
 * is checked against the server's own step-up records of the caller (ACA-2620): a line whose
 * step-up the server holds is verified; any other is still written, with the detail
 * `step_up_unverified`. The other officials are named on the line, never as ids in its words. Run
 * for both sample authorities, on a clock the test holds (`makeAuth`, Monday 16 Nov 09:00 UTC).
 */

type Kit = ReturnType<typeof makeAuth>;

/** A format-valid step-up id no session of anyone's ever had. */
const MADE_UP = `stp_${"0123456789abcdef".repeat(2)}`;
const UNVERIFIED = { key: "step_up_unverified" };

function demoOf(api: OversightApi) {
  const demo = api.demo;
  if (!demo) throw new Error("the fixture adapter has its demo calls");
  return demo;
}

/** Another sample official of the role, not `me`. */
async function otherThan(t: Kit, me: { id: string }, role = "inspector") {
  const other = (await demoOf(t.api).listDemoOfficials()).find(
    (o) => o.id !== me.id && o.role === role,
  );
  if (!other) throw new Error(`no other sample official with role ${role}`);
  return other;
}

/** The session's own step-up answer, as the inspector app reads it (`session.auth`). */
async function proofOf(api: OversightApi): Promise<StepUpProof> {
  return (await api.getSession()).auth;
}

const dayOf = (proof: StepUpProof) => proof.serverNow.slice(0, 10);

function eventOf(over: {
  actorId: string;
  officialIds: string[];
  stepUpId: string;
  deletionDay: string;
  clientEventId?: string;
}): DeviceAuditEvent {
  return {
    event: "inspection.foreign_unsent.discarded",
    clientEventId: over.clientEventId ?? "dev_AAAAAAAAAAAAAAAAAAAAAA",
    actorId: over.actorId,
    stepUpId: over.stepUpId,
    count: 3,
    officialIds: over.officialIds,
    deletionDay: over.deletionDay,
  };
}

/** The discard lines of the log, as the chairman reads them. */
async function discardLines(t: Kit): Promise<AuditEntry[]> {
  await t.signInAs("chairman");
  const log = await t.api.listAuditEntries({ limit: 100 });
  return log.items.filter((line) => line.what.key === "foreign_unsent_discarded");
}

function onlyLine(lines: readonly AuditEntry[]): AuditEntry {
  expect(lines).toHaveLength(1);
  const [line] = lines;
  if (!line) throw new Error("no discard line");
  return line;
}

describe("the device audit event's place in the contract", () => {
  it("is a write of the inspections domain whose line and detail have catalogue keys", () => {
    expect(OVERSIGHT_WRITES).toContain("reportDeviceEvent");
    expect(OVERSIGHT_METHOD_DOMAINS.reportDeviceEvent).toBe("inspections");
    expect(OVERSIGHT_TEXT_KEYS.auditText).toContain("foreign_unsent_discarded");
    expect(OVERSIGHT_TEXT_KEYS.auditText).toContain("step_up_unverified");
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
  it("verifies the step-up the server answered: one line, the officials named, a replay adds none", async () => {
    const t = makeAuth(authorityId);
    const me = await t.signInAs("inspector");
    const other = await otherThan(t, me);
    const proof = await proofOf(t.api);
    const event = eventOf({
      actorId: me.id,
      officialIds: [other.id],
      stepUpId: stepUpIdOf(proof),
      deletionDay: dayOf(proof),
    });

    const first = await t.api.reportDeviceEvent({ ...event, idempotencyKey: key() });
    expect(first).toMatchObject({ clientEventId: event.clientEventId, recorded: true });
    // The same event again, as a device that never heard the first answer: a new key, the same id.
    const again = await t.api.reportDeviceEvent({ ...event, idempotencyKey: key() });
    expect(again).toEqual({ ...first, recorded: false });

    const line = onlyLine(await discardLines(t));
    expect(line).toMatchObject({
      id: first.auditId,
      kind: "inspection",
      reference: event.stepUpId,
      actor: { kind: "official", official: { id: me.id } },
      officials: [{ id: other.id, name: other.name }],
    });
    expect(line.detail).toBeUndefined();
    // The sentence carries a count and a day; the officials are refs, never ids in its words.
    expect(line.what.params).toEqual({ count: 3, day: dayOf(proof) });
    expect(JSON.stringify(line.what)).not.toContain(other.id);

    // A search by the other official's name finds the line.
    const [name] = Object.values(other.name);
    if (!name) throw new Error("the sample official has a name");
    const found = await t.api.listAuditEntries({ q: name, limit: 100 });
    expect(found.items.map((l) => l.id)).toContain(first.auditId);
  });

  it("verifies a step-up the official completed with a code while the window is enforced", async () => {
    const t = makeAuth(authorityId);
    const me = await t.signInAs("inspector");
    const other = await otherThan(t, me);
    await demoOf(t.api).setDemoAuth({ stepUp: "stale", idempotencyKey: key() });
    expect((await proofOf(t.api)).authLevel).toBe("standard");

    t.advance(5 * 60_000);
    await t.api.beginStepUp({ purpose: "security_setting" });
    const { secondFactorCode } = await demoOf(t.api).getDemoAuthSamples();
    const done = await t.api.completeStepUp({ code: secondFactorCode });
    expect(done.outcome).toBe("elevated");
    const proof = await proofOf(t.api);
    expect(proof.authLevel).toBe("elevated");

    await t.api.reportDeviceEvent({
      ...eventOf({
        actorId: me.id,
        officialIds: [other.id],
        stepUpId: stepUpIdOf(proof),
        deletionDay: dayOf(proof),
        clientEventId: "dev_EEEEEEEEEEEEEEEEEEEEEE",
      }),
      idempotencyKey: key(),
    });
    const line = onlyLine(await discardLines(t));
    expect(line.reference).toBe(stepUpIdOf(proof));
    expect(line.detail).toBeUndefined();
  });

  it("still verifies the step-up once the session that made it has ended", async () => {
    const t = makeAuth(authorityId);
    const me = await t.signInAs("inspector");
    const other = await otherThan(t, me);
    const proof = await proofOf(t.api);
    // The device goes offline; the official signs out, and later in again on a new session.
    await t.api.signOut({ idempotencyKey: key() });
    t.advance(2 * HOUR);
    await t.signInAs("inspector");
    expect((await proofOf(t.api)).sessionId).not.toBe(proof.sessionId);

    await t.api.reportDeviceEvent({
      ...eventOf({
        actorId: me.id,
        officialIds: [other.id],
        stepUpId: stepUpIdOf(proof),
        deletionDay: dayOf(proof),
        clientEventId: "dev_HHHHHHHHHHHHHHHHHHHHHH",
      }),
      idempotencyKey: key(),
    });
    expect(onlyLine(await discardLines(t)).detail).toBeUndefined();
  });

  it("marks the line unverified for a step-up the server's records do not hold", async () => {
    const t = makeAuth(authorityId);
    // A colleague's own, real step-up on their own session.
    const colleague = await t.signInAs("inspector", 1);
    const theirs = stepUpIdOf(await proofOf(t.api));
    const me = await t.signInAs("inspector");
    const other = await otherThan(t, me);
    const proof = await proofOf(t.api);
    const mine = stepUpIdOf(proof);
    const today = dayOf(proof);
    const claims: { name: string; stepUpId: string; deletionDay: string }[] = [
      { name: "made up", stepUpId: MADE_UP, deletionDay: today },
      // The caller's own session handle with a window end the server never answered.
      {
        name: "own handle, other time",
        stepUpId: stepUpIdOf({
          ...proof,
          stepUpUntil: new Date(START + 7 * 60_000 + 13_000).toISOString(),
        }),
        deletionDay: today,
      },
      { name: "another official's step-up", stepUpId: theirs, deletionDay: today },
      // The caller's own step-up, with a deletion day outside that session's time.
      { name: "before the sign-in", stepUpId: mine, deletionDay: "2026-11-01" },
      {
        name: "after the window",
        stepUpId: mine,
        deletionDay: new Date(START + 2 * DAY).toISOString().slice(0, 10),
      },
    ];
    expect(colleague.id).not.toBe(me.id);

    const receipts = new Map<string, string>();
    for (const [n, claim] of claims.entries()) {
      const receipt = await t.api.reportDeviceEvent({
        ...eventOf({
          actorId: me.id,
          officialIds: [other.id],
          stepUpId: claim.stepUpId,
          deletionDay: claim.deletionDay,
          clientEventId: `dev_UNVERIFIED${String(n).padStart(10, "0")}`,
        }),
        idempotencyKey: key(),
      });
      // The items are gone from the device either way: the line is written, not refused.
      expect(receipt.recorded).toBe(true);
      receipts.set(receipt.auditId, claim.name);
    }

    const lines = await discardLines(t);
    expect(lines).toHaveLength(claims.length);
    for (const line of lines) {
      expect(receipts.has(line.id)).toBe(true);
      expect({ claim: receipts.get(line.id), detail: line.detail }).toEqual({
        claim: receipts.get(line.id),
        detail: UNVERIFIED,
      });
      // The device's claim is kept for whoever looks into it, next to the warning.
      expect(line.reference).toMatch(/^stp_[0-9a-f]{32}$/);
      expect(line.officials).toEqual([expect.objectContaining({ id: other.id })]);
    }
  });

  it("rejects a payload that carries an item's content, and records nothing", async () => {
    const t = makeAuth(authorityId);
    const me = await t.signInAs("inspector");
    const other = await otherThan(t, me);
    const event = eventOf({
      actorId: me.id,
      officialIds: [other.id],
      stepUpId: MADE_UP,
      deletionDay: "2026-11-16",
      clientEventId: "dev_BBBBBBBBBBBBBBBBBBBBBB",
    });
    for (const extra of [
      { items: [{ inspectionId: "ins_today_3", itemId: "fence_no_gap", answer: "not_met" }] },
      { value: { note: "gate open" } },
      { data: "c2VhbGVk", iv: "AAAAAAAAAAAAAAAA" },
    ]) {
      const refused = await apiFailure(() =>
        t.api.reportDeviceEvent(Object.assign({ ...event, idempotencyKey: key() }, extra)),
      );
      expect(refused.code).toBe("invalid_argument");
      expect(refused.details[0]?.field).toBe(Object.keys(extra)[0]);
    }
    for (const wrong of [
      { event: "inspection.items.read" },
      { clientEventId: "1" },
      { stepUpId: "step-up" },
      { stepUpId: `stp_${"0123456789ABCDEF".repeat(2)}` },
      { count: 0 },
      { officialIds: [] },
      { officialIds: [me.id] },
      { deletionDay: "14 Nov" },
    ]) {
      const refused = await apiFailure(() =>
        t.api.reportDeviceEvent(Object.assign({ ...event, idempotencyKey: key() }, wrong)),
      );
      expect(refused.code).toBe("invalid_argument");
    }

    expect(await discardLines(t)).toEqual([]);
  });

  it("answers not_found for an official outside the caller's authority or another actor", async () => {
    const t = makeAuth(authorityId);
    const me = await t.signInAs("inspector");
    const colleague = await otherThan(t, me);
    const proof = await proofOf(t.api);
    const stepUpId = stepUpIdOf(proof);

    // An official the caller's authority does not have, named among the items' owners.
    const unknown = await apiFailure(() =>
      t.api.reportDeviceEvent({
        ...eventOf({
          actorId: me.id,
          officialIds: ["ofc_other_authority"],
          stepUpId,
          deletionDay: dayOf(proof),
          clientEventId: "dev_CCCCCCCCCCCCCCCCCCCCCC",
        }),
        idempotencyKey: key(),
      }),
    );
    expect(unknown.code).toBe("not_found");

    // Another official as the actor: a device reports its own official's discard only, with
    // the same answer as an id that does not exist.
    for (const actorId of [colleague.id, "ofc_other_authority"]) {
      const refused = await apiFailure(() =>
        t.api.reportDeviceEvent({
          ...eventOf({
            actorId,
            officialIds: [me.id],
            stepUpId,
            deletionDay: dayOf(proof),
            clientEventId: "dev_DDDDDDDDDDDDDDDDDDDDDD",
          }),
          idempotencyKey: key(),
        }),
      );
      expect(refused.code).toBe("not_found");
      expect(refused.message).toBe(unknown.message);
    }
    expect(await discardLines(t)).toEqual([]);
  });

  it("keeps each authority's events apart: another authority neither sees nor replays them", async () => {
    const t = makeAuth(authorityId);
    const elsewhere = makeAuth(AUTHORITIES.find((a) => a !== authorityId) ?? authorityId);
    const me = await t.signInAs("inspector");
    const colleague = await otherThan(t, me);
    const proof = await proofOf(t.api);
    const event = eventOf({
      actorId: me.id,
      officialIds: [colleague.id],
      stepUpId: stepUpIdOf(proof),
      deletionDay: dayOf(proof),
      clientEventId: "dev_FFFFFFFFFFFFFFFFFFFFFF",
    });
    const here = await t.api.reportDeviceEvent({ ...event, idempotencyKey: key() });
    expect(here.recorded).toBe(true);

    // The other authority's chairman does not see the line.
    expect(await discardLines(elsewhere)).toEqual([]);

    // The same event id sent there by one of its own officials is not a replay of this one:
    // it is that authority's own first event, recorded in its own log. This authority's step-up
    // is not one of that authority's records, so its line is unverified there.
    const there = await elsewhere.signInAs("inspector");
    const other = await otherThan(elsewhere, there);
    const answer = await elsewhere.api.reportDeviceEvent({
      ...eventOf({
        actorId: there.id,
        officialIds: [other.id],
        stepUpId: event.stepUpId,
        deletionDay: event.deletionDay,
        clientEventId: event.clientEventId,
      }),
      idempotencyKey: key(),
    });
    expect(answer.recorded).toBe(true);
    expect(onlyLine(await discardLines(elsewhere)).detail).toEqual(UNVERIFIED);
  });

  it("is refused for a role that makes no visits", async () => {
    const t = makeAuth(authorityId);
    const chairman = await t.signInAs("chairman");
    const other = await otherThan(t, chairman, "inspector");
    const proof = await proofOf(t.api);
    const refused = await apiFailure(() =>
      t.api.reportDeviceEvent({
        ...eventOf({
          actorId: chairman.id,
          officialIds: [other.id],
          stepUpId: stepUpIdOf(proof),
          deletionDay: dayOf(proof),
          clientEventId: "dev_GGGGGGGGGGGGGGGGGGGGGG",
        }),
        idempotencyKey: key(),
      }),
    );
    expect(refused.code).toBe("permission_denied");
  });
});
