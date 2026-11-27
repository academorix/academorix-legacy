import { describe, expect, it } from "vitest";

import { familyChecklist, type FamilyChecklistInput } from "./family-checklist";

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
    data_sharing: none,
    marketing: none,
    ai: none,
    video_analysis: none,
    leaderboard_name: none,
    skills_challenges: none,
    ai_portrait: none,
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
