// Academorix file contract:
// Purpose: pins the dashboard header's overflow menu: every action that left the button row is still reachable, in order.
// Boundary: pure functions only.
// Runtime: node --test

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { studioMenuItem, studioMenuItems } from "../header-menu-model.ts";

const reports = { id: "reports", label: "Reports & exports", to: "/reports" };

describe("studioMenuItems", () => {
  it("keeps every Overview action an owner had in the header row", () => {
    const items = studioMenuItems({ links: [reports], canShare: true, canReset: true });
    assert.deepEqual(
      items.map((i) => i.id),
      ["link:reports", "share", "kiosk", "reset"],
    );
    const link = items[0];
    assert.equal(link?.type, "link");
    assert.equal(link?.type === "link" ? link.link.to : null, "/reports");
  });

  it("offers Share and Reset only on the caller's answer; Kiosk always", () => {
    assert.deepEqual(
      studioMenuItems({ links: [], canShare: false, canReset: false }).map((i) => i.id),
      ["kiosk"],
    );
    assert.deepEqual(
      studioMenuItems({ links: [], canShare: false, canReset: true }).map((i) => i.id),
      ["kiosk", "reset"],
    );
  });

  it("keeps several links in the order given, ahead of the actions", () => {
    const items = studioMenuItems({
      links: [reports, { id: "pnl", label: "P&L", to: "/finance/overview" }],
      canShare: true,
      canReset: false,
    });
    assert.deepEqual(
      items.map((i) => i.id),
      ["link:reports", "link:pnl", "share", "kiosk"],
    );
  });

  it("finds the row a menu key stands for", () => {
    const items = studioMenuItems({ links: [reports], canShare: true, canReset: false });
    assert.equal(studioMenuItem(items, "share")?.id, "share");
    assert.equal(studioMenuItem(items, "link:reports")?.type, "link");
    assert.equal(studioMenuItem(items, "reset"), undefined);
  });
});
