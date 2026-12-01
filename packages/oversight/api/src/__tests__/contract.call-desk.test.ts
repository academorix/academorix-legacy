import { describe, expect, it } from "vitest";

import { createFixtureOversightApi } from "../core/fixture/index";
import { isApiError, OVERSIGHT_METHOD_DOMAINS, OVERSIGHT_WRITES } from "../index";

/*
 * CALLS, the call state machine (apps/academorix/help/src/internal/specs/oversight-api.md, CALLS): the desk, answering and
 * ending a call, availability, the provider's status and logs that link to a call. The fixture's
 * telephony stand-in is a script on the clock the test moves.
 */

const AUTHORITIES = ["auth_nysa", "auth_cryso"] as const;

const key = (() => {
  let n = 0;
  return () => `call-desk-test-${(n += 1)}`;
})();

const T0 = Date.parse("2026-11-16T09:00:00Z");

function make(authorityId: string) {
  let now = T0;
  const api = createFixtureOversightApi({
    latencyMs: 0,
    authorityId,
    clock: () => now,
    idleTimeout: false,
  });
  return {
    api,
    /** Moves the fixture's clock forward. */
    tick: (seconds: number) => void (now += seconds * 1000),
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

describe.each(AUTHORITIES)("the call desk (%s)", (authorityId) => {
  it("is in the registry as reads and writes of the calls domain", () => {
    for (const m of ["answerCall", "endCall", "setAgentAvailability"] as const) {
      expect(OVERSIGHT_METHOD_DOMAINS[m]).toBe("calls");
      expect(OVERSIGHT_WRITES).toContain(m);
    }
    expect(OVERSIGHT_WRITES).not.toContain("getCallDesk");
  });

  it("starts with no call: an available agent, an empty queue, the provider up, a poll hint", async () => {
    const t = make(authorityId);
    await t.signInAs("call_centre");
    const desk = await t.api.getCallDesk();
    expect(desk.session).toBeNull();
    expect(desk.queue).toEqual([]);
    expect(desk.recent).toEqual([]);
    expect(desk.agent.availability).toBe("available");
    expect(desk.provider.status).toBe("up");
    expect(desk.retryAfterSeconds).toBeGreaterThan(0);
    // The deprecated field is no longer an always-open call.
    expect(desk.call.elapsedSeconds).toBe(0);
  });

  it("rings, is answered, is logged on, is ended and wrapped up by the clock", async () => {
    const t = make(authorityId);
    await t.signInAs("call_centre");
    await t.api.getCallDesk();
    t.tick(10);
    const ringing = await t.api.getCallDesk();
    expect(ringing.queue).toHaveLength(1);
    const call = ringing.queue[0]!;
    expect(call).toMatchObject({
      state: "ringing",
      callId: expect.stringMatching(/^CALL-2026-\d{4}$/),
    });
    expect(call.callerMasked).toContain("•••");
    expect(call.ringSecondsLeft).toBeGreaterThan(0);
    expect(JSON.stringify(call)).not.toMatch(/name/i);

    const answered = await t.api.answerCall({ callId: call.callId, idempotencyKey: key() });
    expect(answered.state).toBe("open");
    expect(answered.agent).toBeDefined();
    expect(answered.answeredAt).toBeDefined();
    // Answering again (a double press) answers the call as it is.
    expect(await t.api.answerCall({ callId: call.callId, idempotencyKey: key() })).toMatchObject({
      state: "open",
    });
    t.tick(5);
    const open = await t.api.getCallDesk();
    expect(open.session?.callId).toBe(call.callId);
    expect(open.session?.elapsedSeconds).toBeGreaterThanOrEqual(5);
    expect(open.agent.availability).toBe("busy");
    expect(open.call.elapsedSeconds).toBe(open.session!.elapsedSeconds);

    // A log made on the call is linked to it and counted on it.
    const academies = await t.api.listAcademies({ limit: 100 });
    const academy = academies.items.find((a) => a.licence.status === "paused")!;
    const complaint = await t.api.logComplaint({
      callId: call.callId,
      academyId: academy.academy.id,
      relation: "parent_or_guardian",
      topic: "communication",
      text: TEXT,
      academyMayBeTold: true,
      idempotencyKey: key(),
    });
    expect(complaint.callId).toBe(call.callId);
    const unlicensed = await t.api.logUnlicensedOperator({
      callId: call.callId,
      description: "A group trains by the harbour on weekends under the name Harbour Hawks.",
      idempotencyKey: key(),
    });
    expect(unlicensed.callId).toBe(call.callId);
    const safety = await t.api.logSafetyCall({
      callId: call.callId,
      handling: "transferred",
      idempotencyKey: key(),
    });
    expect(safety).toMatchObject({ callId: call.callId, academyTold: false });
    // A safety call is a time and a count: nothing about a child, only the agent who logged it.
    expect(Object.keys(safety).sort()).toEqual(
      ["academyTold", "alertRaised", "at", "by", "callId", "handling", "id"].sort(),
    );
    expect((await t.api.getCallDesk()).session?.logged).toEqual({
      complaints: 1,
      unlicensed: 1,
      safety: 1,
    });

    // Ending moves it to wrapping; logs still link until the wrap-up closes by itself.
    const ended = await t.api.endCall({
      callId: call.callId,
      outcome: "resolved",
      idempotencyKey: key(),
    });
    expect(ended).toMatchObject({ state: "wrapping", outcome: "resolved" });
    expect(ended.endedAt).toBeDefined();
    await t.api.logSafetyCall({ callId: call.callId, handling: "self", idempotencyKey: key() });
    t.tick(50);
    const after = await t.api.getCallDesk();
    expect(after.session).toBeNull();
    expect(after.recent[0]).toMatchObject({
      callId: call.callId,
      state: "ended",
      outcome: "resolved",
    });
    expect(after.agent.availability).toBe("available");
    const late = await failure(() =>
      t.api.logSafetyCall({ callId: call.callId, handling: "self", idempotencyKey: key() }),
    );
    expect(isApiError(late, "failed_precondition")).toBe(true);
    expect((late as { reason?: string }).reason).toBe("call_not_open");
    // Ending a call that is over answers it unchanged.
    expect(
      await t.api.endCall({ callId: call.callId, outcome: "dropped", idempotencyKey: key() }),
    ).toMatchObject({ state: "ended", outcome: "resolved" });
  });

  it("refuses to link a log to a call that is unknown, not answered or not this agent's", async () => {
    const t = make(authorityId);
    await t.signInAs("call_centre");
    await t.api.getCallDesk();
    t.tick(10);
    const [ringing] = (await t.api.getCallDesk()).queue;
    for (const callId of ["CALL-2026-9999", "nonsense"])
      expect(
        isApiError(
          await failure(() =>
            t.api.logSafetyCall({ callId, handling: "self", idempotencyKey: key() }),
          ),
          "not_found",
        ),
      ).toBe(true);
    // Ringing and never answered: not open.
    const notOpen = await failure(() =>
      t.api.logSafetyCall({ callId: ringing!.callId, handling: "self", idempotencyKey: key() }),
    );
    expect((notOpen as { reason?: string }).reason).toBe("call_not_open");
    expect(
      isApiError(
        await failure(() =>
          t.api.endCall({ callId: ringing!.callId, outcome: "resolved", idempotencyKey: key() }),
        ),
        "failed_precondition",
      ),
    ).toBe(true);
    expect(
      isApiError(
        await failure(() =>
          t.api.endCall({
            callId: ringing!.callId,
            outcome: "nope" as never,
            idempotencyKey: key(),
          }),
        ),
        "invalid_argument",
      ),
    ).toBe(true);
  });

  it("misses a call nobody answers in time and refuses to answer it later", async () => {
    const t = make(authorityId);
    await t.signInAs("call_centre");
    await t.api.getCallDesk();
    t.tick(10);
    const [call] = (await t.api.getCallDesk()).queue;
    t.tick(45);
    const desk = await t.api.getCallDesk();
    expect(desk.queue).toEqual([]);
    expect(desk.recent[0]).toMatchObject({ callId: call!.callId, state: "missed" });
    const refused = await failure(() =>
      t.api.answerCall({ callId: call!.callId, idempotencyKey: key() }),
    );
    expect((refused as { reason?: string }).reason).toBe("call_not_ringing");
    expect(
      isApiError(
        await failure(() => t.api.answerCall({ callId: "CALL-2026-9999", idempotencyKey: key() })),
        "not_found",
      ),
    ).toBe(true);
  });

  it("keeps an agent who is away or offline from answering, and one on a call from answering another", async () => {
    const t = make(authorityId);
    await t.signInAs("call_centre");
    await t.api.getCallDesk();
    t.tick(10);
    const [call] = (await t.api.getCallDesk()).queue;
    const away = await t.api.setAgentAvailability({ availability: "away", idempotencyKey: key() });
    expect(away.agent.availability).toBe("away");
    const refused = await failure(() =>
      t.api.answerCall({ callId: call!.callId, idempotencyKey: key() }),
    );
    expect((refused as { reason?: string }).reason).toBe("agent_unavailable");
    expect(
      isApiError(
        await failure(() =>
          t.api.setAgentAvailability({ availability: "busy" as never, idempotencyKey: key() }),
        ),
        "invalid_argument",
      ),
    ).toBe(true);
    await t.api.setAgentAvailability({ availability: "available", idempotencyKey: key() });
    await t.api.answerCall({ callId: call!.callId, idempotencyKey: key() });
    // The next scripted call rings while the agent is on this one: the agent is busy.
    t.tick(130);
    const desk = await t.api.getCallDesk();
    expect(desk.queue).toHaveLength(1);
    const busy = await failure(() =>
      t.api.answerCall({ callId: desk.queue[0]!.callId, idempotencyKey: key() }),
    );
    expect((busy as { reason?: string }).reason).toBe("agent_busy");
  });

  it("counts the queue behind an open call as the server does, with the wait of the oldest", async () => {
    const t = make(authorityId);
    await t.signInAs("call_centre");
    const quiet = await t.api.getCallDesk();
    expect(quiet.waiting).toEqual({ count: 0, oldestWaitSeconds: null });
    t.tick(10);
    const [call] = (await t.api.getCallDesk()).queue;
    const ringing = await t.api.getCallDesk();
    expect(ringing.waiting.count).toBe(ringing.queue.length);
    expect(ringing.waiting.oldestWaitSeconds).toBe(ringing.queue[0]!.elapsedSeconds);
    await t.api.answerCall({ callId: call!.callId, idempotencyKey: key() });
    // The next scripted call rings while the agent is on this one: it waits behind it.
    t.tick(130);
    const behind = await t.api.getCallDesk();
    expect(behind.session?.state).toBe("open");
    expect(behind.waiting.count).toBe(1);
    expect(behind.waiting.oldestWaitSeconds).toBe(behind.queue[0]!.elapsedSeconds);
    // The wait grows with the clock, and the same figure comes with a change of availability.
    t.tick(7);
    const later = await t.api.setAgentAvailability({
      availability: "offline",
      idempotencyKey: key(),
    });
    expect(later.waiting.oldestWaitSeconds).toBeGreaterThanOrEqual(
      behind.waiting.oldestWaitSeconds!,
    );
  });

  it("lets the agent go offline as well as away: offered nothing either way, back to available", async () => {
    const t = make(authorityId);
    await t.signInAs("call_centre");
    await t.api.getCallDesk();
    t.tick(10);
    const [call] = (await t.api.getCallDesk()).queue;
    const offline = await t.api.setAgentAvailability({
      availability: "offline",
      idempotencyKey: key(),
    });
    expect(offline.agent.availability).toBe("offline");
    expect(
      (
        (await failure(() =>
          t.api.answerCall({ callId: call!.callId, idempotencyKey: key() }),
        )) as { reason?: string }
      ).reason,
    ).toBe("agent_unavailable");
    expect((await t.api.getCallDesk()).agent.availability).toBe("offline");
    const back = await t.api.setAgentAvailability({
      availability: "available",
      idempotencyKey: key(),
    });
    expect(back.agent.availability).toBe("available");
  });

  it("shows the provider down: nothing new comes and a call cannot be answered", async () => {
    const t = make(authorityId);
    await t.signInAs("call_centre");
    await t.api.getCallDesk();
    t.tick(10);
    const [call] = (await t.api.getCallDesk()).queue;
    await t.api.demo!.setCallProvider({ status: "down", idempotencyKey: key() });
    const desk = await t.api.getCallDesk();
    expect(desk.provider.status).toBe("down");
    expect(desk.queue).toEqual([]);
    expect(desk.retryAfterSeconds).toBeGreaterThanOrEqual(10);
    const refused = await failure(() =>
      t.api.answerCall({ callId: call!.callId, idempotencyKey: key() }),
    );
    expect((refused as { reason?: string }).reason).toBe("provider_down");
    await t.api.demo!.setCallProvider({ status: "degraded", idempotencyKey: key() });
    expect((await t.api.getCallDesk()).provider.status).toBe("degraded");
  });

  it("is the call centre's own: another role is refused, a replay on the same key answers once", async () => {
    const t = make(authorityId);
    await t.signInAs("head_of_licensing");
    for (const run of [
      () => t.api.answerCall({ callId: "CALL-2026-0007", idempotencyKey: key() }),
      () => t.api.endCall({ callId: "CALL-2026-0007", outcome: "resolved", idempotencyKey: key() }),
      () => t.api.setAgentAvailability({ availability: "away", idempotencyKey: key() }),
    ])
      expect(isApiError(await failure(run), "permission_denied")).toBe(true);
    const c = make(authorityId);
    await c.signInAs("call_centre");
    await c.api.getCallDesk();
    c.tick(10);
    const [call] = (await c.api.getCallDesk()).queue;
    const k = key();
    const first = await c.api.answerCall({ callId: call!.callId, idempotencyKey: k });
    c.tick(3);
    expect(await c.api.answerCall({ callId: call!.callId, idempotencyKey: k })).toEqual(first);
  });
});
