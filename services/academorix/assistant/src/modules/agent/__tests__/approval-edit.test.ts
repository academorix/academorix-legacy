import { describe, expect, it } from "vitest";

import { approvalEditRoute } from "../../chat/functions/approval-edit.function";

/* The approval card's Edit route is built from the write's resolved records, never model text. */
describe("approval Edit route", () => {
  it("a booking opens the session to finish by hand", () => {
    expect(
      approvalEditRoute("book_session", { sessionId: "evt_1ab", athleteId: "ath_2cd" }),
    ).toEqual({ mobile: "/events/evt_1ab?athleteId=ath_2cd", console: "/schedule/events/evt_1ab" });
  });

  it("drops anything that is not a public id and unknown tools", () => {
    expect(approvalEditRoute("book_session", { sessionId: "../x", athleteId: 3 })).toBeNull();
    expect(
      approvalEditRoute("book_session", { sessionId: "evt_1ab", athleteId: "<b>" })?.mobile,
    ).toBe("/events/evt_1ab");
    expect(approvalEditRoute("cancel_booking", { bookingId: "bkg_1" })).toEqual({
      mobile: "/family/schedule",
      console: null,
    });
    expect(approvalEditRoute("pay_invoice", {})).toBeNull();
  });
});
