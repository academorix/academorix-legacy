import { join } from "node:path";

import { newPublicId } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { config, people } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import {
  endpointsGatedAs,
  exposedEndpoints,
  gateTestOperator,
  moduleEndpoints,
  moduleFiles,
  moduleOverride,
  outcomeOf,
} from "#lib/testing";
import { gate } from "../../people/functions/gate.function";
import { buildTestWorld, idem, type TestWorld } from "../../../__tests__/testing";

/*
 * The enrolment module gate (ACA-2583): with `enrollment` off for an academy, every exposed CRM
 * endpoint (leads and their trial bookings, registrations and the kit handed out with them, the
 * leads search, waitlists, offers and the family's places view) refuses with `module_off` before it reads or writes anything, for every
 * role, and the academy's public registration form refuses too (the academy's own answer: nobody
 * is signed in). The lead unsubscribe link is a privacy right and keeps working. With the module
 * on, nothing is refused by the gate.
 */

const OFF = "module_off";
const FILES = [
  "../actions/leads.action.ts",
  "../actions/registration-kit.ts",
  "../actions/registrations.action.ts",
  "../actions/search.action.ts",
  "../actions/waitlist.action.ts",
].map((f) => join(__dirname, f));
const as = (authData: AuthData) => ({ authData });

/** Switches `enrollment` for one academy as an operator would, then drops the gate's cached answers. */
async function setModule(tenantId: string, value: boolean | null) {
  await config.setFlagOverride(moduleOverride(tenantId, "enrollment", value), {
    authData: gateTestOperator,
  });
  gate.reset();
}

const child = { firstName: "Gate", lastName: "Child", dateOfBirth: "2016-04-01", gender: "m" };
const guardian = {
  firstName: "Gate",
  lastName: "Parent",
  email: "gate.parent@example.com",
  phone: null,
};

/** Every enrolment endpoint, with a well-typed request (the gate answers first). */
function calls(w: TestWorld): Record<string, (a: AuthData) => Promise<unknown>> {
  const k = () => idem();
  const lead = newPublicId("lead");
  const registration = newPublicId("registration");
  const entryId = newPublicId("waitlistEntry");
  const offerId = newPublicId("offer");
  // A fresh guardian address per call: the public form counts submissions per address.
  const submit = () => ({
    idempotencyKey: k(),
    child,
    guardian: { ...guardian, email: `gate.${Math.random().toString(36).slice(2, 10)}@example.com` },
    sportKey: "football",
    marketingConsent: false,
    acceptTerms: true,
  });
  return {
    leadBoard: (a) => people.leadBoard({}, as(a)),
    getLead: (a) => people.getLead({ id: lead }, as(a)),
    createLead: (a) =>
      people.createLead(
        {
          idempotencyKey: k(),
          source: "website",
          contact: { firstName: "Gate", lastName: "Lead", email: "gate.lead@example.com" },
          marketingConsent: false,
        },
        as(a),
      ),
    updateLead: (a) =>
      people.updateLead({ idempotencyKey: k(), id: lead, patch: { sourceDetail: "Gate" } }, as(a)),
    moveLead: (a) => people.moveLead({ idempotencyKey: k(), id: lead, to: "contacted" }, as(a)),
    logLeadActivity: (a) =>
      people.logLeadActivity({ idempotencyKey: k(), id: lead, kind: "note", body: "Gate" }, as(a)),
    messageLeads: (a) =>
      people.messageLeads(
        {
          idempotencyKey: k(),
          leadIds: [lead],
          purpose: "service",
          channel: "email",
          body: "Gate",
        },
        as(a),
      ),
    trialSessions: (a) => people.trialSessions(as(a)),
    bookTrial: (a) =>
      people.bookTrial({ idempotencyKey: k(), id: lead, sessionId: newPublicId("event") }, as(a)),
    recordTrial: (a) =>
      people.recordTrial(
        { idempotencyKey: k(), bookingId: newPublicId("trialBooking"), attended: true },
        as(a),
      ),
    registrationOptions: (a) => people.registrationOptions(as(a)),
    publicRegistrationOptions: () => people.publicRegistrationOptions({ tenantId: w.tenantId }),
    submitRegistration: (a) => people.submitRegistration(submit(), as(a)),
    submitPublicRegistration: () =>
      people.submitPublicRegistration({ ...submit(), tenantId: w.tenantId }),
    listRegistrations: (a) => people.listRegistrations({}, as(a)),
    getRegistration: (a) => people.getRegistration({ id: registration }, as(a)),
    decideRegistration: (a) =>
      people.decideRegistration(
        { idempotencyKey: k(), id: registration, decision: "start_review" },
        as(a),
      ),
    // Kit handed out at registration (ACA-1912): both gate before the request is read.
    getRegistrationKit: (a) => people.getRegistrationKit({ id: registration }, as(a)),
    handOutRegistrationKit: (a) =>
      people.handOutRegistrationKit(
        {
          idempotencyKey: k(),
          id: registration,
          scopeId: newPublicId("scope"),
          items: [{ productId: newPublicId("product"), quantity: 1 }],
        },
        as(a),
      ),
    searchLeads: (a) => people.searchLeads({ q: "gate" }, as(a)),
    waitlistBoard: (a) => people.waitlistBoard({}, as(a)),
    joinWaitlist: (a) =>
      people.joinWaitlist(
        {
          idempotencyKey: k(),
          teamId: w.teams.u10.id,
          child: { firstName: "Gate", lastName: "Child", dateOfBirth: "2016-04-01" },
          guardianUserId: newPublicId("user"),
        },
        as(a),
      ),
    removeFromWaitlist: (a) =>
      people.removeFromWaitlist({ idempotencyKey: k(), entryId, reason: "Gate" }, as(a)),
    sendOffer: (a) => people.sendOffer({ idempotencyKey: k(), entryId }, as(a)),
    runWaitlist: (a) => people.runWaitlist({ idempotencyKey: k(), teamId: w.teams.u10.id }, as(a)),
    listOffers: (a) => people.listOffers({}, as(a)),
    withdrawOffer: (a) =>
      people.withdrawOffer({ idempotencyKey: k(), offerId, reason: "Gate" }, as(a)),
    extendOffer: (a) =>
      people.extendOffer(
        {
          idempotencyKey: k(),
          offerId,
          expiresAt: new Date(Date.now() + 3 * 86_400_000).toISOString(),
        },
        as(a),
      ),
    respondOffer: (a) =>
      people.respondOffer({ idempotencyKey: k(), offerId, accept: false }, as(a)),
    familyEnrollment: (a) => people.familyEnrollment(as(a)),
  };
}

describe("enrolment gate: the module is off", () => {
  let w: TestWorld;

  beforeAll(async () => {
    w = await buildTestWorld("engate");
    await setModule(w.tenantId, false);
  });

  afterAll(async () => {
    await setModule(w.tenantId, null);
  });

  it("every exposed enrolment endpoint is in this test (a new one must be added)", () => {
    expect(exposedEndpoints(FILES)).toEqual(Object.keys(calls(w)).sort());
    // every exposed endpoint of the module's paths, minus the map's open-on-purpose list
    expect(endpointsGatedAs(moduleFiles("enrollment"), "enrollment")).toEqual(
      moduleEndpoints("enrollment"),
    );
    expect(moduleEndpoints("enrollment")).toEqual(Object.keys(calls(w)).sort());
  });

  it("refuses every one with module_off, for every role (the public form too)", async () => {
    for (const who of [w.owner, w.admin, w.frontDesk, w.coach]) {
      for (const [name, call] of Object.entries(calls(w))) {
        expect({ name, c: await outcomeOf(call(who)) }).toEqual({ name, c: OFF });
      }
    }
  });

  it("names the reason", async () => {
    await expect(people.leadBoard({}, as(w.owner))).rejects.toMatchObject({
      code: "failed_precondition",
      message: expect.stringMatching(/enrollment module isn't switched on/),
    });
  });

  it("the rest of people still answers", async () => {
    expect(await outcomeOf(people.listAthletes({}, as(w.owner)))).toBe("ok");
  });
});

describe("enrolment gate: the module is on", () => {
  let w: TestWorld;

  beforeAll(async () => {
    w = await buildTestWorld("enon");
    await setModule(w.tenantId, true);
  });

  afterAll(async () => {
    await setModule(w.tenantId, null);
  });

  it("no enrolment endpoint is refused by the gate", async () => {
    for (const who of [w.owner, w.frontDesk]) {
      for (const [name, call] of Object.entries(calls(w))) {
        expect({ name, c: await outcomeOf(call(who)) }).not.toEqual({ name, c: OFF });
      }
    }
  });

  it("the lead board, the waitlist and the public form answer", async () => {
    expect(await outcomeOf(people.leadBoard({}, as(w.owner)))).toBe("ok");
    expect(await outcomeOf(people.waitlistBoard({}, as(w.owner)))).toBe("ok");
    expect(await outcomeOf(people.publicRegistrationOptions({ tenantId: w.tenantId }))).toBe("ok");
  });
});
