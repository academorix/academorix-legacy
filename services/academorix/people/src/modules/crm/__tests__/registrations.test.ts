import { newPublicId, withTenant } from "@academorix/db";
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { people } from "~encore/clients";

import type { Caller } from "../../athletes/services/access.service";
import { GuardianRow, LeadRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { buildTestWorld, idem, letters, type TestWorld } from "../../../__tests__/testing";
import {
  answersMayTravel,
  leadFor,
  submit,
  type SubmitRequest,
} from "../actions/registrations.action";

/*
 * A website lead's answers (an academy can ask about allergies) reach a registration only for the
 * family it belongs to: the family app matches the lead on the signed-in guardian's own account
 * address, never on the address typed in the form, and only a lead whose email the family verified
 * on the website hands its answers over. The public link and a typed address prove nothing.
 */

let A: TestWorld;

beforeAll(async () => {
  A = await buildTestWorld("regl");
});

const lead = (email: string | null) => ({ id: email, contact: { email } });

describe("leadFor: which open lead a request joins", () => {
  const leads = [lead("a@family.example"), lead("b@family.example")];

  it("the family app matches the signed-in guardian's own address, not the typed one", () => {
    // Someone signed in as b types a's address: they get their own lead, never a's.
    expect(leadFor(leads, "family_app", "b@family.example", "a@family.example")?.id).toBe(
      "b@family.example",
    );
    // A guardian with no lead of their own gets none, even when they type another family's address.
    expect(leadFor(leads, "family_app", "c@family.example", "a@family.example")).toBeUndefined();
    expect(leadFor(leads, "family_app", null, "a@family.example")).toBeUndefined();
  });

  it("the account address is compared case-insensitively", () => {
    expect(leadFor(leads, "family_app", " A@Family.Example ", "x@y.example")?.id).toBe(
      "a@family.example",
    );
  });

  it("the public link joins no lead: nothing proves its typed address", () => {
    expect(leadFor(leads, "public_link", null, "a@family.example")).toBeUndefined();
  });

  it("the front desk vouches for the typed address", () => {
    expect(leadFor(leads, "front_desk", null, "a@family.example")?.id).toBe("a@family.example");
  });
});

const guardianWith = async (email: string) => {
  const userId = newPublicId("user");
  await withTenant(await getOrm(), { tenantID: A.tenantId }, async (em) => {
    em.create(GuardianRow, {
      tenantId: A.tenantId as never,
      userId: userId as never,
      firstName: "Mona",
      lastName: "Nasser",
      email,
      phone: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    await em.flush();
  });
  return userId;
};

const websiteLead = async (
  email: string,
  over: Partial<Parameters<typeof people.createWebsiteLead>[0]> = {},
) =>
  (
    await people.createWebsiteLead({
      tenantId: A.tenantId,
      requestId: randomUUID(),
      kind: "register",
      contact: { name: "Mona Nasser", email, phone: null },
      childFirstName: null,
      ageBand: "8-11",
      message: null,
      sportKey: "football",
      branchScopeId: null,
      trialEventId: null,
      teamId: null,
      mode: "staff",
      keptPlaces: 1,
      forWhom: "child",
      answers: [{ label: "Allergies", value: "sentinel-peanut-allergy" }],
      reference: "RG-0001",
      questionsKey: "reg",
      questionsVersion: 2,
      ...over,
    })
  ).leadId;

const requestFor = (email: string, childFirst = "Tariq"): SubmitRequest => ({
  idempotencyKey: idem(),
  child: {
    firstName: childFirst,
    lastName: `Nasser${letters(6)}`,
    dateOfBirth: "2017-03-02",
    gender: "male",
  },
  guardian: { firstName: "Mona", lastName: "Nasser", email, phone: null },
  sportKey: "football",
  marketingConsent: false,
  acceptTerms: true,
});

const registerAs = async (
  channel: "family_app" | "public_link" | "front_desk",
  userId: string | null,
  req: SubmitRequest,
) =>
  withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
    submit(
      em,
      A.tenantId,
      req,
      channel,
      userId ? (A.guardianAuth(userId) as Caller) : null,
      { scopeId: A.teams.u10.scopeId, path: A.teams.u10.scopePath },
      null,
    ),
  );

describe("a registration takes a lead's website answers only for its own, verified family", () => {
  it("copies them for the guardian whose account address is the lead's verified one", async () => {
    const email = `mona.${letters(6)}@family.example`;
    const leadId = await websiteLead(email);
    const userId = await guardianWith(email);
    const r = await registerAs("family_app", userId, requestFor(email));
    expect(r.leadId).toBe(leadId);
    expect(r.formKey).toBe("reg");
    expect(r.formVersion).toBe(2);
    expect(r.formAnswers).toEqual({ Allergies: "sentinel-peanut-allergy" });
  });

  it("another signed-in guardian typing the family's address gets no lead and no answers", async () => {
    const victim = `mona.${letters(6)}@family.example`;
    const leadId = await websiteLead(victim);
    const attacker = await guardianWith(`other.${letters(6)}@family.example`);
    const r = await registerAs("family_app", attacker, requestFor(victim));
    expect(r.leadId).toBeNull();
    expect(r.formKey).toBeNull();
    expect(r.formVersion).toBeNull();
    expect(r.formAnswers).toBeNull();
    // Nor did the lead change hands.
    const row = await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.findOne(LeadRow, { id: leadId as never }, { filters: { scope: false } }),
    );
    expect(row?.registrationId).toBeNull();
  });

  it("the public link joins no lead and copies nothing, whoever's address is typed", async () => {
    const victim = `mona.${letters(6)}@family.example`;
    await websiteLead(victim);
    const r = await registerAs("public_link", null, requestFor(victim));
    expect(r.leadId).toBeNull();
    expect(r.formAnswers).toBeNull();
  });

  it("a front desk conversion keeps the lead link but never copies the answers", async () => {
    const email = `mona.${letters(6)}@family.example`;
    const leadId = await websiteLead(email);
    const r = await registerAs("front_desk", null, requestFor(email));
    expect(r.leadId).toBe(leadId);
    expect(r.formAnswers).toBeNull();
  });

  it("a lead whose email the family did not verify never hands its answers over", async () => {
    const email = `mona.${letters(6)}@family.example`;
    const leadId = await websiteLead(email, { unverified: ["email"] });
    const userId = await guardianWith(email);
    const r = await registerAs("family_app", userId, requestFor(email));
    // The request still belongs to the lead (the guardian proved the address), without its answers.
    expect(r.leadId).toBe(leadId);
    expect(r.formAnswers).toBeNull();
    expect(r.formKey).toBeNull();
  });

  it("an unverified phone alone does not hold the answers back", async () => {
    const email = `mona.${letters(6)}@family.example`;
    await websiteLead(email, { unverified: ["phone"] });
    const userId = await guardianWith(email);
    const r = await registerAs("family_app", userId, requestFor(email));
    expect(r.formAnswers).toEqual({ Allergies: "sentinel-peanut-allergy" });
  });

  it("answers about a named other child are not copied onto this child's request", async () => {
    const email = `mona.${letters(6)}@family.example`;
    await websiteLead(email, { childFirstName: "Layla" });
    const userId = await guardianWith(email);
    const r = await registerAs("family_app", userId, requestFor(email, "Tariq"));
    expect(r.formAnswers).toBeNull();
  });

  it("answersMayTravel also reads the lead's own unverified marker", async () => {
    const email = `mona.${letters(6)}@family.example`;
    const leadId = await websiteLead(email);
    const ok = await withTenant(await getOrm(), { tenantID: A.tenantId }, async (em) => {
      const l = await em.findOneOrFail(
        LeadRow,
        { id: leadId as never },
        { filters: { scope: false } },
      );
      const before = await answersMayTravel(em, l, "Tariq");
      l.contact = { ...l.contact, unverified: ["email"] };
      return { before, after: await answersMayTravel(em, l, "Tariq") };
    });
    expect(ok).toEqual({ before: true, after: false });
  });
});
