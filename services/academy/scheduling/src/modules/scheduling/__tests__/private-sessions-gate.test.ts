import { randomUUID } from "node:crypto";
import { join } from "node:path";

import { newPublicId } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { config, scheduling } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import {
  endpointsGatedAs,
  exposedEndpoints,
  gateTestOperator,
  idem,
  moduleEndpoints,
  moduleFiles,
  moduleOverride,
  outcomeOf,
} from "../../../../../../lib/testing";
import { gate } from "../functions/gate";
import { at, opsWorld, type OpsWorld } from "../../../__tests__/test-world";

/*
 * The private sessions module gate (ACA-2583): with `privateSessions` off for an academy, every
 * exposed private-sessions endpoint (the board, bookings, requests, coach profiles, availability
 * and its exceptions) refuses with `module_off` before it reads or writes anything, for every
 * role. The rest of scheduling keeps answering. With the module on, nothing is refused by the gate.
 */

const OFF = "module_off";
const FILES = [join(__dirname, "../actions/private-sessions.ts")];
const as = (authData: AuthData) => ({ authData });
/** An academy-local day and time, as the wire's ISO instant. */
const iso = (days: number, hhmm: string) => at(days, hhmm).toISOString();

/** Switches `privateSessions` for one academy as an operator would, then drops the gate's cached answers. */
async function setModule(tenantId: string, value: boolean | null) {
  await config.setFlagOverride(moduleOverride(tenantId, "privateSessions", value), {
    authData: gateTestOperator,
  });
  gate.reset();
}

/** Every private-sessions endpoint, with a well-typed request (the gate answers first). */
function calls(w: OpsWorld): Record<string, (a: AuthData) => Promise<unknown>> {
  const k = () => idem();
  const booking = newPublicId("privateBooking");
  const staffId = w.staff.head;
  const athleteIds = w.u10.athletes.slice(0, 1);
  const windows = [{ weekday: 2, from: "16:00", to: "18:00" }];
  return {
    privateSessions: (a) => scheduling.privateSessions(as(a)),
    createPrivateBooking: (a) =>
      scheduling.createPrivateBooking(
        {
          idempotencyKey: k(),
          staffId,
          athleteIds,
          startsAt: iso(6, "17:00"),
          durationMinutes: 60,
        },
        as(a),
      ),
    cancelPrivateBooking: (a) =>
      scheduling.cancelPrivateBooking({ idempotencyKey: k(), id: booking, reason: "Gate" }, as(a)),
    requestPrivateSession: (a) =>
      scheduling.requestPrivateSession(
        {
          idempotencyKey: k(),
          staffId,
          athleteIds,
          preferredSlots: [iso(7, "17:00")],
          durationMinutes: 60,
        },
        as(a),
      ),
    proposePrivateSession: (a) =>
      scheduling.proposePrivateSession(
        { idempotencyKey: k(), id: booking, startsAt: iso(8, "17:00") },
        as(a),
      ),
    acceptPrivateSession: (a) =>
      scheduling.acceptPrivateSession({ idempotencyKey: k(), id: booking }, as(a)),
    markPrivateNoShow: (a) =>
      scheduling.markPrivateNoShow({ idempotencyKey: k(), id: booking }, as(a)),
    savePrivateCoach: (a) =>
      scheduling.savePrivateCoach(
        {
          idempotencyKey: k(),
          staffId,
          availability: windows,
          hourlyRate: { amountMinor: 20_000, currency: "AED" },
        },
        as(a),
      ),
    savePrivateAvailability: (a) =>
      scheduling.savePrivateAvailability(
        { idempotencyKey: k(), staffId, availability: windows },
        as(a),
      ),
    availabilityExceptions: (a) => scheduling.availabilityExceptions({ staffId }, as(a)),
    addAvailabilityException: (a) =>
      scheduling.addAvailabilityException(
        {
          idempotencyKey: k(),
          staffId,
          from: iso(9, "00:00"),
          until: iso(10, "00:00"),
          reason: "Gate",
        },
        as(a),
      ),
    removeAvailabilityException: (a) =>
      scheduling.removeAvailabilityException(
        { idempotencyKey: k(), staffId, id: randomUUID() },
        as(a),
      ),
  };
}

describe("private sessions gate: the module is off", () => {
  let w: OpsWorld;

  beforeAll(async () => {
    w = await opsWorld("psgate");
    await setModule(w.tenantId, false);
  });

  afterAll(async () => {
    await setModule(w.tenantId, null);
  });

  it("every exposed private-sessions endpoint is in this test (a new one must be added)", () => {
    expect(exposedEndpoints(FILES)).toEqual(Object.keys(calls(w)).sort());
    // every exposed endpoint of the module's paths, minus the map's open-on-purpose list
    expect(endpointsGatedAs(moduleFiles("privateSessions"), "privateSessions")).toEqual(
      moduleEndpoints("privateSessions"),
    );
    expect(moduleEndpoints("privateSessions")).toEqual(Object.keys(calls(w)).sort());
  });

  it("refuses every one with module_off, for every role", async () => {
    for (const who of [w.owner, w.headCoach, w.frontDesk, w.guardian]) {
      for (const [name, call] of Object.entries(calls(w))) {
        expect({ name, c: await outcomeOf(call(who)) }).toEqual({ name, c: OFF });
      }
    }
  });

  it("names the reason", async () => {
    await expect(scheduling.privateSessions(as(w.owner))).rejects.toMatchObject({
      code: "failed_precondition",
      message: expect.stringMatching(/privateSessions module isn't switched on/),
    });
  });

  it("the rest of scheduling still answers", async () => {
    expect(
      await outcomeOf(
        scheduling.events({ from: iso(0, "00:00"), to: iso(7, "00:00") }, as(w.owner)),
      ),
    ).toBe("ok");
  });
});

describe("private sessions gate: the module is on", () => {
  let w: OpsWorld;

  beforeAll(async () => {
    w = await opsWorld("pson");
    await setModule(w.tenantId, true);
  });

  afterAll(async () => {
    await setModule(w.tenantId, null);
  });

  it("no private-sessions endpoint is refused by the gate", async () => {
    for (const who of [w.owner, w.guardian]) {
      for (const [name, call] of Object.entries(calls(w))) {
        expect({ name, c: await outcomeOf(call(who)) }).not.toEqual({ name, c: OFF });
      }
    }
  });

  it("the board answers", async () => {
    expect(await outcomeOf(scheduling.privateSessions(as(w.owner)))).toBe("ok");
    expect(await outcomeOf(scheduling.privateSessions(as(w.guardian)))).toBe("ok");
  });
});
