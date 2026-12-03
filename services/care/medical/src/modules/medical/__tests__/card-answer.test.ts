import { medicalProfileAccess, type DutySession } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { cardPartFor } from "../functions/card-answer.function";
import type { CardFieldsWire } from "../functions/wire.function";

/*
 * CTO ruling R2 (3 Dec, ACA-3195): the on-duty coach keeps the FULL emergency number inside the
 * duty window (the mask is the screen's only; every read is audited), and the number NEVER reaches
 * anyone outside it: before or after the window, another coach, a staff member who is not on duty.
 * The decision is the server's own (`medicalProfileAccess`); `cardPartFor` is what the card read
 * sends for it.
 */

const PHONE = "+971 50 123 4511";
const ATHLETE = "ath_r2";
const COACH = "usr_on_duty";

const fields: CardFieldsWire = {
  allergies: [{ name: "Peanuts", severity: "anaphylaxis", action: "EpiPen in the blue bag" }],
  conditions: [{ name: "Asthma", notes: "Inhaler before running" }],
  medications: ["Salbutamol"],
  emergencyContacts: [{ name: "Mum", relationship: "Mother", phone: PHONE }],
  bloodType: "O+",
};

// The session runs 16:30 to 17:30; its window opens at 16:00 and closes at 18:00.
const session: DutySession = {
  eventId: "evt_r2" as never,
  startsAt: "2026-12-03T16:30:00.000Z",
  endsAt: "2026-12-03T17:30:00.000Z",
  onDutyUserIds: [COACH],
  athleteIds: [ATHLETE],
};

function answer(input: {
  viewer: string;
  at: string;
  sessions: readonly DutySession[];
  canReadStatus?: boolean;
  medicalSharing?: boolean;
}): CardFieldsWire | null {
  const access = medicalProfileAccess({
    viewerUserId: input.viewer,
    viewerRoles: [],
    isGuardian: false,
    isSelfAdult: false,
    canReadProfile: false,
    canReadStatus: input.canReadStatus ?? true,
    athleteId: ATHLETE,
    now: new Date(input.at),
    sessions: input.sessions,
    medicalSharing: input.medicalSharing ?? false,
  });
  return cardPartFor(access, fields);
}

const carriesNumber = (a: CardFieldsWire | null) => JSON.stringify(a ?? null).includes("4511");

describe("the emergency number and the on-duty window (R2)", () => {
  it("inside the window the on-duty coach gets the full number, and the mask for the screen", () => {
    for (const at of [
      "2026-12-03T16:00:00.000Z",
      "2026-12-03T17:00:00.000Z",
      "2026-12-03T18:00:00.000Z",
    ]) {
      const a = answer({ viewer: COACH, at, sessions: [session] })!;
      expect(a.emergencyContacts[0]?.phone).toBe(PHONE);
      expect(a.emergencyContacts[0]?.phoneMasked).toBe("+971 50 ••• ••11");
      // D6 without Medical sharing: the emergency information only.
      expect(a.conditions).toEqual([]);
      expect(a.medications).toEqual([]);
      expect(a.bloodType).toBeNull();
    }
  });

  it("before the window opens, nothing of the card is sent", () => {
    const a = answer({ viewer: COACH, at: "2026-12-03T15:59:00.000Z", sessions: [session] });
    expect(a).toBeNull();
    expect(carriesNumber(a)).toBe(false);
  });

  it("after the window closes, nothing of the card is sent", () => {
    const a = answer({ viewer: COACH, at: "2026-12-03T18:01:00.000Z", sessions: [session] });
    expect(a).toBeNull();
    expect(carriesNumber(a)).toBe(false);
  });

  it("another coach, inside the same window, gets nothing", () => {
    const a = answer({
      viewer: "usr_other_coach",
      at: "2026-12-03T17:00:00.000Z",
      sessions: [session],
    });
    expect(a).toBeNull();
    expect(carriesNumber(a)).toBe(false);
  });

  it("a staff member who is not on duty gets nothing (no session of theirs)", () => {
    for (const canReadStatus of [true, false]) {
      const a = answer({
        viewer: "usr_front_desk",
        at: "2026-12-03T17:00:00.000Z",
        sessions: [],
        canReadStatus,
      });
      expect(a).toBeNull();
      expect(carriesNumber(a)).toBe(false);
    }
  });

  it("Medical sharing widens the card, never the window", () => {
    expect(
      answer({
        viewer: COACH,
        at: "2026-12-03T17:00:00.000Z",
        sessions: [session],
        medicalSharing: true,
      })?.medications,
    ).toEqual(["Salbutamol"]);
    expect(
      answer({
        viewer: COACH,
        at: "2026-12-03T18:01:00.000Z",
        sessions: [session],
        medicalSharing: true,
      }),
    ).toBeNull();
  });

  it("guardians and medical staff (full scope) get the card as stored, with no mask added", () => {
    const a = cardPartFor({ scope: "full", cardScope: "full" }, fields)!;
    expect(a.emergencyContacts[0]).toEqual({ name: "Mum", relationship: "Mother", phone: PHONE });
    expect(a.medications).toEqual(["Salbutamol"]);
  });
});
