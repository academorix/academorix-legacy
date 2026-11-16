import type {
  CallsApi,
  CallAcademy,
  CallScript,
  Complaint,
  ComplaintRow,
} from "../contracts/calls";
import { CALLER_RELATIONS, COMPLAINT_TOPICS } from "../contracts/calls";
import type { PublicRegisterEntry } from "../contracts/register";
import { ApiError, type ApiFieldError } from "../core/errors";
import { refuseAPerson } from "./academy-notes";
import { LOCAL_NOW, LOCAL_TODAY } from "./base";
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

const DESK_SECONDS_SINCE_START = 240;
const CALL_STARTED = "2026-11-14T16:36:00";
const REPLY_DAYS = 2;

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
        return {
          call: { startedAt: world.at(CALL_STARTED), elapsedSeconds: DESK_SECONDS_SINCE_START },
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
        };
        rt.state.calls = { ...rt.state.calls, complaints: [stored, ...rt.state.calls.complaints] };
        return {
          ...complaintRow(caller, stored),
          academy: { id: academy.id, name: academy.name },
          relation: stored.relation,
          callback: stored.callback ? { masked: stored.callback } : null,
          academyTold: stored.academyTold ? { by: stored.academyTold } : null,
          passedTo: { officeId: academy.officeId },
        } satisfies Complaint;
      }),

    logUnlicensedOperator: (input) =>
      rt.write("logUnlicensedOperator", input.idempotencyKey, () => {
        const { world, official } = rt.caller("calls");
        if (!official.can.logCalls)
          throw new ApiError("permission_denied", "Your role cannot log a call.");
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
        };
        rt.state.calls = { ...rt.state.calls, unlicensed: [entry, ...rt.state.calls.unlicensed] };
        return {
          id: entry.id,
          at: world.at(entry.at),
          by: world.officialRef(official.key),
          callback: entry.callback ? { masked: entry.callback } : null,
          alertRaised: true as const,
        };
      }),

    logSafetyCall: (input) =>
      rt.write("logSafetyCall", input.idempotencyKey, () => {
        const { world, official } = rt.caller("calls");
        if (!official.can.logCalls)
          throw new ApiError("permission_denied", "Your role cannot log a call.");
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
        };
        rt.state.calls = { ...rt.state.calls, safety: [entry, ...rt.state.calls.safety] };
        return {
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
