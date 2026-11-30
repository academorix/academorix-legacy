import { describe, expect, it } from "vitest";

import { capacityProblem, seatRefusal, seatsLeft, type SeatState } from "../session-booking";

const now = new Date("2026-11-01T10:00:00Z");
const open: SeatState = {
  bookable: true,
  status: "scheduled",
  startsAt: new Date("2026-11-02T16:00:00Z"),
  capacity: 2,
  booked: 1,
  alreadyBooked: false,
};

describe("seatRefusal", () => {
  it("takes the last seat", () => expect(seatRefusal(open, now)).toBeNull());
  it("refuses a full session", () => expect(seatRefusal({ ...open, booked: 2 }, now)).toBe("full"));
  it("has no limit without a capacity", () =>
    expect(seatRefusal({ ...open, capacity: null, booked: 999 }, now)).toBeNull());
  it("checks in order: bookable, status, start, duplicate, seats", () => {
    expect(seatRefusal({ ...open, bookable: false, booked: 2 }, now)).toBe("not_bookable");
    expect(seatRefusal({ ...open, status: "cancelled" }, now)).toBe("not_scheduled");
    expect(seatRefusal({ ...open, startsAt: now }, now)).toBe("started");
    expect(seatRefusal({ ...open, alreadyBooked: true, booked: 2 }, now)).toBe("already_booked");
  });
});

describe("capacity", () => {
  it("counts seats left, never negative", () => {
    expect(seatsLeft(null, 3)).toBeNull();
    expect(seatsLeft(5, 3)).toBe(2);
    expect(seatsLeft(2, 3)).toBe(0);
  });
  it("validates a limit against the live bookings", () => {
    expect(capacityProblem(null, 10)).toBeNull();
    expect(capacityProblem(10, 10)).toBeNull();
    expect(capacityProblem(9, 10)).toMatch(/already booked/);
    expect(capacityProblem(0, 0)).toMatch(/1 to 500/);
    expect(capacityProblem(1.5, 0)).toMatch(/whole number/);
    expect(capacityProblem(501, 0)).toMatch(/1 to 500/);
  });
});
