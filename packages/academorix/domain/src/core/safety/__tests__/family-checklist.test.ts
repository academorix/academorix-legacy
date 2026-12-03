import { describe, expect, it } from "vitest";

import { familyChecklist, type FamilyChecklistInput } from "../family-checklist";

const none = { at: null };
const base: FamilyChecklistInput = {
  audience: "guardian",
  hasEmergencyContact: false,
  pickupPeople: 0,
  pendingSignatures: 2,
  documents: [],
  consents: {
    photo: none,
    video: none,
    medical_sharing: none,
    emergency_treatment: none,
    transport: none,
    data_sharing: none,
    marketing: none,
    ai: none,
    video_analysis: none,
    leaderboard_name: none,
    skills_challenges: none,
    community_video: none,
  },
};

describe("familyChecklist", () => {
  it("a guardian gets pickup, not an ID document; nothing is done at the start", () => {
    const items = familyChecklist(base);
    expect(items.map((i) => i.id)).toContain("pickupPerson");
    expect(items.map((i) => i.id)).not.toContain("idDocument");
    expect(items.every((i) => !i.done)).toBe(true);
  });

  it("an adult athlete gets the ID document (done only when verified), not pickup", () => {
    const self = { ...base, audience: "athlete_self" as const };
    const idDone = (i: FamilyChecklistInput) =>
      familyChecklist(i).find((x) => x.id === "idDocument")?.done;
    expect(familyChecklist(self).map((i) => i.id)).not.toContain("pickupPerson");
    expect(idDone({ ...self, documents: [{ state: "pending" }] })).toBe(false);
    expect(idDone({ ...self, documents: [{ state: "verified" }] })).toBe(true);
  });

  it("ticks items from the server's answers; a recorded 'no' consent counts as decided", () => {
    const done = familyChecklist({
      ...base,
      hasEmergencyContact: true,
      pickupPeople: 1,
      pendingSignatures: 0,
      consents: { ...base.consents, photo: { at: "2026-10-01T10:00:00Z" as never } },
    });
    expect(done.filter((i) => i.done).map((i) => i.id)).toEqual([
      "medicalCard",
      "pickupPerson",
      "signForms",
      "photoConsent",
    ]);
  });

  it("a paper form on file stays to do until the guardian confirms it (ACA-2584)", () => {
    const at = "2026-11-28T10:00:00Z";
    const photoDone = (photo: FamilyChecklistInput["consents"]["photo"]) =>
      familyChecklist({ ...base, consents: { ...base.consents, photo } }).find(
        (i) => i.id === "photoConsent",
      )?.done;
    expect(photoDone({ at, basis: "paper" })).toBe(false);
    expect(photoDone({ at, basis: "paper_legacy" })).toBe(false);
    expect(photoDone({ at, basis: "person" })).toBe(true);
  });

  it("R6: on an adult athlete's own list a consent is done only once they answered it themself", () => {
    const at = "2026-11-28T10:00:00Z";
    const photoDone = (
      audience: FamilyChecklistInput["audience"],
      photo: FamilyChecklistInput["consents"]["photo"],
    ) =>
      familyChecklist({ ...base, audience, consents: { ...base.consents, photo } }).find(
        (i) => i.id === "photoConsent",
      )?.done;
    // The guardian's answer from their childhood stands, but the adult has not answered yet.
    expect(photoDone("athlete_self", { at, basis: "person", adultToAnswer: true })).toBe(false);
    // Their own answer ticks it.
    expect(photoDone("athlete_self", { at, basis: "person", adultToAnswer: false })).toBe(true);
    // A guardian's own list is unchanged by the flag (the flag is for the athlete's own list).
    expect(photoDone("guardian", { at, basis: "person", adultToAnswer: true })).toBe(true);
  });

  it("R6: a guardian of an adult athlete gets no consent to-dos they can't decide (ACA-2584)", () => {
    const ids = (i: FamilyChecklistInput) => familyChecklist(i).map((x) => x.id);
    const CONSENT_ITEMS = ["photoConsent", "dataConsent", "marketingConsent"];
    // The Consent Centre says the guardian can't decide any more: the consents are the athlete's.
    const readOnly = ids({ ...base, canDecideConsents: false });
    for (const id of CONSENT_ITEMS) expect(readOnly).not.toContain(id);
    // The rest of the guardian's list stays.
    expect(readOnly).toEqual(["medicalCard", "pickupPerson", "signForms"]);
    // A guardian of a child, and a caller who doesn't say, keep them.
    expect(ids({ ...base, canDecideConsents: true })).toEqual(
      expect.arrayContaining(CONSENT_ITEMS),
    );
    expect(ids(base)).toEqual(expect.arrayContaining(CONSENT_ITEMS));
    // The adult athlete decides them on their own list.
    expect(ids({ ...base, audience: "athlete_self", canDecideConsents: true })).toEqual(
      expect.arrayContaining(CONSENT_ITEMS),
    );
  });

  it("never asks an adult athlete for an ID document where the academy does not collect them (U6)", () => {
    const adult = {
      audience: "athlete_self" as const,
      hasEmergencyContact: false,
      pickupPeople: 0,
      pendingSignatures: 0,
      documents: [],
      consents: { ...base.consents },
    };
    expect(familyChecklist({ ...adult, identityDocuments: false }).map((x) => x.id)).not.toContain(
      "idDocument",
    );
    expect(familyChecklist({ ...adult, identityDocuments: true }).map((x) => x.id)).toContain(
      "idDocument",
    );
    expect(familyChecklist(adult).map((x) => x.id)).toContain("idDocument");
  });
});
