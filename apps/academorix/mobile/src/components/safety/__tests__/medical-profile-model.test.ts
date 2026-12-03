import type { MedicalCardView, MedicalProfileView } from "@academorix/api";
import type { MedicalCard } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  hasMedicalCard,
  isMedicalCardMissing,
  medicalCardFromProfile,
  showsStatusChips,
} from "../medical-profile-model";

const card = {
  allergies: [{ name: "Peanut", severity: "severe", action: "EpiPen" }],
  conditions: [],
  medications: [],
  emergencyContacts: [],
  bloodType: "A+",
};

describe("medicalCardFromProfile", () => {
  it("stamps the profile card with the athlete, version and read time", () => {
    const p = {
      athleteId: "ath_1",
      profile: { card, cardVersion: 4 },
    } as unknown as MedicalProfileView;
    expect(medicalCardFromProfile(p, "2026-11-17T10:00:00.000Z")).toEqual({
      ...card,
      athleteId: "ath_1",
      updatedAt: "2026-11-17T10:00:00.000Z",
      updatedBy: "usr_system",
      version: 4,
    });
  });
  it("no profile (status words only): no card", () => {
    const p = { athleteId: "ath_1", profile: null } as unknown as MedicalProfileView;
    expect(medicalCardFromProfile(p, "2026-11-17T10:00:00.000Z")).toBeNull();
  });
});

describe("hasMedicalCard", () => {
  const neverSaved = {
    athleteId: "ath_1",
    allergies: [],
    conditions: [],
    medications: [],
    emergencyContacts: [],
    bloodType: null,
    updatedAt: "1970-01-01T00:00:00.000Z",
    updatedBy: "usr_system",
    version: 0,
  } as unknown as MedicalCard;

  it("a card the server never saved (version 0) is missing, like null", () => {
    expect(hasMedicalCard(null)).toBe(false);
    expect(hasMedicalCard(neverSaved)).toBe(false);
    expect(hasMedicalCard({ ...neverSaved, version: 1 })).toBe(true);
  });
});

describe("isMedicalCardMissing", () => {
  const saved: MedicalCard = {
    athleteId: "ath_1",
    allergies: [],
    conditions: [],
    medications: [],
    emergencyContacts: [],
    bloodType: null,
    updatedAt: "2026-11-17T10:00:00.000Z",
    updatedBy: "usr_1",
    version: 3,
  };
  const allowed: MedicalCardView["access"] = {
    allowed: true,
    basis: "guardian",
    reason: "Guardian",
    eventId: null,
    window: null,
  };
  const denied: MedicalCardView["access"] = {
    allowed: false,
    basis: "none",
    reason: "Not on duty",
    eventId: null,
    window: null,
  };

  it("follows the server's empty answer", () => {
    expect(isMedicalCardMissing({ access: allowed, card: saved, empty: true })).toBe(true);
    expect(isMedicalCardMissing({ access: allowed, card: null, empty: false })).toBe(false);
  });
  it("a server without empty falls back to the version-0 rule", () => {
    expect(isMedicalCardMissing({ access: allowed, card: null })).toBe(true);
    expect(isMedicalCardMissing({ access: allowed, card: saved })).toBe(false);
  });
  it("denied access is Locked, never the missing-card panel", () => {
    expect(isMedicalCardMissing({ access: denied, card: null, empty: true })).toBe(false);
  });
});

describe("showsStatusChips (ACA-3195)", () => {
  const view = (
    scope: MedicalProfileView["access"]["scope"],
    status: MedicalProfileView["status"]["status"],
    clearance: MedicalProfileView["clearance"],
  ) => ({ access: { scope }, status: { status }, clearance }) as unknown as MedicalProfileView;

  it("on duty, an available child with an expired clearance still shows the chips", () => {
    expect(showsStatusChips(view("emergency", "available", "expired"))).toBe(true);
  });
  it("on duty, an available child with no clearance on file still shows the chips", () => {
    expect(showsStatusChips(view("emergency", "available", "unknown"))).toBe(true);
  });
  it("on duty, an injured child shows the chips", () => {
    expect(showsStatusChips(view("emergency", "injured", "valid"))).toBe(true);
  });
  it("on duty, an available child with a valid clearance carries no chips (board)", () => {
    expect(showsStatusChips(view("emergency", "available", "valid"))).toBe(false);
  });
  it("every other reader sees the chips", () => {
    expect(showsStatusChips(view("full", "available", "valid"))).toBe(true);
    expect(showsStatusChips(view("status", "available", "valid"))).toBe(true);
  });
});
