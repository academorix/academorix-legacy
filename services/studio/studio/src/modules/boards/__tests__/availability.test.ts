/**
 * @file availability.test.ts
 * @description Purpose: ACA-3992, the Studio board roster's availability note never names an
 * injury: an injured player reads "Not cleared to play" whatever note is stored (a row written
 * before medical stopped publishing the label included), the subscriber keeps no note for an
 * injured athlete, and the coach-safe words (a return-to-play restriction, clearance words) stay.
 * Boundary: plain Vitest, no Encore runtime and no database.
 * Runtime: node (services).
 * Governing contract: Linear ACA-3992; functions/availability.function.ts.
 */
import { describe, expect, it } from "vitest";

import {
  INJURED_NOTE,
  playerAvailability,
  storedStatusNote,
} from "../functions/availability.function";

const legacy = { status: "injured", statusNote: "Ankle — not cleared to play", clearance: "valid" };

describe("a player's availability note (ACA-3992)", () => {
  it("never shows an injury's label, even from an old stored row", () => {
    const a = playerAvailability({ declined: false, medical: legacy });
    expect(a).toEqual({ availability: "unavailable", note: INJURED_NOTE });
    expect(JSON.stringify(a)).not.toMatch(/ankle/i);
  });

  it("keeps a return-to-play restriction for a cleared player", () => {
    expect(
      playerAvailability({
        declined: false,
        medical: { status: "cleared", statusNote: "No contact drills", clearance: "valid" },
      }),
    ).toEqual({ availability: "available", note: "No contact drills" });
  });

  it("puts a declined RSVP and the clearance words first, as before", () => {
    expect(playerAvailability({ declined: true, medical: legacy }).note).toBe("Not coming");
    expect(
      playerAvailability({
        declined: false,
        medical: { status: "available", statusNote: null, clearance: "expired" },
      }),
    ).toEqual({ availability: "unavailable", note: "Medical clearance expired" });
    expect(
      playerAvailability({
        declined: false,
        medical: { status: "cleared", statusNote: "No contact drills", clearance: "unknown" },
      }),
    ).toEqual({ availability: "doubtful", note: "No medical clearance on file" });
    expect(playerAvailability({ declined: false, medical: null })).toEqual({
      availability: "available",
      note: null,
    });
  });
});

describe("the stored medical words (subscriber)", () => {
  it("keeps no note for an injured athlete", () => {
    expect(storedStatusNote("injured", "Ankle — not cleared to play")).toBeNull();
  });

  it("keeps the coach-safe note otherwise", () => {
    expect(storedStatusNote("cleared", "No contact drills")).toBe("No contact drills");
    expect(storedStatusNote("available", null)).toBeNull();
  });
});
