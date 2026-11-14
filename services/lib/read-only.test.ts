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
} from "./read-only";

/*
 * Owner rule (November 2026): child safety is never metered and never locked by a plan or by
 * billing. SAFETY_ALWAYS lifts the READ-ONLY refusal for the safety acts and nothing else: a
 * suspended academy, a read-only API key and a read-only AuthData are refused as before. The tag
 * list is pinned here: a new safety-always endpoint is a deliberate, reviewed change.
 */

/** Every `api({ … })` in services/ whose options carry `tag` (path relative to services/ + name). */
function taggedEndpoints(tag: string): string[] {
  const root = join(import.meta.dirname, "..");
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
          if (m[2]!.includes(`"${tag}"`)) found.push(`${relative(root, p)} ${m[1]}`);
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
    expect(taggedEndpoints(FAMILY_RELEASE)).toEqual([
      // A family cancels its own child's session booking while the academy is read-only: it only
      // releases the seat and gives units or money back (the endpoint refuses managers itself).
      "academy/scheduling/bookings.ts cancelSessionBooking",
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

  it("never lifts a suspension, a read-only API key or a read-only AuthData", () => {
    expect(refusedWhileSuspended({ tags: [SAFETY_ALWAYS], tenantStatus: "suspended" })).toBe(true);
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
    const root = join(import.meta.dirname, "..");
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
            if (m[2]!.includes(`"${SAFETY_ALWAYS}"`)) found.push(`${relative(root, p)} ${m[1]}`);
        }
      }
    };
    walk(root);
    expect(found.sort()).toEqual(
      [
        "academy/attendance/api.ts correctMark",
        "academy/attendance/api.ts markAthlete",
        "academy/attendance/api.ts saveAttendance",
        "academy/attendance/credentials.ts checkIn",
        "academy/front-desk/reception.ts deskCheckIn",
        "academy/front-desk/reception.ts deskVerifyPickup",
        "academy/front-desk/station.ts stationCheckIn",
        "academy/front-desk/station.ts stationLookup",
        "academy/front-desk/visitors.ts assignVisitorEscort",
        "academy/front-desk/visitors.ts checkInVisitor",
        "academy/front-desk/visitors.ts checkOutVisitor",
        "care/medical/api.ts addInjuryEntry",
        "care/medical/api.ts recordClearance",
        "care/medical/api.ts recordInjury",
        "care/medical/api.ts updateMedicalCard",
        "care/medical/api.ts updateMedicalProfile",
        "care/safety/coach.ts advanceRtp",
        "care/safety/coach.ts advanceSession",
        "care/safety/coach.ts raiseConcern",
        "care/safety/coach.ts reportIncident",
        "care/safety/coach.ts verifyPickup",
        "care/safety/console.ts closeEmergencyBroadcast",
        "care/safety/console.ts recordRtpClearance",
        "care/safety/console.ts sendEmergencyBroadcast",
        "care/safety/console.ts updateSafeguardingCase",
        "care/safety/family.ts acknowledgeEmergency",
        "care/safety/family.ts cancelPickupCode",
        "care/safety/family.ts issuePickupCode",
        "care/safety/family.ts revokePickupPerson",
        "care/safety/family.ts setConsent",
        "care/safety/family.ts signOffIncident",
        "comms/messaging/api.ts reportMessage",
        "platform/files/api.ts completeUpload",
        "platform/files/api.ts requestUpload",
        "platform/notifications/api.ts registerPushDevice",
        "platform/notifications/api.ts unregisterPushDevice",
      ].sort(),
    );
  });
});
