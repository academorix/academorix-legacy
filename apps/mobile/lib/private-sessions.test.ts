import type { PrivateBookingView } from "@academorix/api";
import { describe, expect, it } from "vitest";

import { upcomingPrivate } from "./private-sessions";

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
