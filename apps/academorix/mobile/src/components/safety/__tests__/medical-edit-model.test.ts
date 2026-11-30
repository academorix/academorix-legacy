import { describe, expect, it } from "vitest";

import { medicalFormFields, shouldFillMedicalForm } from "../medical-edit-model";

const card = {
  allergies: [{ name: "Peanut", severity: "severe", action: "EpiPen" }],
  conditions: [{ name: "Asthma", notes: "Inhaler in bag" }],
  medications: ["Ventolin"],
  emergencyContacts: [{ name: "Sara Khan", relationship: "Mother", phone: "+971500000000" }],
  bloodType: "O+",
  version: 7,
} as unknown as Parameters<typeof medicalFormFields>[0];

describe("shouldFillMedicalForm", () => {
  it("fills once when the card read arrives", () => {
    expect(shouldFillMedicalForm(false, true)).toBe(true);
  });
  it("waits for the read", () => {
    expect(shouldFillMedicalForm(false, false)).toBe(false);
  });
  it("never refills on a refetch while the form is loaded (the person's edits stay)", () => {
    expect(shouldFillMedicalForm(true, true)).toBe(false);
  });
});

describe("medicalFormFields", () => {
  it("copies the card into the form and keeps its version", () => {
    const f = medicalFormFields(card);
    expect(f).toEqual({
      allergies: [{ name: "Peanut", severity: "severe", action: "EpiPen" }],
      conditions: [{ name: "Asthma", notes: "Inhaler in bag" }],
      medications: ["Ventolin"],
      contacts: [{ name: "Sara Khan", relationship: "Mother", phone: "+971500000000" }],
      bloodType: "O+",
      version: 7,
    });
  });
  it("hands out independent copies, so editing never touches the read", () => {
    const f = medicalFormFields(card);
    f.allergies[0]!.name = "Changed";
    f.medications.push("x");
    expect(card!.allergies[0]!.name).toBe("Peanut");
    expect(card!.medications).toEqual(["Ventolin"]);
  });
  it("no card yet: nothing recorded, one empty emergency contact, version 0", () => {
    const empty = {
      allergies: [],
      conditions: [],
      medications: [],
      contacts: [{ name: "", relationship: "", phone: "" }],
      bloodType: "",
      version: 0,
    };
    expect(medicalFormFields(null)).toEqual(empty);
    expect(medicalFormFields(undefined)).toEqual(empty);
  });
  it("a card without a blood type starts the field empty", () => {
    expect(medicalFormFields({ ...card!, bloodType: null }).bloodType).toBe("");
  });
});
