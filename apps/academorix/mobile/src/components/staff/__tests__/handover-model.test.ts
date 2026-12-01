import type { Handover } from "@academorix/api";
import { describe, expect, it } from "vitest";

import {
  CHECK_ORDER,
  NO_CHECKS,
  canSendHandover,
  checkLines,
  noteLines,
  noteTooLong,
  waitingHandovers,
} from "../handover-model";

const handover = (over: Partial<Handover> = {}): Handover => ({
  id: "who_1",
  shiftId: "wsh_1",
  venueId: "res_1",
  venueName: "Pitch 1",
  shiftEndsAt: "2026-11-28T13:30:00.000Z",
  fromStaffId: "usr_a",
  fromName: "Omar Haddad",
  toStaffId: "usr_b",
  toName: "Karim Aziz",
  checks: { keysReturned: true, pickupsDone: true, issueReported: true, equipmentBack: false },
  note: "Goal net torn on the east side\n\nMusa waited until 17:50",
  createdAt: "2026-11-28T13:31:00.000Z",
  expiresAt: "2027-02-26T13:31:00.000Z",
  readAt: null,
  readBy: null,
  canMarkRead: true,
  ...over,
});

describe("handover model", () => {
  it("lists the four checks in the board's order; an issue or a missed step needs attention", () => {
    expect(CHECK_ORDER).toEqual(["keysReturned", "pickupsDone", "issueReported", "equipmentBack"]);
    expect(checkLines(handover().checks)).toEqual([
      { key: "keysReturned", state: "done", value: true },
      { key: "pickupsDone", state: "done", value: true },
      { key: "issueReported", state: "attention", value: true },
      { key: "equipmentBack", state: "attention", value: false },
    ]);
    expect(checkLines(NO_CHECKS).map((l) => l.state)).toEqual([
      "attention",
      "attention",
      "done",
      "attention",
    ]);
  });

  it("splits the note into its lines", () => {
    expect(noteLines(handover().note)).toEqual([
      "Goal net torn on the east side",
      "Musa waited until 17:50",
    ]);
    expect(noteLines(null)).toEqual([]);
  });

  it("sends only with a shift, online, not twice, and a note within the server's limit", () => {
    const ok = {
      hasShift: true,
      online: true,
      pending: false,
      note: "Keys with Yusuf",
      noteMax: 1000,
    };
    expect(canSendHandover(ok)).toBe(true);
    expect(canSendHandover({ ...ok, hasShift: false })).toBe(false);
    expect(canSendHandover({ ...ok, online: false })).toBe(false);
    expect(canSendHandover({ ...ok, pending: true })).toBe(false);
    expect(canSendHandover({ ...ok, note: "x".repeat(1001) })).toBe(false);
    expect(noteTooLong(`  ${"x".repeat(1000)}  `, 1000)).toBe(false);
  });

  it("Today shows the handovers waiting for the reader, newest first", () => {
    const older = handover({ id: "who_old", createdAt: "2026-11-27T10:00:00.000Z" });
    const read = handover({ id: "who_read", canMarkRead: false });
    const newer = handover({ id: "who_new", createdAt: "2026-11-28T15:00:00.000Z" });
    expect(waitingHandovers([older, read, newer]).map((h) => h.id)).toEqual(["who_new", "who_old"]);
  });
});
