import type {
  AddConnectionInput,
  ConnectionState,
  CustomConnection,
  CustomConnectionMode,
  CustomConnectionsApi,
  CustomConnectionsView,
} from "../contracts/customconnections";
import { ApiError } from "../core/errors";
import { refuseAPerson } from "./academy-notes";
import { adminOf, recordAudit, type StoredCustomConnection } from "./admin-state";
import { LOCAL_NOW, LOCAL_TODAY } from "./base";
import { opsOf, type StoredConnection } from "./ops-state";
import type { Caller, FixtureRuntime } from "./runtime";

/*
 * ADD A CONNECTION on sample data (board CcConnections): another system the authority asks to
 * connect. Adding is asking: nothing is called, the other system has not answered, and the card
 * says "Not connected" and the day it was asked. The demo keeps each one in the admin state
 * ("Reset demo data" clears them) and writes a line of the audit log.
 */

const MODES: readonly CustomConnectionMode[] = ["check", "counts", "file"];
const OPTIONS = { modes: MODES, nameMax: 60, purposeMax: 140, maxConnections: 6 } as const;

const invalid = (details: { field: string; message: string }[]) =>
  new ApiError("invalid_argument", "Some fields need another look.", details);
const refused = (message: string, reason: string) =>
  new ApiError("failed_precondition", message, [], reason);

/** How long the other system takes to answer, and how long a test takes (the fixture's clock). */
const ANSWER_MS = 20_000;
const TEST_MS = 6_000;

/**
 * What the other system will answer, from its name (the simulation's rule): a name with
 * `expired` in it answers that its agreement has expired, one with `failing` that its check
 * fails, any other connects.
 */
const answerOf = (name: string): StoredConnection["willAnswer"] | "expired" =>
  /expired/i.test(name) ? "expired" : /fail/i.test(name) ? "failing" : "connected";

/** The simulation's record of a connection, made when it is asked (or the first time it is read). */
function simOf(rt: FixtureRuntime, stored: StoredCustomConnection): StoredConnection {
  const ops = opsOf(rt);
  const known = ops.connections[stored.id];
  if (known) return known;
  const now = rt.now();
  // A connection stored before states existed was asked long ago: it has been answered.
  const made: StoredConnection = {
    id: stored.id,
    state: "asked",
    askedAt: now - 10 * ANSWER_MS,
    answerAt: now - 9 * ANSWER_MS,
    willAnswer: answerOf(stored.name) === "failing" ? "failing" : "connected",
    testStartedAt: null,
    testedAt: null,
    expiresAt: answerOf(stored.name) === "expired" ? now - 1 : null,
  };
  ops.connections[stored.id] = made;
  return made;
}

/** The state at `now`: asked until the answer, testing until the result. */
function stateOf(sim: StoredConnection, now: number): ConnectionState {
  if (sim.testStartedAt !== null && now < sim.testStartedAt + TEST_MS) return "testing";
  if (sim.answerAt !== null && now < sim.answerAt && sim.testedAt === null) return "asked";
  return sim.expiresAt !== null && sim.expiresAt <= now ? "expired" : sim.willAnswer;
}

const iso = (ms: number) => new Date(ms).toISOString();

const view = (
  rt: FixtureRuntime,
  { world }: Caller,
  stored: StoredCustomConnection,
): CustomConnection => {
  const sim = simOf(rt, stored);
  const now = rt.now();
  const status = stateOf(sim, now);
  return {
    id: stored.id,
    name: stored.name,
    purpose: stored.purpose,
    mode: stored.mode,
    status,
    askedOn: stored.at.slice(0, 10) || LOCAL_TODAY,
    ...(status === "asked" && sim.answerAt !== null ? { answerDue: iso(sim.answerAt) } : {}),
    ...(sim.testedAt !== null && now >= sim.testedAt
      ? { lastTest: { at: iso(sim.testedAt), passed: status === "connected" } }
      : {}),
    addedBy: world.officialRef(stored.by),
    addedAt: world.at(stored.at),
  };
};

export function customConnectionsFixture(rt: FixtureRuntime): CustomConnectionsApi {
  const reader = (): Caller => {
    const caller = rt.caller("settings");
    if (!caller.official.can.manageSettings)
      throw new ApiError("permission_denied", "Your role cannot open connections.");
    return caller;
  };
  return {
    listCustomConnections: () =>
      rt.read("listCustomConnections", (): CustomConnectionsView => {
        const caller = reader();
        const connections = [...adminOf(rt).customConnections]
          .reverse()
          .map((c) => view(rt, caller, c));
        const waiting = connections.some((c) => c.status === "asked" || c.status === "testing");
        return {
          connections,
          options: OPTIONS,
          can: {
            add: caller.official.can.manageSettings,
            test: caller.official.can.manageSettings,
          },
          ...(waiting ? { retryAfterSeconds: 3 } : {}),
        };
      }),

    addConnection: ({ idempotencyKey, ...input }: AddConnectionInput) =>
      rt.write("addConnection", idempotencyKey, () => {
        const caller = reader();
        const admin = adminOf(rt);
        const name = String(input.name ?? "")
          .trim()
          .replace(/\s+/g, " ");
        const purpose = String(input.purpose ?? "")
          .trim()
          .replace(/\s+/g, " ");
        const details: { field: string; message: string }[] = [];
        refuseAPerson("name", name);
        refuseAPerson("purpose", purpose);
        if (name.length < 3) details.push({ field: "name", message: "Name the other system." });
        if (name.length > OPTIONS.nameMax)
          details.push({ field: "name", message: "Use 60 characters at most." });
        if (purpose.length < 3)
          details.push({ field: "purpose", message: "Say what it checks or what is sent." });
        if (purpose.length > OPTIONS.purposeMax)
          details.push({ field: "purpose", message: "Use 140 characters at most." });
        if (!MODES.includes(input.mode))
          details.push({ field: "mode", message: "Choose how the system takes part." });
        if (details.length) throw invalid(details);
        if (admin.customConnections.length >= OPTIONS.maxConnections)
          throw refused("The authority cannot add more connections.", "too_many");
        if (admin.customConnections.some((c) => c.name.toLowerCase() === name.toLowerCase()))
          throw refused("A connection with this name already exists.", "already_added");
        const stored: StoredCustomConnection = {
          // After a disconnect the count is no longer a free number: the next one is above every id in use.
          id: `con_demo_${admin.customConnections.reduce((m, c) => Math.max(m, Number(c.id.replace(/\D/g, "")) || 0), 0) + 1}`,
          name,
          purpose,
          mode: input.mode,
          by: caller.official.key,
          at: LOCAL_NOW,
        };
        admin.customConnections.push(stored);
        // Asking starts the other system's clock: it answers a little later.
        const now = rt.now();
        const answer = answerOf(name);
        opsOf(rt).connections[stored.id] = {
          id: stored.id,
          state: "asked",
          askedAt: now,
          answerAt: now + ANSWER_MS,
          willAnswer: answer === "failing" ? "failing" : "connected",
          testStartedAt: null,
          testedAt: null,
          expiresAt: answer === "expired" ? now + ANSWER_MS : null,
        };
        recordAudit(rt, caller, LOCAL_NOW, {
          kind: "settings",
          what: { key: "added_connection", params: { name } },
          academy: "all",
        });
        return view(rt, caller, stored);
      }),

    testConnection: ({ id, idempotencyKey }) =>
      rt.write("testConnection", idempotencyKey, () => {
        const caller = reader();
        const stored = adminOf(rt).customConnections.find((c) => c.id === id);
        if (!stored) throw new ApiError("not_found", "Not found.");
        const sim = simOf(rt, stored);
        const now = rt.now();
        const state = stateOf(sim, now);
        if (state === "asked")
          throw refused("The other system has not answered yet.", "not_answered");
        if (state === "testing") throw refused("A test is already running.", "already_testing");
        if (state === "not_connected")
          throw refused("This connection does not exist yet.", "not_connected");
        sim.testStartedAt = now;
        sim.testedAt = now + TEST_MS;
        recordAudit(rt, caller, LOCAL_NOW, {
          kind: "settings",
          what: { key: "tested_connection", params: { name: stored.name } },
          academy: "all",
        });
        return view(rt, caller, stored);
      }),

    disconnectConnection: ({ id, idempotencyKey }) =>
      rt.write("disconnectConnection", idempotencyKey, () => {
        const caller = reader();
        const admin = adminOf(rt);
        const stored = admin.customConnections.find((c) => c.id === id);
        if (!stored) throw new ApiError("not_found", "Not found.");
        admin.customConnections = admin.customConnections.filter((c) => c.id !== id);
        delete opsOf(rt).connections[id];
        recordAudit(rt, caller, LOCAL_NOW, {
          kind: "settings",
          what: { key: "disconnected_connection", params: { name: stored.name } },
          academy: "all",
        });
        return { id };
      }),

    reconnectConnection: ({ id, idempotencyKey }) =>
      rt.write("reconnectConnection", idempotencyKey, () => {
        const caller = reader();
        const stored = adminOf(rt).customConnections.find((c) => c.id === id);
        if (!stored) throw new ApiError("not_found", "Not found.");
        const sim = simOf(rt, stored);
        const now = rt.now();
        if (stateOf(sim, now) !== "expired")
          throw refused("Only an expired connection is renewed.", "not_expired");
        // Renewing asks again: the other system answers on its clock and the agreement is new.
        sim.state = "asked";
        sim.askedAt = now;
        sim.answerAt = now + ANSWER_MS;
        sim.willAnswer = "connected";
        sim.testStartedAt = null;
        sim.testedAt = null;
        sim.expiresAt = null;
        recordAudit(rt, caller, LOCAL_NOW, {
          kind: "settings",
          what: { key: "reconnected_connection", params: { name: stored.name } },
          academy: "all",
        });
        return view(rt, caller, stored);
      }),
  };
}
