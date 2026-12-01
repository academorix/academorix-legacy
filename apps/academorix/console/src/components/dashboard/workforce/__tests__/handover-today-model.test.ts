// Academorix file contract:
// Purpose: pins the Handover notes today widget's rules (ACA-1507).
// Boundary: pure functions only.
// Runtime: node --test

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { Handover } from "@academorix/api";

import {
  HANDOVER_OFF_CODES,
  attentionChecks,
  noteLines,
  orderForToday,
  readState,
  startOfToday,
} from "../handover-today-model.ts";

const h = (over: Partial<Handover> = {}): Handover => ({
  id: "who_1",
  shiftId: "wsh_1",
  venueId: "res_1",
  venueName: "Front desk",
  shiftEndsAt: null,
  fromStaffId: "usr_a",
  fromName: "Noor Kareem",
  toStaffId: "usr_b",
  toName: "Mariam Saleh",
  checks: { keysReturned: true, pickupsDone: true, issueReported: false, equipmentBack: true },
  note: "Keys for the Dojo are with Yusuf until 15:00\nLost property: one navy kit bag, shelf 2",
  createdAt: "2026-11-29T09:00:00.000Z",
  expiresAt: "2027-02-27T09:00:00.000Z",
  readAt: null,
  readBy: null,
  canMarkRead: false,
  ...over,
});

describe("handover today model", () => {
  it("knows the server's off answers", () => {
    assert.deepEqual(HANDOVER_OFF_CODES, ["workforce_module_off", "workforce_handover_off"]);
  });

  it("today starts at the viewer's local midnight", () => {
    const start = new Date(startOfToday(new Date(2026, 10, 29, 15, 30)));
    assert.equal(start.getHours(), 0);
    assert.equal(start.getDate(), 29);
  });

  it("lists only the checks that need attention", () => {
    assert.deepEqual(attentionChecks(h().checks), []);
    assert.deepEqual(
      attentionChecks({
        keysReturned: false,
        pickupsDone: true,
        issueReported: true,
        equipmentBack: false,
      }),
      ["keysReturned", "issueReported", "equipmentBack"],
    );
  });

  it("splits the note into lines", () => {
    assert.equal(noteLines(h().note).length, 2);
    assert.deepEqual(noteLines(null), []);
  });

  it("read, waiting for a person, or for the venue's next shift", () => {
    assert.equal(readState(h()), "waiting");
    assert.equal(readState(h({ readAt: "2026-11-29T09:06:00.000Z" })), "read");
    assert.equal(readState(h({ toStaffId: null })), "venue");
  });

  it("orders waiting first, then newest", () => {
    const read = h({
      id: "who_read",
      readAt: "2026-11-29T10:00:00.000Z",
      createdAt: "2026-11-29T11:00:00.000Z",
    });
    const old = h({ id: "who_old", createdAt: "2026-11-29T08:00:00.000Z" });
    const fresh = h({ id: "who_new", createdAt: "2026-11-29T12:00:00.000Z" });
    assert.deepEqual(
      orderForToday([read, old, fresh]).map((x) => x.id),
      ["who_new", "who_old", "who_read"],
    );
  });
});
