import type { PrivateBookingView } from "@academorix/api";
import type { Iso } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  DEFAULT_WINDOW,
  addWindow,
  removeWindow,
  setWindowTime,
  toggleDay,
  toggleSlot,
  upcomingPrivate,
} from "../private-sessions.function";

const b = (id: string, startsAt: string, endsAt: string, status = "booked") =>
  ({ id, startsAt, endsAt, status }) as unknown as PrivateBookingView;

describe("upcomingPrivate", () => {
  const now = new Date("2026-10-22T10:00:00Z");
  it("keeps booked sessions not yet over, soonest first", () => {
    const got = upcomingPrivate(
      [
        b("pvb_late", "2026-10-24T09:00:00Z", "2026-10-24T10:00:00Z"),
        b("pvb_past", "2026-10-21T09:00:00Z", "2026-10-21T10:00:00Z"),
        b("pvb_live", "2026-10-22T09:30:00Z", "2026-10-22T10:30:00Z"),
        b("pvb_off", "2026-10-23T09:00:00Z", "2026-10-23T10:00:00Z", "cancelled"),
      ],
      now,
    );
    expect(got.map((x) => x.id)).toEqual(["pvb_live", "pvb_late"]);
  });
  it("caps the list", () => {
    const many = Array.from({ length: 8 }, (_, i) =>
      b(`pvb_${i}`, `2026-10-2${3 + (i % 5)}T09:00:00Z`, `2026-10-2${3 + (i % 5)}T10:00:00Z`),
    );
    expect(upcomingPrivate(many, now, 3)).toHaveLength(3);
  });
});

describe("toggleSlot", () => {
  const s = (h: number) => `2026-10-24T${String(h).padStart(2, "0")}:00:00.000Z` as Iso;
  it("adds earliest first and removes on a second tap", () => {
    expect(toggleSlot([s(14)], s(10))).toEqual([s(10), s(14)]);
    expect(toggleSlot([s(10), s(14)], s(10))).toEqual([s(14)]);
  });
  it("keeps at most three", () => {
    expect(toggleSlot([s(9), s(10), s(11)], s(12))).toEqual([s(9), s(10), s(11)]);
  });
});

describe("toggleDay / setWindowTime / addWindow / removeWindow (spec 057 V.37)", () => {
  const mon = { weekday: 1, from: "09:00", to: "11:00" };
  const wed = { weekday: 3, from: "17:00", to: "20:00" };
  const late = { weekday: 1, from: "18:00", to: "19:00" };
  it("switching a day on adds the default window, kept by day", () => {
    expect(toggleDay([wed], 1, true)).toEqual([{ weekday: 1, ...DEFAULT_WINDOW }, wed]);
  });
  it("switching on a day that has a window leaves it alone", () => {
    expect(toggleDay([mon, wed], 1, true)).toEqual([mon, wed]);
  });
  it("switching a day off removes all of its windows", () => {
    expect(toggleDay([mon, late, wed], 1, false)).toEqual([wed]);
  });
  it("edits any window of a day by its place in the list", () => {
    expect(setWindowTime([mon, late, wed], 1, "to", "20:00")).toEqual([
      mon,
      { ...late, to: "20:00" },
      wed,
    ]);
  });
  it("adds a second window an hour after the day's latest, else the default", () => {
    expect(addWindow([mon, wed], 1)).toEqual([
      mon,
      { weekday: 1, from: "11:00", to: "12:00" },
      wed,
    ]);
    expect(addWindow([wed], 2)).toEqual([{ weekday: 2, ...DEFAULT_WINDOW }, wed]);
    const lateNight = { weekday: 5, from: "21:00", to: "23:30" };
    expect(addWindow([lateNight], 5)).toEqual([{ weekday: 5, ...DEFAULT_WINDOW }, lateNight]);
  });
  it("removes one window and keeps the rest", () => {
    expect(removeWindow([mon, late, wed], 1)).toEqual([mon, wed]);
  });
});
