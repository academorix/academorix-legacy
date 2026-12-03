import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { endpointKey, invalidationKeys } from "../../endpoint-registry";
import { endpointSpecs } from "../../generated/query-keys";
import { queryKeys } from "../index";

/*
 * ACA-183: the core reads and writes of the apps (react/index.tsx) are generated. The reads keep the
 * key roots they had; a write refreshes exactly the roots it refreshed before and the audit log;
 * `queryKeys` are the generated keys, so the apps' cache writes reach the read.
 */

const E = endpointSpecs.core;
const read = (name: string) => readFileSync(new URL(name, import.meta.url), "utf8");

describe("generated core hooks", () => {
  it("the reads keep their key roots", () => {
    expect(endpointKey(E.events, {})[0]).toBe("events");
    expect(endpointKey(E.event, {})[0]).toBe("event");
    expect(endpointKey(E.coachToday, {})[0]).toBe("coachToday");
    expect(endpointKey(E.attendance, {})[0]).toBe("attendance");
    expect(endpointKey(E.tenantContext, {})[0]).toBe("tenant");
    expect(endpointKey(E.announcements, {})[0]).toBe("announcements");
    for (const s of [E.adminEvents, E.adminStaff, E.adminSeasons, E.adminSports, E.adminPlans])
      expect(endpointKey(s, {})[0]).toBe("admin");
  });

  it("queryKeys are the generated read keys, the member's among them", () => {
    expect(queryKeys.tenant).toEqual(endpointKey(E.tenantContext, {}));
    expect(queryKeys.coachToday).toEqual(endpointKey(E.coachToday, {}));
    expect(queryKeys.event("evt_1")).toEqual(endpointKey(E.event, { id: "evt_1" }));
    expect(queryKeys.adminSeasons).toEqual(endpointKey(E.adminSeasons, {}));
    expect(queryKeys.me[0]).toBe("me");
    expect(queryKeys.me).toEqual(endpointKey(endpointSpecs.identity.me, {}));
  });

  it("a write refreshes the roots it refreshed before, and the audit log", () => {
    expect(invalidationKeys(E.respondRsvp)).toEqual(
      expect.arrayContaining([
        ["events"],
        ["event"],
        ["family"],
        ["coachToday"],
        ["team"],
        ["athlete"],
        ["audit"],
      ]),
    );
    expect(invalidationKeys(E.lockAttendance)).toEqual(
      expect.arrayContaining([["attendance"], ["registers"], ["events"], ["audit"]]),
    );
    expect(invalidationKeys(E.setSportTerminology)).toEqual(
      expect.arrayContaining([["admin"], ["tenant"], ["events"], ["event"]]),
    );
    expect(invalidationKeys(E.createSeason)).toEqual(
      expect.arrayContaining([["seasons"], ["admin"], ["tenant"], ["audit"]]),
    );
    expect(invalidationKeys(E.payInvoice)).toEqual(
      expect.arrayContaining([["invoices"], ["invoice"], ["family"]]),
    );
  });

  it("the write-only resources have no read of their own: their roots are the legacy ones", () => {
    expect(invalidationKeys(E.respondRsvp)[0]).toEqual(["sessionWrites"]);
    expect(invalidationKeys(E.upsertAgeRule)[0]).toEqual(["structureWrites"]);
    expect(invalidationKeys(E.addDocument)[0]).toEqual(["athleteWrites"]);
    expect(invalidationKeys(E.updateMembership)[0]).toEqual(["paymentWrites"]);
  });

  it("the announcement feed polls while one is sending", () => {
    expect(read("../../generated/hooks/core.ts")).toContain(
      "announcementsSending(data) ? 3000 : false",
    );
  });

  it("the hand file keeps the composites, the scope writes and the keyless calls, each with a reason", () => {
    const src = read("../index.tsx");
    expect(src).toContain("Stays here, with its reason");
    for (const name of [
      "useMyTeams",
      "useCancelEvent",
      "useUpsertBranch",
      "useAdminEligibilityPreview",
      "useDevSeedSignIn",
      "useMarkAnnouncementRead",
    ])
      expect(src).toContain(`export const ${name}`);
  });
});
