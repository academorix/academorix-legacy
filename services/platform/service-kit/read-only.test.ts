import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { describe, expect, it } from "vitest";

import { refusedForReadOnlyAuth } from "./read-only-auth-rule";
import {
  FAMILY_RELEASE,
  READ_ONLY_EXEMPT,
  refusedForReadKey,
  refusedWhileReadOnly,
  refusedWhileSuspended,
  SAFETY_ALWAYS,
  SAFETY_READ,
} from "./read-only";

/*
 * Owner rule (November 2026): child safety is never metered and never locked by a plan or by
 * billing. SAFETY_ALWAYS lifts the READ-ONLY refusal for the safety acts and, by the owner's
 * decision of 2026-11-14, the SUSPENDED refusal too; SAFETY_READ lifts the suspension for the reads
 * those acts need. A read-only API key and a read-only AuthData are refused as before. Both tag
 * lists are pinned here: a new safety endpoint is a deliberate, reviewed change.
 */

/** Every exposed endpoint whose options carry `tag`, as "<service path> <name>". */
function endpointsTagged(tag: string, opts: { methodNot?: string } = {}): string[] {
  const root = join(import.meta.dirname, "../..");
  const found: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      if (["node_modules", "encore.gen", ".encore", "scripts", "migrations"].includes(name))
        continue;
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (name.endsWith(".ts") && !name.endsWith(".test.ts") && !name.endsWith(".d.ts")) {
        const src = readFileSync(p, "utf8");
        const re = /export const (\w+)\s*=\s*api(?:\.\w+)?\(\s*\{([^}]*)\}/g;
        for (let m = re.exec(src); m; m = re.exec(src))
          if (
            m[2]!.includes(`"${tag}"`) &&
            (!opts.methodNot || !m[2]!.includes(`method: "${opts.methodNot}"`))
          )
            found.push(`${relative(root, p)} ${m[1]}`);
      }
    }
  };
  walk(root);
  return found.sort();
}

describe("FAMILY_RELEASE (owner decision D5)", () => {
  it("lifts the read-only refusal only; suspension, read keys and read-only AuthData still refuse", () => {
    expect(FAMILY_RELEASE).toBe("family-release");
    expect(refusedWhileReadOnly({ method: "PUT", tags: [FAMILY_RELEASE], readOnly: true })).toBe(
      false,
    );
    expect(refusedWhileReadOnly({ method: "PUT", tags: [], readOnly: true })).toBe(true);
    expect(refusedWhileSuspended({ tags: [FAMILY_RELEASE], tenantStatus: "suspended" })).toBe(true);
    expect(refusedForReadKey({ method: "PUT", access: "read" })).toBe(true);
  });

  it("is carried by exactly the reviewed endpoints", () => {
    expect(endpointsTagged(FAMILY_RELEASE)).toEqual([
      // A family cancels its own child's session booking while the academy is read-only: it only
      // releases the seat and gives units or money back (the endpoint refuses managers itself).
      "academorix/scheduling/src/modules/scheduling/actions/bookings.ts cancelSessionBooking",
    ]);
  });
});

describe("SAFETY_ALWAYS", () => {
  it("lifts the read-only refusal for a write; untagged writes stay refused", () => {
    expect(SAFETY_ALWAYS).toBe("safety-always");
    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
      expect(refusedWhileReadOnly({ method, tags: [SAFETY_ALWAYS], readOnly: true })).toBe(false);
      expect(refusedWhileReadOnly({ method, tags: [], readOnly: true })).toBe(true);
      expect(refusedWhileReadOnly({ method, tags: ["financial"], readOnly: true })).toBe(true);
    }
    expect(refusedWhileReadOnly({ method: "POST", tags: [READ_ONLY_EXEMPT], readOnly: true })).toBe(
      false,
    );
    expect(refusedWhileReadOnly({ method: "GET", tags: [], readOnly: true })).toBe(false);
  });

  it("keeps child safety open while suspended, and nothing else", () => {
    expect(SAFETY_READ).toBe("safety-read");
    const suspended = "suspended";
    expect(refusedWhileSuspended({ tags: [SAFETY_ALWAYS], tenantStatus: suspended })).toBe(false);
    expect(
      refusedWhileSuspended({ tags: [SAFETY_READ], tenantStatus: suspended, method: "GET" }),
    ).toBe(false);
    // The read tag opens reads only: a write carrying it, or a call with no method, stays refused.
    expect(
      refusedWhileSuspended({ tags: [SAFETY_READ], tenantStatus: suspended, method: "POST" }),
    ).toBe(true);
    expect(refusedWhileSuspended({ tags: [SAFETY_READ], tenantStatus: suspended })).toBe(true);
    expect(refusedWhileSuspended({ tags: [READ_ONLY_EXEMPT], tenantStatus: suspended })).toBe(
      false,
    );
    expect(refusedWhileSuspended({ tags: [], tenantStatus: suspended })).toBe(true);
    expect(refusedWhileSuspended({ tags: ["financial"], tenantStatus: suspended })).toBe(true);
    expect(refusedWhileSuspended({ tags: [SAFETY_READ], tenantStatus: "active" })).toBe(false);
    expect(refusedWhileSuspended({ tags: [], tenantStatus: "active" })).toBe(false);
    // A safety read is still only a read: it never opens writes in a read-only academy.
    expect(refusedWhileReadOnly({ method: "POST", tags: [SAFETY_READ], readOnly: true })).toBe(
      true,
    );
  });

  it("never lifts a read-only API key or a read-only AuthData", () => {
    expect(refusedForReadKey({ method: "POST", access: "read" })).toBe(true);
    expect(
      refusedForReadOnlyAuth({
        exposed: true,
        method: "POST",
        tags: [SAFETY_ALWAYS],
        auth: { readOnly: true, purpose: "ai.workflow.family_weekly" },
      }),
    ).toBe(true);
  });

  it("is carried by exactly the reviewed child-safety endpoints", () => {
    const found = endpointsTagged(SAFETY_ALWAYS);
    expect(found.sort()).toEqual(
      [
        "academorix/attendance/src/modules/attendance/actions/api.ts correctMark",
        "academorix/attendance/src/modules/attendance/actions/api.ts markAthlete",
        "academorix/attendance/src/modules/attendance/actions/api.ts saveAttendance",
        "academorix/attendance/src/modules/attendance/actions/credentials.ts checkIn",
        "academorix/attendance/src/modules/attendance/actions/credentials.ts reportCredentialLost",
        "academorix/attendance/src/modules/attendance/actions/credentials.ts revokeCredential",
        "desk/front-desk/src/modules/front_desk/actions/reception.ts deskCheckIn",
        "desk/front-desk/src/modules/front_desk/actions/reception.ts deskVerifyPickup",
        "desk/front-desk/src/modules/reception/actions/station.ts stationCheckIn",
        "desk/front-desk/src/modules/reception/actions/station.ts stationLookup",
        "desk/front-desk/src/modules/visitors/actions/visitors.ts assignVisitorEscort",
        "desk/front-desk/src/modules/visitors/actions/visitors.ts checkInVisitor",
        "desk/front-desk/src/modules/visitors/actions/visitors.ts checkOutVisitor",
        "care/medical/src/modules/medical/actions/api.ts addInjuryEntry",
        "care/medical/src/modules/medical/actions/api.ts recordClearance",
        "care/medical/src/modules/medical/actions/api.ts recordInjury",
        "care/medical/src/modules/medical/actions/api.ts updateMedicalCard",
        "care/medical/src/modules/medical/actions/api.ts updateMedicalProfile",
        "care/safety/src/modules/session_safety/actions/coach.ts advanceRtp",
        "care/safety/src/modules/session_safety/actions/coach.ts advanceSession",
        "care/safety/src/modules/session_safety/actions/coach.ts raiseConcern",
        "care/safety/src/modules/session_safety/actions/coach.ts reportIncident",
        "care/safety/src/modules/session_safety/actions/coach.ts verifyPickup",
        "care/safety/src/modules/safety_admin/actions/console.ts closeEmergencyBroadcast",
        "care/safety/src/modules/safety_admin/actions/console.ts discardEmergencyBroadcast",
        "care/safety/src/modules/safety_admin/actions/console.ts recordRtpClearance",
        "care/safety/src/modules/safety_admin/actions/console.ts resendEmergencyBroadcast",
        "care/safety/src/modules/safety_admin/actions/console.ts sendEmergencyBroadcast",
        "care/safety/src/modules/safety_admin/actions/console.ts updateSafeguardingCase",
        "care/safety/src/modules/family_safety/actions/family.ts acknowledgeEmergency",
        "care/safety/src/modules/family_safety/actions/family.ts cancelPickupCode",
        "care/safety/src/modules/family_safety/actions/family.ts issuePickupCode",
        "care/safety/src/modules/family_safety/actions/family.ts revokePickupPerson",
        "care/safety/src/modules/family_safety/actions/family.ts savePickupPerson",
        "care/safety/src/modules/family_safety/actions/family.ts setConsent",
        "care/safety/src/modules/family_safety/actions/family.ts signOffIncident",
        "academorix/messaging/src/modules/messaging/actions/api.ts reportMessage",
        "platform/files/src/modules/files/actions/api.ts completeUpload",
        "platform/files/src/modules/files/actions/api.ts requestUpload",
        "platform/notifications/src/modules/notifications/actions/api.ts markNotifications",
        "platform/notifications/src/modules/notifications/actions/api.ts registerPushDevice",
        "platform/notifications/src/modules/notifications/actions/api.ts unregisterPushDevice",
      ].sort(),
    );
  });
});

describe("SAFETY_READ", () => {
  it("is carried by exactly the reviewed reads the safety acts need, all of them GET", () => {
    expect(endpointsTagged(SAFETY_READ, { methodNot: "GET" })).toEqual([]);
    expect(endpointsTagged(SAFETY_READ)).toEqual(
      [
        "academorix/attendance/src/modules/attendance/actions/api.ts attendance",
        "academorix/attendance/src/modules/attendance/actions/api.ts myRegistersToday",
        "academorix/attendance/src/modules/attendance/actions/api.ts registerSummaries",
        "academorix/attendance/src/modules/attendance/actions/credentials.ts listCredentials",
        "academorix/attendance/src/modules/attendance/actions/credentials.ts listGates",
        "desk/front-desk/src/modules/front_desk/actions/reception.ts receptionBoard",
        "desk/front-desk/src/modules/reception/actions/station.ts stationBoard",
        "desk/front-desk/src/modules/visitors/actions/visitors.ts visitorLog",
        "care/medical/src/modules/medical/actions/api.ts medicalCard",
        "care/medical/src/modules/medical/actions/api.ts medicalProfile",
        "care/medical/src/modules/medical/actions/api.ts medicalRoster",
        "care/medical/src/modules/medical/actions/api.ts teamMedicalStatus",
        "care/safety/src/modules/session_safety/actions/coach.ts emergencyBroadcast",
        "care/safety/src/modules/session_safety/actions/coach.ts pickupPersonPhoto",
        "care/safety/src/modules/session_safety/actions/coach.ts safetyAthleteName",
        "care/safety/src/modules/session_safety/actions/coach.ts sessionSafety",
        "care/safety/src/modules/safety_admin/actions/console.ts adminAccessLog",
        "care/safety/src/modules/safety_admin/actions/console.ts adminIncidentReporting",
        "care/safety/src/modules/safety_admin/actions/console.ts adminIncidents",
        "care/safety/src/modules/safety_admin/actions/console.ts adminPickupEvents",
        "care/safety/src/modules/safety_admin/actions/console.ts caseEvidenceUrl",
        "care/safety/src/modules/safety_admin/actions/console.ts consentReport",
        "care/safety/src/modules/safety_admin/actions/console.ts credentialBoard",
        "care/safety/src/modules/safety_admin/actions/console.ts emergencyBroadcasts",
        "care/safety/src/modules/safety_admin/actions/console.ts emergencyCandidates",
        "care/safety/src/modules/safety_admin/actions/console.ts safeguardingCase",
        "care/safety/src/modules/safety_admin/actions/console.ts safeguardingCases",
        "care/safety/src/modules/family_safety/actions/family.ts accessLog",
        "care/safety/src/modules/family_safety/actions/family.ts consentCenter",
        "care/safety/src/modules/family_safety/actions/family.ts familySafety",
        "care/safety/src/modules/family_safety/actions/family.ts incident",
        "care/safety/src/modules/family_safety/actions/family.ts incidentAttachmentUrl",
        "care/safety/src/modules/family_safety/actions/family.ts incidents",
        "care/safety/src/modules/family_safety/actions/family.ts myEmergencyAlerts",
        "care/safety/src/modules/family_safety/actions/family.ts pickupOverview",
        "care/safety/src/modules/family_safety/actions/family.ts sessionTracker",
        "platform/files/src/modules/files/actions/api.ts fileStatus",
        "platform/notifications/src/modules/notifications/actions/api.ts notificationCounts",
        "platform/notifications/src/modules/notifications/actions/api.ts notifications",
        // Staff official photos stay on the safety screens of a suspended academy.
        "platform/tenancy/src/modules/staff/actions/staff-photos.ts staffPhotoLinks",
      ].sort(),
    );
  });
});
