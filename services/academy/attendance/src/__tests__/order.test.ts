import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { attendance, people } from "~encore/clients";

import { idem } from "#lib/testing";
import { auditRecorded } from "../../../../platform/audit/src/infra/topics";
import { recordChanged } from "../../../../platform/live/src/infra/topics";
import { draft } from "../../../people/src/__tests__/testing";
import { opsWorld, soonSession, type OpsWorld } from "../../../scheduling/src/__tests__/test-world";
import {
  attendanceCorrected,
  attendanceRejected,
  attendanceSubmitted,
} from "../modules/attendance/events/events.event";

/*
 * The order of this service's writes, pinned through what a caller, the topics and the audit
 * topic can see. The endpoints are hand-written (durable idempotency, cross-service reads before
 * the key), and the files around them (audit recorder, cache, middlewares, erasure) are
 * generated, so any change to how either is built must keep every case here green without
 * editing it:
 *
 *   session (scheduling) -> permission / input checks -> the Idempotency-Key checks
 *     -> one durable transaction (key row and write commit together)
 *     -> topics, then the audit line, then the live notice, only when the write was fresh
 *
 * A replay publishes nothing (except markAthlete's live notice, today's behaviour); a refused
 * or failed write audits nothing; the audit line comes after the topic of the same write. The
 * quirks found while reading (the replay announce of markAthlete, a replace of an `active`
 * band that records no line, a durable replay that is not scoped to the actor) are pinned as
 * today's behaviour so nobody changes them inside a refactor.
 *
 * Fake names only; one academy for the file, a fresh session per case.
 */

interface Failure {
  code: string;
  message: string;
}

const failure = async (p: Promise<unknown>): Promise<Failure | "ok"> => {
  try {
    await p;
    return "ok";
  } catch (e) {
    const err = e as { code?: string; message?: string };
    return { code: err.code ?? String(e), message: err.message ?? "" };
  }
};

// A header that is missing is refused by Encore before the handler runs; an empty one reaches it.
const noKey = "";

const MISSING_KEY = "Idempotency-Key header is required";
const BAD_KEY = "Idempotency-Key must be 8–128 characters [A-Za-z0-9_.:-]";

const band = () => `04${Math.random().toString(16).slice(2, 12).toUpperCase()}`;

let w: OpsWorld;

const audits = vi.spyOn(auditRecorded, "publish");
const submittedTopic = vi.spyOn(attendanceSubmitted, "publish");
const rejectedTopic = vi.spyOn(attendanceRejected, "publish");
const correctedTopic = vi.spyOn(attendanceCorrected, "publish");
const live = vi.spyOn(recordChanged, "publish");

beforeAll(async () => {
  w = await opsWorld("attord");
  audits.mockResolvedValue("msg");
  submittedTopic.mockResolvedValue("msg");
  rejectedTopic.mockResolvedValue("msg");
  correctedTopic.mockResolvedValue("msg");
  live.mockResolvedValue("msg");
});

afterAll(() => {
  audits.mockRestore();
  submittedTopic.mockRestore();
  rejectedTopic.mockRestore();
  correctedTopic.mockRestore();
  live.mockRestore();
});

/**
 * The audit lines about one register (target id = the session id), oldest first, with their call
 * order. Only `attendance_register.*` lines: the session's own `session.created` line (scheduling,
 * same target id) is not the register's.
 */
const registerLines = (eventId: string, action?: string) =>
  audits.mock.calls
    .map(([m], i) => ({ m, order: audits.mock.invocationCallOrder[i]! }))
    .filter(
      ({ m }) =>
        m.target.id === eventId &&
        m.action.startsWith("attendance_register.") &&
        (!action || m.action === action),
    );

/** The live notices about one session's register. */
const liveNotices = (eventId: string) =>
  live.mock.calls.filter(([m]) => m.resource === "attendance" && m.id === eventId);

const eventTopics = <M extends { eventId: string }>(
  spy: { mock: { calls: [M][]; invocationCallOrder: number[] } },
  eventId: string,
) =>
  spy.mock.calls
    .map(([m], i) => ({ m, order: spy.mock.invocationCallOrder[i]! }))
    .filter(({ m }) => m.eventId === eventId);

async function newSession(minutes: number) {
  const eventId = await soonSession(w, minutes);
  const sheet = await attendance.attendance({ eventId }, { authData: w.headCoach });
  return {
    eventId,
    version: sheet.version,
    athlete: w.u10.athletes[0]!,
    other: w.u10.athletes[1]!,
  };
}

/** The assistant coach submits a register (it stays `submitted`; the head coach confirms). */
async function assistantSubmits(eventId: string) {
  const sheet = await attendance.attendance({ eventId }, { authData: w.coach });
  return attendance.saveAttendance(
    { idempotencyKey: idem(), eventId, marks: [], version: sheet.version, submit: true },
    { authData: w.coach },
  );
}

const total = (c: { present: number; late: number; absent: number; excused: number }) =>
  c.present + c.late + c.absent + c.excused;

describe("order of the register writes", () => {
  it("O1 a draft save publishes one audit line; a replay publishes nothing", async () => {
    const s = await newSession(20);
    const key = idem();
    const req = {
      idempotencyKey: key,
      eventId: s.eventId,
      marks: [
        { athleteId: s.athlete, status: "present" },
        { athleteId: s.other, status: "late", minutesLate: 5 },
      ],
      version: s.version,
      submit: false,
    };
    const saved = await attendance.saveAttendance(req, { authData: w.headCoach });
    expect(saved.state).toBe("draft");

    const lines = registerLines(s.eventId);
    expect(lines).toHaveLength(1);
    expect(lines[0]!.m).toMatchObject({
      version: 1,
      tenantId: w.tenantId,
      action: "attendance_register.saved",
      target: { type: "attendance_register", id: s.eventId, eventId: s.eventId },
      changes: [{ field: "marks", after: 2, class: "public" }],
      reason: null,
      idempotencyKey: key,
      actor: { userId: w.headCoach.userID },
    });
    expect(lines[0]!.m.scopePath.startsWith(w.rootPath)).toBe(true);
    expect(liveNotices(s.eventId)).toHaveLength(1);

    const replay = await attendance.saveAttendance(req, { authData: w.headCoach });
    expect(replay.version).toBe(saved.version);
    expect(registerLines(s.eventId)).toHaveLength(1);
    expect(liveNotices(s.eventId)).toHaveLength(1);
  });

  it("O2 a submit publishes the topic first, then one audit line named by who submitted", async () => {
    const assistant = await newSession(21);
    const done = await assistantSubmits(assistant.eventId);
    expect(done.state).toBe("submitted");
    const sub = registerLines(assistant.eventId);
    expect(sub).toHaveLength(1);
    expect(sub[0]!.m.action).toBe("attendance_register.submitted");
    expect(sub[0]!.m.actor.userId).toBe(w.coach.userID);
    const counts = (
      sub[0]!.m.changes[0] as unknown as {
        after: { present: number; late: number; absent: number; excused: number };
      }
    ).after;
    expect(sub[0]!.m.changes[0]).toMatchObject({ field: "counts", class: "public" });
    expect(total(counts)).toBe(done.marks.length);
    const topic = eventTopics(submittedTopic, assistant.eventId);
    expect(topic).toHaveLength(1);
    expect(topic[0]!.m.state).toBe("submitted");
    expect(topic[0]!.order).toBeLessThan(sub[0]!.order);

    // The head coach's own submit confirms the register in one step.
    const head = await newSession(22);
    const key = idem();
    const confirmed = await attendance.saveAttendance(
      {
        idempotencyKey: key,
        eventId: head.eventId,
        marks: [],
        version: head.version,
        submit: true,
      },
      { authData: w.headCoach },
    );
    expect(confirmed.state).toBe("confirmed");
    const lines = registerLines(head.eventId);
    expect(lines.map((l) => l.m.action)).toEqual(["attendance_register.locked"]);
    expect(lines[0]!.m.idempotencyKey).toBe(key);
    const headTopic = eventTopics(submittedTopic, head.eventId);
    expect(headTopic).toHaveLength(1);
    expect(headTopic[0]!.m.state).toBe("confirmed");
    expect(headTopic[0]!.order).toBeLessThan(lines[0]!.order);
  });

  it("O3 lock: a fresh lock audits after the topic; a replay publishes nothing; a new key audits again", async () => {
    const s = await newSession(23);
    await assistantSubmits(s.eventId);
    const key = idem();
    const first = await attendance.lockAttendance(
      { idempotencyKey: key, eventId: s.eventId },
      { authData: w.headCoach },
    );
    expect(first.state).toBe("confirmed");
    const locked = () => registerLines(s.eventId, "attendance_register.locked");
    expect(locked()).toHaveLength(1);
    const topic = eventTopics(submittedTopic, s.eventId).filter((t) => t.m.state === "confirmed");
    expect(topic).toHaveLength(1);
    expect(topic[0]!.order).toBeLessThan(locked()[0]!.order);

    const replay = await attendance.lockAttendance(
      { idempotencyKey: key, eventId: s.eventId },
      { authData: w.headCoach },
    );
    expect(replay).toEqual(first);
    expect(locked()).toHaveLength(1);
    expect(
      eventTopics(submittedTopic, s.eventId).filter((t) => t.m.state === "confirmed"),
    ).toHaveLength(1);

    // Today's behaviour: a NEW key on an already confirmed register is a fresh no-op write that
    // announces and audits again.
    await attendance.lockAttendance(
      { idempotencyKey: idem(), eventId: s.eventId },
      { authData: w.headCoach },
    );
    expect(locked()).toHaveLength(2);
  });

  it("O4 send-back: the topic first, then one audit line with the reason; a replay and a refusal publish nothing", async () => {
    const s = await newSession(24);
    await assistantSubmits(s.eventId);
    const key = idem();
    const reason = "Check the late arrivals";
    const back = await attendance.rejectAttendance(
      { idempotencyKey: key, eventId: s.eventId, reason },
      { authData: w.headCoach },
    );
    expect(back.state).toBe("draft");
    const rejected = eventTopics(rejectedTopic, s.eventId);
    const lines = registerLines(s.eventId, "attendance_register.rejected");
    expect(rejected).toHaveLength(1);
    expect(lines).toHaveLength(1);
    expect(rejected[0]!.order).toBeLessThan(lines[0]!.order);
    expect(lines[0]!.m).toMatchObject({
      reason,
      changes: [{ field: "state", before: "submitted", after: "draft", class: "public" }],
      idempotencyKey: key,
    });

    await attendance.rejectAttendance(
      { idempotencyKey: key, eventId: s.eventId, reason },
      { authData: w.headCoach },
    );
    expect(eventTopics(rejectedTopic, s.eventId)).toHaveLength(1);
    expect(registerLines(s.eventId, "attendance_register.rejected")).toHaveLength(1);

    // A draft cannot be sent back: nothing published for the refusal.
    expect(
      await failure(
        attendance.rejectAttendance(
          { idempotencyKey: idem(), eventId: s.eventId, reason },
          { authData: w.headCoach },
        ),
      ),
    ).toMatchObject({ code: "failed_precondition" });
    expect(eventTopics(rejectedTopic, s.eventId)).toHaveLength(1);
    expect(registerLines(s.eventId, "attendance_register.rejected")).toHaveLength(1);
  });

  it("O5 correction: the topic first, then one audit line with the reason, which the topic never carries", async () => {
    const s = await newSession(25);
    await attendance.saveAttendance(
      {
        idempotencyKey: idem(),
        eventId: s.eventId,
        marks: [{ athleteId: s.athlete, status: "present" }],
        version: s.version,
        submit: true,
      },
      { authData: w.headCoach },
    );
    const reason = "was not there at all";
    await attendance.correctMark(
      {
        idempotencyKey: idem(),
        eventId: s.eventId,
        athleteId: s.athlete,
        status: "absent",
        reason,
      },
      { authData: w.headCoach },
    );
    const corrected = eventTopics(correctedTopic, s.eventId);
    const lines = registerLines(s.eventId, "attendance_register.mark_corrected");
    expect(corrected).toHaveLength(1);
    expect(lines).toHaveLength(1);
    expect(corrected[0]!.order).toBeLessThan(lines[0]!.order);
    expect(lines[0]!.m).toMatchObject({
      reason,
      changes: [
        { field: "athleteId", after: s.athlete, class: "public" },
        { field: "status", before: "present", after: "absent", class: "public" },
      ],
    });
    expect(JSON.stringify(corrected[0]!.m)).not.toContain(reason);
  });

  it("O6 markAthlete audits nothing, and announces on a replay too (today's behaviour)", async () => {
    const s = await newSession(26);
    const key = idem();
    const req = {
      idempotencyKey: key,
      eventId: s.eventId,
      athleteId: s.athlete,
      status: "late",
      minutesLate: 5,
    };
    await attendance.markAthlete(req, { authData: w.coach });
    expect(registerLines(s.eventId)).toHaveLength(0);
    expect(liveNotices(s.eventId)).toHaveLength(1);
    await attendance.markAthlete(req, { authData: w.coach });
    expect(registerLines(s.eventId)).toHaveLength(0);
    expect(liveNotices(s.eventId)).toHaveLength(2);
  });

  it("O10 the checks that read other services come before the key, the key checks before the write", async () => {
    const open = await newSession(27);
    const later = await soonSession(w, 120); // opens 30 minutes before its start: not yet
    const mark = { athleteId: open.athlete, status: "present" };

    for (const name of ["saveAttendance", "markAthlete", "rejectAttendance"] as const) {
      const call = (
        eventId: string,
        key: string,
        who: typeof w.coach,
        bad = false,
        reason = "needs a look",
      ) => {
        if (name === "saveAttendance")
          return attendance.saveAttendance(
            {
              idempotencyKey: key,
              eventId,
              marks: [bad ? { ...mark, status: "bogus" } : mark],
              version: 0,
              submit: false,
            },
            { authData: who },
          );
        if (name === "markAthlete")
          return attendance.markAthlete(
            { idempotencyKey: key, eventId, ...(bad ? { ...mark, status: "bogus" } : mark) },
            { authData: who },
          );
        return attendance.rejectAttendance(
          { idempotencyKey: key, eventId, reason: bad ? "   " : reason },
          { authData: who },
        );
      };

      // A guardian is told the session is not found, key or no key.
      expect(await failure(call(open.eventId, noKey, w.guardian))).toMatchObject({
        code: "not_found",
        message: "session not found",
      });

      // An invalid request beats a missing key.
      expect(await failure(call(open.eventId, noKey, w.headCoach, true))).toMatchObject({
        code: "invalid_argument",
      });
      expect(await failure(call(open.eventId, noKey, w.headCoach, true))).not.toMatchObject({
        message: MISSING_KEY,
      });

      // A valid request from someone allowed: the missing key, then the key's shape.
      expect(await failure(call(open.eventId, noKey, w.headCoach))).toEqual({
        code: "invalid_argument",
        message: MISSING_KEY,
      });
      expect(await failure(call(open.eventId, "short", w.headCoach))).toEqual({
        code: "invalid_argument",
        message: BAD_KEY,
      });
    }

    // The session must be open before the key is looked at (save and mark).
    expect(
      await failure(
        attendance.saveAttendance(
          { idempotencyKey: noKey, eventId: later, marks: [], version: 0, submit: false },
          { authData: w.headCoach },
        ),
      ),
    ).toMatchObject({
      code: "failed_precondition",
      message: "attendance opens 30 minutes before the start",
    });

    // The send-back asks for the right before the key: an assistant coach with no key is refused.
    expect(
      await failure(
        attendance.rejectAttendance(
          { idempotencyKey: noKey, eventId: open.eventId, reason: "needs a look" },
          { authData: w.coach },
        ),
      ),
    ).toMatchObject({ code: "permission_denied" });
  });

  it("O11 the key and the write commit together: a failed write leaves no key behind", async () => {
    const s = await newSession(28);
    const key = idem();
    expect(
      await failure(
        attendance.lockAttendance(
          { idempotencyKey: key, eventId: s.eventId },
          { authData: w.headCoach },
        ),
      ),
    ).toMatchObject({ code: "failed_precondition", message: "submit the register first" });
    await assistantSubmits(s.eventId);
    const done = await attendance.lockAttendance(
      { idempotencyKey: key, eventId: s.eventId },
      { authData: w.headCoach },
    );
    expect(done.state).toBe("confirmed");
  });

  it("O12 a durable replay is not scoped to the actor, and the permission still comes first", async () => {
    const s = await newSession(29);
    await assistantSubmits(s.eventId);
    const key = idem();
    const first = await attendance.lockAttendance(
      { idempotencyKey: key, eventId: s.eventId },
      { authData: w.headCoach },
    );
    // A manager with the same key is answered the first result (their own right checked first).
    const other = await attendance.lockAttendance(
      { idempotencyKey: key, eventId: s.eventId },
      { authData: w.owner },
    );
    expect(other).toEqual(first);
    // Someone without the right is refused, never handed the stored answer.
    expect(
      await failure(
        attendance.lockAttendance(
          { idempotencyKey: key, eventId: s.eventId },
          { authData: w.coach },
        ),
      ),
    ).toMatchObject({ code: "permission_denied" });
  });
});

describe("order of the credential and gate writes", () => {
  let holder = "";

  beforeAll(async () => {
    holder = (await people.createAthlete(draft(null) as never, { authData: w.owner })).athlete.id;
  });

  const linesFor = (id: string) =>
    audits.mock.calls.map(([m]) => m).filter((m) => m.target.id === id);

  it("O7 each credential change publishes one audit line with before / after and no uid; a replay and a no-op publish nothing", async () => {
    const uid = band();
    const issueKey = idem();
    const issueReq = {
      idempotencyKey: issueKey,
      uid,
      kind: "nfc",
      holderKind: "athlete",
      holderId: holder,
    };
    const c = await attendance.issueCredential(issueReq, { authData: w.frontDesk });
    expect(linesFor(c.id)).toHaveLength(1);
    expect(linesFor(c.id)[0]).toMatchObject({
      action: "access_credential.issued",
      scopePath: w.rootPath,
      target: { type: "access_credential", id: c.id },
      changes: [{ field: "status", after: "issued", class: "public" }],
      idempotencyKey: issueKey,
    });
    expect(JSON.stringify(linesFor(c.id))).not.toContain(uid);
    await attendance.issueCredential(issueReq, { authData: w.frontDesk });
    expect(linesFor(c.id)).toHaveLength(1);

    const activateKey = idem();
    await attendance.activateCredential(
      { idempotencyKey: activateKey, id: c.id },
      { authData: w.frontDesk },
    );
    expect(linesFor(c.id).map((l) => l.action)).toEqual([
      "access_credential.issued",
      "access_credential.activated",
    ]);
    expect(linesFor(c.id)[1]!.changes).toEqual([
      { field: "status", before: "issued", after: "active", class: "public" },
    ]);
    // A replay and a repeat with a new key (already active, a no-op) publish nothing.
    await attendance.activateCredential(
      { idempotencyKey: activateKey, id: c.id },
      { authData: w.frontDesk },
    );
    await attendance.activateCredential(
      { idempotencyKey: idem(), id: c.id },
      { authData: w.frontDesk },
    );
    expect(linesFor(c.id)).toHaveLength(2);

    await attendance.reportCredentialLost(
      { idempotencyKey: idem(), id: c.id },
      { authData: w.frontDesk },
    );
    expect(linesFor(c.id)[2]).toMatchObject({
      action: "access_credential.reported_lost",
      changes: [{ field: "status", before: "active", after: "lost", class: "public" }],
    });

    // Replacing a lost band records "replaced" about the old band.
    const second = await attendance.replaceCredential(
      { idempotencyKey: idem(), id: c.id, uid: band() },
      { authData: w.frontDesk },
    );
    expect(second.status).toBe("active");
    expect(linesFor(c.id)[3]).toMatchObject({
      action: "access_credential.replaced",
      changes: [{ field: "status", before: "lost", after: "replaced", class: "public" }],
    });

    // Today's quirk: replacing a band that is still `active` records no line at all.
    const third = await attendance.replaceCredential(
      { idempotencyKey: idem(), id: second.id, uid: band() },
      { authData: w.frontDesk },
    );
    expect(third.status).toBe("active");
    expect(linesFor(second.id)).toHaveLength(0);

    await attendance.revokeCredential(
      { idempotencyKey: idem(), id: third.id },
      { authData: w.frontDesk },
    );
    expect(linesFor(third.id)).toHaveLength(1);
    expect(linesFor(third.id)[0]).toMatchObject({
      action: "access_credential.revoked",
      changes: [{ field: "status", before: "active", after: "revoked", class: "public" }],
    });
  });

  it("O7b a credential write checks the desk right before the key", async () => {
    expect(
      await failure(
        attendance.issueCredential(
          {
            idempotencyKey: noKey,
            uid: band(),
            kind: "nfc",
            holderKind: "athlete",
            holderId: holder,
          },
          { authData: w.coach },
        ),
      ),
    ).toMatchObject({ code: "permission_denied" });
    expect(
      await failure(
        attendance.issueCredential(
          {
            idempotencyKey: noKey,
            uid: band(),
            kind: "nfc",
            holderKind: "athlete",
            holderId: holder,
          },
          { authData: w.frontDesk },
        ),
      ),
    ).toEqual({ code: "invalid_argument", message: MISSING_KEY });
  });

  it("O8 createGate: the label, then the permission; one audit line only for a fresh gate", async () => {
    const gateLines = () => audits.mock.calls.filter(([m]) => m.action === "gate.created").length;
    const before = gateLines();
    // The label is checked before the permission is.
    expect(
      await failure(
        attendance.createGate(
          { idempotencyKey: idem(), scopeId: w.branch.id, label: "   " },
          { authData: w.coach },
        ),
      ),
    ).toMatchObject({ code: "invalid_argument" });
    expect(
      await failure(
        attendance.createGate(
          { idempotencyKey: idem(), scopeId: w.branch.id, label: "Side door" },
          { authData: w.coach },
        ),
      ),
    ).toMatchObject({ code: "permission_denied" });
    expect(gateLines()).toBe(before);

    const key = idem();
    const gate = await attendance.createGate(
      { idempotencyKey: key, scopeId: w.branch.id, label: "Side door" },
      { authData: w.frontDesk },
    );
    expect(linesFor(gate.id)).toHaveLength(1);
    expect(linesFor(gate.id)[0]).toMatchObject({
      action: "gate.created",
      scopePath: w.branch.path,
      target: { type: "gate", id: gate.id, label: "Side door" },
      changes: [],
      idempotencyKey: key,
    });
    await attendance.createGate(
      { idempotencyKey: key, scopeId: w.branch.id, label: "Side door" },
      { authData: w.frontDesk },
    );
    expect(gateLines()).toBe(before + 1);
  });
});
