import { describe, expect, it } from "vitest";

import {
  admitsOf,
  TICKET_CANCEL_KEY,
  ticketFacts,
  ticketScannable,
  ticketStateOf,
} from "../ticket-model";

const base = {
  kind: "trial" as const,
  title: "Saturday trial",
  startsAt: "2026-12-05T09:00:00Z",
  admits: 2,
  academyName: "Oryx",
};

describe("ticketFacts", () => {
  it("carries exactly ten facts and never a child, a surname, a photo, a birth date or medical", () => {
    const facts = ticketFacts({
      ...base,
      venue: "Court 2",
      sportKey: "football",
      // a whole booking may be passed in: only the chosen fields may come out
      ...({
        childName: "Omar",
        lastName: "Khalid",
        photoUrl: "https://x/p.jpg",
        dateOfBirth: "2015-01-01",
        medicalNotes: "asthma",
      } as object),
    });
    expect(Object.keys(facts).sort()).toEqual(
      [
        "academyName",
        "admits",
        "cancelReason",
        "kind",
        "sportKey",
        "startsAt",
        "state",
        "title",
        "usedAt",
        "venue",
      ].sort(),
    );
    expect(JSON.stringify(facts)).not.toMatch(/Omar|Khalid|asthma|2015|p\.jpg/);
  });

  it("keeps a reason only on a cancelled ticket and a used time only on a used one", () => {
    const used = ticketFacts({ ...base, usedAt: "2026-12-05T09:02:00Z", cancelReason: "weather" });
    expect(used.state).toBe("used");
    expect(used.usedAt).toBe("2026-12-05T09:02:00Z");
    expect(used.cancelReason).toBeNull();
    const cancelled = ticketFacts({
      ...base,
      usedAt: "2026-12-05T09:02:00Z",
      cancelledAt: "2026-12-04T10:00:00Z",
      cancelReason: "weather",
    });
    expect(cancelled.state).toBe("cancelled");
    expect(cancelled.usedAt).toBeNull();
    expect(cancelled.cancelReason).toBe("weather");
  });
});

describe("ticket state", () => {
  it("is valid, used or cancelled, and cancelled wins", () => {
    expect(ticketStateOf({})).toBe("valid");
    expect(ticketStateOf({ usedAt: "2026-12-05T09:02:00Z" })).toBe("used");
    expect(ticketStateOf({ usedAt: "x", cancelledAt: "y" })).toBe("cancelled");
  });

  it("scans only a valid ticket", () => {
    expect(ticketScannable("valid")).toBe(true);
    expect(ticketScannable("used")).toBe(false);
    expect(ticketScannable("cancelled")).toBe(false);
  });

  it("admits a whole number of at least one", () => {
    expect(admitsOf(0)).toBe(1);
    expect(admitsOf(3.9)).toBe(3);
    expect(admitsOf(Number.NaN)).toBe(1);
  });

  it("has a sentence for every reason and for none", () => {
    expect(Object.keys(TICKET_CANCEL_KEY).sort()).toEqual(
      ["academy", "event-cancelled", "refunded", "unknown", "weather"].sort(),
    );
  });
});
