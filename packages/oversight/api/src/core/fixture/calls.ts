import type {
  AgentAvailability,
  CallsApi,
  CallAcademy,
  CallDeskState,
  CallScript,
  CallSession,
  Complaint,
  ComplaintRow,
} from "../../contracts/calls";
import { CALL_OUTCOMES, CALLER_RELATIONS, COMPLAINT_TOPICS } from "../../contracts/calls";
import type { PublicRegisterEntry } from "../../contracts/register";
import { ApiError, type ApiFieldError } from "../errors";
import { refuseAPerson } from "./academy-notes";
import { LOCAL_NOW, LOCAL_TODAY, OFFICES } from "./base";
import { opsOf, type OpsState, type StoredCallSession } from "./ops-state";
import {
  holdsContact,
  isPhone,
  maskPhone,
  nextComplaintSerial,
  SEED_COMPLAINTS,
  type StoredComplaint,
} from "./calls-data";
import { addDays, notFound } from "./reach";
import { registerCard, registerEntry, registeredAcademies } from "./register";
import type { Caller, FixtureRuntime } from "./runtime";

/*
 * CALLS on sample data (board CcCallCentre): the public register's facts, what to say, and the
 * complaints already logged. A write keeps metadata only: never a text, a name, or a number as
 * typed. A safety call and an unlicensed operator each raise one serious alert.
 */

const REPLY_DAYS = 2;

/*
 * The call script (the fixture's stand-in for the telephony provider). From the moment the desk is
 * first read, three inbound calls arrive in every cycle of six minutes, at fixed offsets, each
 * ringing for forty seconds (then missed unless answered). Everything is worked out from the clock
 * (`rt.now()`), so a test moves it and a screen polling `getCallDesk` sees the same thing a real
 * provider's events would produce.
 */
const CYCLE_S = 360;
const OFFSETS_S = [8, 140, 260] as const;
const RING_S = 40;
const WRAP_S = 45;
const FIRST_SERIAL = 7;
const SERIAL_AT = /^CALL-2026-(\d{4})$/;

const iso = (ms: number) => new Date(ms).toISOString();

/** When the nth scripted call starts (clock ms). */
const startOf = (epoch: number, n: number) =>
  epoch + (Math.floor(n / OFFSETS_S.length) * CYCLE_S + OFFSETS_S[n % OFFSETS_S.length]!) * 1000;

const callIdOf = (n: number) => `CALL-2026-${String(FIRST_SERIAL + n).padStart(4, "0")}`;

/** How many scripted calls have started by `now`. */
function startedBy(epoch: number, now: number): number {
  const cycles = Math.floor((now - epoch) / (CYCLE_S * 1000));
  let n = Math.max(0, cycles) * OFFSETS_S.length;
  while (startOf(epoch, n) <= now) n += 1;
  return n;
}

/** The call script's clock: started when the desk is first read, kept with the demo. */
const epochOf = (rt: FixtureRuntime): number => {
  const ops = opsOf(rt);
  ops.callClockStart ??= rt.now();
  return ops.callClockStart;
};

/** One scripted call as the desk shows it at `now`. */
function sessionAt(
  rt: FixtureRuntime,
  caller: Caller,
  epoch: number,
  n: number,
  now: number,
): CallSession {
  const { world } = caller;
  const ops: OpsState = opsOf(rt);
  const callId = callIdOf(n);
  const started = startOf(epoch, n);
  const stored: StoredCallSession | undefined = ops.callSessions[callId];
  const base = {
    callId,
    startedAt: iso(started),
    callerMasked: maskPhone(`${world.def.ownerPhonePrefix}${String(10 + ((n * 37) % 90))}`),
    queue: { officeId: world.officeOf[OFFICES[n % OFFICES.length]!].id },
    elapsedSeconds: Math.max(0, Math.floor((now - started) / 1000)),
    logged: {
      complaints: stored?.complaints.length ?? 0,
      unlicensed: stored?.unlicensed ?? 0,
      safety: stored?.safety ?? 0,
    },
  };
  if (!stored || stored.answeredAt === null) {
    const left = Math.ceil((started + RING_S * 1000 - now) / 1000);
    return left > 0
      ? { ...base, state: "ringing", ringSecondsLeft: left }
      : { ...base, state: "missed", elapsedSeconds: RING_S };
  }
  const agent = stored.answeredBy ? world.officialRef(stored.answeredBy) : undefined;
  const answered = { ...base, answeredAt: iso(stored.answeredAt), ...(agent ? { agent } : {}) };
  if (stored.endedAt === null) return { ...answered, state: "open" };
  const wrapLeft = Math.ceil((stored.endedAt + WRAP_S * 1000 - now) / 1000);
  const ended = {
    ...answered,
    endedAt: iso(stored.endedAt),
    elapsedSeconds: Math.floor((stored.endedAt - started) / 1000),
    ...(stored.outcome ? { outcome: stored.outcome } : {}),
  };
  return wrapLeft > 0
    ? { ...ended, state: "wrapping", wrapSecondsLeft: wrapLeft }
    : { ...ended, state: "ended" };
}

/** The desk at `now`: the queue, the agent's own call, the recent ones and the provider. */
function deskOf(rt: FixtureRuntime, caller: Caller): CallDeskState {
  const { world, official } = caller;
  const ops = opsOf(rt);
  const now = rt.now();
  const epoch = epochOf(rt);
  const total = startedBy(epoch, now);
  const provider = ops.callProvider;
  const all: CallSession[] = [];
  for (let n = Math.max(0, total - 12); n < total; n += 1)
    all.push(sessionAt(rt, caller, epoch, n, now));
  const mine = all.find(
    (c) =>
      (c.state === "open" || c.state === "wrapping") &&
      c.agent?.id === world.officialRef(official.key).id,
  );
  const availability: AgentAvailability = mine
    ? "busy"
    : (ops.agentAvailability[official.id] ?? "available");
  // A provider that is down delivers nothing new: the queue is empty until it is back.
  const queue = provider === "down" ? [] : all.filter((c) => c.state === "ringing");
  const recent = all
    .filter((c) => c.state === "ended" || c.state === "missed")
    .reverse()
    .slice(0, 5);
  return {
    provider: { status: provider, checkedAt: iso(now) },
    agent: { official: world.officialRef(official.key), availability },
    queue,
    waiting: {
      count: queue.length,
      oldestWaitSeconds: queue.length ? Math.max(...queue.map((c) => c.elapsedSeconds)) : null,
    },
    session: mine ?? null,
    recent,
    retryAfterSeconds: provider === "down" ? 15 : queue.length || mine ? 2 : 5,
  };
}

/** The agent's own call that a log may link to: open or wrapping, theirs, else the right refusal. */
function linkedCall(rt: FixtureRuntime, caller: Caller, callId: string): StoredCallSession {
  const known = SERIAL_AT.exec(String(callId ?? ""));
  const n = known ? Number(known[1]) - FIRST_SERIAL : -1;
  const epoch = epochOf(rt);
  if (n < 0 || n >= startedBy(epoch, rt.now())) throw notFound();
  const stored = opsOf(rt).callSessions[callId];
  // Another agent's call is the same answer as one that does not exist.
  if (stored && stored.answeredBy !== caller.official.key) throw notFound();
  const state = sessionAt(rt, caller, epoch, n, rt.now()).state;
  if (!stored || (state !== "open" && state !== "wrapping"))
    throw new ApiError("failed_precondition", "This call is not open.", [], "call_not_open");
  return stored;
}

const fail = (field: string, message: string): ApiError =>
  new ApiError("invalid_argument", "Some fields need another look.", [{ field, message }]);

function complaintRow(caller: Caller, c: StoredComplaint & { id: string }): ComplaintRow {
  return {
    id: c.id,
    topic: c.topic,
    on: c.on,
    by: caller.world.officialRef(c.by),
    status: c.status,
    closed: c.closed,
  };
}

/** Every complaint about an academy: the sample world's, then those logged in the demo. */
function complaintsOf(caller: Caller, rt: FixtureRuntime, key: string) {
  const prefix = caller.world.def.refs.complaint;
  const seeded = SEED_COMPLAINTS.filter((c) => c.academy === key).map((c) => ({
    ...c,
    id: `${prefix}-${c.serial}`,
    callback: null,
    academyTold: null,
  }));
  const logged = rt.state.calls.complaints.filter((c) => c.academy === key);
  return [...logged, ...seeded].sort((a, b) => b.on.localeCompare(a.on));
}

/** What to say, from the register's own facts: never more than a family could read there. */
function scriptOf(entry: PublicRegisterEntry): CallScript {
  const status = entry.licence.status;
  const until = entry.licence.pausedUntil ?? entry.measure?.until;
  if (status === "paused" && until) {
    const appeal = entry.measure?.appeal.inProgress === true;
    return {
      say: { key: appeal ? "paused_appeal" : "paused", params: { until } },
      ifAsked: {
        key: appeal ? "paused_appeal" : "paused",
        params: entry.measure?.appeal.decisionBy ? { by: entry.measure.appeal.decisionBy } : {},
      },
      existingMembers: { key: "paused" },
    };
  }
  if (status === "suspended")
    return {
      say: { key: "suspended" },
      ifAsked: { key: "suspended" },
      existingMembers: { key: "suspended" },
    };
  const known = ["licensed", "conditions", "expiring", "lapsed", "revoked", "applicant"] as const;
  return { say: { key: known.find((k) => k === status) ?? "licensed" } };
}

export function callsFixture(rt: FixtureRuntime): CallsApi {
  return {
    getCallDesk: () =>
      rt.read("getCallDesk", () => {
        const caller = rt.caller("calls");
        const { world, official } = caller;
        const mine = (list: readonly { by: string }[]) =>
          list.filter((x) => x.by === official.key).length;
        const desk = deskOf(rt, caller);
        return {
          ...desk,
          // Deprecated: the old always-open call, now the answered call or "none" (0 elapsed).
          call: desk.session
            ? { startedAt: desk.session.startedAt, elapsedSeconds: desk.session.elapsedSeconds }
            : { startedAt: iso(rt.now()), elapsedSeconds: 0 },
          operator: world.officialRef(official.key),
          relations: CALLER_RELATIONS,
          topics: COMPLAINT_TOPICS,
          emergencyNumbers: world.profile.emergencyNumbers,
          childProtectionLine: world.def.referral.body,
          logged: {
            complaints: mine(rt.state.calls.complaints),
            unlicensed: mine(rt.state.calls.unlicensed),
            safety: mine(rt.state.calls.safety),
          },
          can: { log: official.can.logCalls },
        };
      }),

    answerCall: ({ callId, idempotencyKey }) =>
      rt.write("answerCall", idempotencyKey, () => {
        const caller = rt.caller("calls");
        const { official } = caller;
        if (!official.can.logCalls)
          throw new ApiError("permission_denied", "Your role cannot take a call.");
        const ops = opsOf(rt);
        const known = SERIAL_AT.exec(String(callId ?? ""));
        const n = known ? Number(known[1]) - FIRST_SERIAL : -1;
        const epoch = epochOf(rt);
        const now = rt.now();
        if (n < 0 || n >= startedBy(epoch, now)) throw notFound();
        const before = sessionAt(rt, caller, epoch, n, now);
        // The same agent answering again answers the call as it is (a double press).
        if (ops.callSessions[callId]?.answeredBy === official.key) return before;
        if (before.state !== "ringing")
          throw new ApiError(
            "failed_precondition",
            "This call is no longer ringing.",
            [],
            "call_not_ringing",
          );
        if (ops.callProvider === "down")
          throw new ApiError(
            "failed_precondition",
            "The phone system is down.",
            [],
            "provider_down",
          );
        const desk = deskOf(rt, caller);
        if (desk.session)
          throw new ApiError("failed_precondition", "You are already on a call.", [], "agent_busy");
        if (desk.agent.availability !== "available")
          throw new ApiError(
            "failed_precondition",
            "You are not taking calls.",
            [],
            "agent_unavailable",
          );
        ops.callSessions[callId] = {
          callId,
          index: n,
          answeredAt: now,
          answeredBy: official.key,
          endedAt: null,
          outcome: null,
          complaints: [],
          unlicensed: 0,
          safety: 0,
        };
        return sessionAt(rt, caller, epoch, n, now);
      }),

    endCall: ({ callId, outcome, idempotencyKey }) =>
      rt.write("endCall", idempotencyKey, () => {
        const caller = rt.caller("calls");
        if (!caller.official.can.logCalls)
          throw new ApiError("permission_denied", "Your role cannot take a call.");
        if (!CALL_OUTCOMES.includes(outcome))
          throw fail("outcome", "Choose what became of the call.");
        const known = SERIAL_AT.exec(String(callId ?? ""));
        const n = known ? Number(known[1]) - FIRST_SERIAL : -1;
        const epoch = epochOf(rt);
        const now = rt.now();
        if (n < 0 || n >= startedBy(epoch, now)) throw notFound();
        const stored = opsOf(rt).callSessions[callId];
        if (stored && stored.answeredBy !== caller.official.key) throw notFound();
        if (!stored)
          throw new ApiError("failed_precondition", "This call is not open.", [], "call_not_open");
        // Ending a call that is over answers it unchanged.
        if (stored.endedAt === null) {
          stored.endedAt = now;
          stored.outcome = outcome;
        }
        return sessionAt(rt, caller, epoch, n, now);
      }),

    setAgentAvailability: ({ availability, idempotencyKey }) =>
      rt.write("setAgentAvailability", idempotencyKey, () => {
        const caller = rt.caller("calls");
        if (!caller.official.can.logCalls)
          throw new ApiError("permission_denied", "Your role cannot take a call.");
        if (!["available", "away", "offline"].includes(availability))
          throw fail("availability", "Available, away or offline.");
        opsOf(rt).agentAvailability[caller.official.id] = availability;
        return deskOf(rt, caller);
      }),

    lookupCallAcademy: ({ query }) =>
      rt.read("lookupCallAcademy", () => {
        const caller = rt.caller("calls");
        const { world } = caller;
        const q = (query ?? "").trim();
        if (q.length < 2) throw fail("query", "Write at least 2 characters.");
        const needle = q.toLowerCase();
        // The register's own search: a name in any language, or a licence number.
        const found = registeredAcademies(world)
          .filter(
            (a) =>
              a.licence.number.toLowerCase().includes(needle) ||
              Object.values(a.name).some((n) => n.toLowerCase().includes(needle)),
          )
          .sort((x, y) => x.name.en.localeCompare(y.name.en))
          .slice(0, 5);
        return {
          query: q,
          outcome: found.length ? ("found" as const) : ("none" as const),
          matches: found.map((a) => {
            const c = registerCard(world, a, rt.state);
            return {
              academy: { id: a.id, name: a.name },
              slug: c.slug,
              licenceNumber: c.licence.number,
              areaId: c.areaId,
              place: c.place,
              licenceStatus: c.licence.status,
              sports: c.sports,
            };
          }),
          readAt: world.at(LOCAL_NOW),
        };
      }),

    getCallAcademy: ({ academyId }) =>
      rt.read("getCallAcademy", () => {
        const caller = rt.caller("calls");
        const academy = registeredAcademies(caller.world).find((a) => a.id === academyId);
        if (!academy) throw notFound();
        const facts = registerEntry(caller.world, academy, rt.state);
        const since = new Date(`${LOCAL_TODAY}T00:00:00Z`);
        since.setUTCFullYear(since.getUTCFullYear() - 1);
        const items = complaintsOf(caller, rt, academy.key).map((c) => complaintRow(caller, c));
        return {
          academy: { id: academy.id, name: academy.name },
          facts,
          script: scriptOf(facts),
          complaints: {
            last12Months: items.filter((c) => c.on > since.toISOString().slice(0, 10)).length,
            items,
          },
          passTo: { officeId: academy.officeId, academyToldWithinWorkingDays: REPLY_DAYS },
          readAt: caller.world.at(LOCAL_NOW),
        } satisfies CallAcademy;
      }),

    logComplaint: (input) =>
      rt.write("logComplaint", input.idempotencyKey, () => {
        const caller = rt.caller("calls");
        const { world, official } = caller;
        if (!official.can.logCalls)
          throw new ApiError("permission_denied", "Your role cannot log a call.");
        const academy = world.academies.find((a) => a.id === input.academyId);
        if (!academy || academy.licence.status === "applicant") throw notFound();
        // The call it is logged on: checked before anything is kept.
        const call = input.callId !== undefined ? linkedCall(rt, caller, input.callId) : null;
        const problems: ApiFieldError[] = [];
        const text = (input.text ?? "").trim();
        refuseAPerson("text", text);
        if (text.length < 20 || text.length > 1000)
          problems.push({ field: "text", message: "Write 20 to 1000 characters." });
        else if (holdsContact(text))
          problems.push({ field: "text", message: "Leave addresses and numbers out of the text." });
        if (!CALLER_RELATIONS.includes(input.relation))
          problems.push({ field: "relation", message: "Choose the caller's relation." });
        if (!COMPLAINT_TOPICS.includes(input.topic))
          problems.push({ field: "topic", message: "Choose a topic." });
        if (input.callbackNumber && !isPhone(input.callbackNumber))
          problems.push({ field: "callbackNumber", message: "A phone number." });
        if (problems.length)
          throw new ApiError("invalid_argument", "Some fields need another look.", problems);
        const stored: StoredComplaint = {
          id: `${world.def.refs.complaint}-${nextComplaintSerial(rt.state.calls)}`,
          academy: academy.key,
          relation: input.relation,
          topic: input.topic,
          on: LOCAL_TODAY,
          by: official.key,
          status: input.academyMayBeTold ? "passed_to_licensing" : "logged",
          closed: false,
          callback: input.callbackNumber ? maskPhone(input.callbackNumber) : null,
          academyTold: input.academyMayBeTold ? addDays(LOCAL_TODAY, REPLY_DAYS) : null,
          ...(call ? { callId: call.callId } : {}),
        };
        rt.state.calls = { ...rt.state.calls, complaints: [stored, ...rt.state.calls.complaints] };
        call?.complaints.push(stored.id);
        return {
          ...complaintRow(caller, stored),
          ...(call ? { callId: call.callId } : {}),
          academy: { id: academy.id, name: academy.name },
          relation: stored.relation,
          callback: stored.callback ? { masked: stored.callback } : null,
          academyTold: stored.academyTold ? { by: stored.academyTold } : null,
          passedTo: { officeId: academy.officeId },
        } satisfies Complaint;
      }),

    logUnlicensedOperator: (input) =>
      rt.write("logUnlicensedOperator", input.idempotencyKey, () => {
        const caller = rt.caller("calls");
        const { world, official } = caller;
        if (!official.can.logCalls)
          throw new ApiError("permission_denied", "Your role cannot log a call.");
        const call = input.callId !== undefined ? linkedCall(rt, caller, input.callId) : null;
        const text = (input.description ?? "").trim();
        refuseAPerson("description", text);
        if (text.length < 20 || text.length > 500)
          throw fail("description", "Write 20 to 500 characters.");
        if (holdsContact(text))
          throw fail("description", "Leave addresses and numbers out of the text.");
        if (input.callbackNumber && !isPhone(input.callbackNumber))
          throw fail("callbackNumber", "A phone number.");
        const entry = {
          id: `${world.def.refs.alert}-U${String(rt.state.calls.unlicensed.length + 1).padStart(3, "0")}`,
          at: LOCAL_NOW,
          by: official.key,
          callback: input.callbackNumber ? maskPhone(input.callbackNumber) : null,
          ...(call ? { callId: call.callId } : {}),
        };
        rt.state.calls = { ...rt.state.calls, unlicensed: [entry, ...rt.state.calls.unlicensed] };
        if (call) call.unlicensed += 1;
        return {
          ...(call ? { callId: call.callId } : {}),
          id: entry.id,
          at: world.at(entry.at),
          by: world.officialRef(official.key),
          callback: entry.callback ? { masked: entry.callback } : null,
          alertRaised: true as const,
        };
      }),

    logSafetyCall: (input) =>
      rt.write("logSafetyCall", input.idempotencyKey, () => {
        const caller = rt.caller("calls");
        const { world, official } = caller;
        if (!official.can.logCalls)
          throw new ApiError("permission_denied", "Your role cannot log a call.");
        const call = input.callId !== undefined ? linkedCall(rt, caller, input.callId) : null;
        if (input.handling !== "transferred" && input.handling !== "self")
          throw fail("handling", "Transferred, or called by yourself.");
        const academy = input.academyId
          ? world.academies.find((a) => a.id === input.academyId)
          : undefined;
        if (input.academyId && !academy) throw notFound();
        const entry = {
          id: `${world.def.refs.alert}-S${String(rt.state.calls.safety.length + 1).padStart(3, "0")}`,
          at: LOCAL_NOW,
          by: official.key,
          academy: academy?.key ?? null,
          handling: input.handling,
          ...(call ? { callId: call.callId } : {}),
        };
        rt.state.calls = { ...rt.state.calls, safety: [entry, ...rt.state.calls.safety] };
        if (call) call.safety += 1;
        return {
          ...(call ? { callId: call.callId } : {}),
          id: entry.id,
          at: world.at(entry.at),
          handling: entry.handling,
          by: world.officialRef(official.key),
          alertRaised: true as const,
          academyTold: false as const,
        };
      }),
  };
}
