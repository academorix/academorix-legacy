import { newPublicId } from "@academorix/db";
import { describe, expect, it } from "vitest";

import { pushData } from "../services/core.service";

/*
 * A push's `data` (spec 050 Requirement 15, row 4.33; spec 054 B5): what the app reads to route a
 * tap. Ids and in-app paths only, never a name: the notice's own `data` (which may carry a child's
 * name for the inbox or the email) is not part of it at all.
 */

const tenantId = newPublicId("tenant");

describe("pushData", () => {
  it("carries the notice id, its links, the academy and the persona: nothing else", () => {
    const id = newPublicId("notification");
    const out = pushData(tenantId, {
      id,
      category: "schedule",
      kind: "session_changed",
      deepLink: { mobile: "/events/evt_1", console: "/schedule/events/evt_1" },
    });
    expect(out).toEqual({
      notificationId: id,
      deepLink: "/events/evt_1",
      consoleLink: "/schedule/events/evt_1",
      tenantId,
      persona: null,
    });
  });

  it("a notice without a link sends null links (the app opens the inbox)", () => {
    const out = pushData(tenantId, {
      id: newPublicId("notification"),
      category: "announcements",
      kind: "announcement",
      deepLink: null,
    });
    expect(out.deepLink).toBeNull();
    expect(out.consoleLink).toBeNull();
  });

  it("a staff kind names the staff persona, so the tap opens the record in staff mode", () => {
    const out = pushData(tenantId, {
      id: newPublicId("notification"),
      category: "staff",
      kind: "incident_reported_staff",
      deepLink: { mobile: "/staff/incident/inc_1", console: "/safety/incidents/inc_1" },
    });
    expect(out.persona).toBe("staff");
  });

  it("never copies a name from the notice, whatever its data holds", () => {
    const named = {
      id: newPublicId("notification"),
      category: "safeguarding",
      kind: "pickup_notice",
      deepLink: { mobile: "/safety/tracker/ath_1", console: "/safety" },
      data: { athleteName: "Layla Mansoori", athleteFirstName: "Layla", pickupBy: "Sara Mansoori" },
      title: "Layla was collected",
      body: "Sara Mansoori collected Layla at 17:05",
    };
    const out = JSON.stringify(pushData(tenantId, named));
    expect(out).not.toMatch(/Layla|Mansoori|Sara|collected/);
    expect(Object.keys(pushData(tenantId, named)).sort()).toEqual([
      "consoleLink",
      "deepLink",
      "notificationId",
      "persona",
      "tenantId",
    ]);
  });
});
