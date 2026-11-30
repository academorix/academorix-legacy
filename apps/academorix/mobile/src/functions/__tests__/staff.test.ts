import type { ModuleKey } from "@academorix/api";
import { STAFF_PUSH_COPY, type Role } from "@academorix/domain";
import en from "@academorix/i18n/locales/en.json";
import { describe, expect, it } from "vitest";

import {
  mergeAlerts,
  openIncidentCount,
  staffLockRequired,
  staffNotificationKeys,
  staffTabs,
  workspaceProfiles,
} from "../staff.function";

const STAFF_ROLES: Role[] = [
  "owner",
  "admin",
  "branch_manager",
  "front_desk",
  "finance",
  "medical",
];
const MANAGER: Role[] = ["owner", "admin", "branch_manager"];

/** Every non-empty subset of the six Staff Mode Roles (2⁶ − 1; the empty set is tested apart). */
const combos: Role[][] = Array.from({ length: (1 << STAFF_ROLES.length) - 1 }, (_, i) =>
  STAFF_ROLES.filter((_role, bit) => (i + 1) & (1 << bit)),
);

const grantsOf = (roles: Role[]) => ({ grants: roles.map((role) => ({ role })) });

describe("workspaceProfiles", () => {
  it("maps each staff role to its profile and ignores the rest", () => {
    expect([...workspaceProfiles(grantsOf(["owner", "finance"]))].sort()).toEqual([
      "back_office",
      "manager",
    ]);
    expect(
      workspaceProfiles(grantsOf(["coach", "head_coach", "viewer", "parent_guardian"])).size,
    ).toBe(0);
  });
});

describe("staffTabs", () => {
  const moduleSets: [string, (k: ModuleKey) => boolean][] = [
    ["all on", () => true],
    ["all off", () => false],
    ["frontDesk off", (k) => k !== "frontDesk"],
    ["incidents off", (k) => k !== "incidents"],
    ["athletes off", (k) => k !== "athletes"],
  ];

  it("gives no tabs without a staff profile", () => {
    expect(
      staffTabs(
        workspaceProfiles(grantsOf(["coach"])),
        () => true,
        () => true,
      ),
    ).toEqual([]);
  });

  for (const roles of combos) {
    for (const [label, moduleOn] of moduleSets) {
      for (const clearance of [true, false]) {
        it(`${roles.join("+") || "none"} · ${label} · clearance=${clearance}`, () => {
          const tabs = staffTabs(
            workspaceProfiles(grantsOf(roles)),
            (p) => clearance && p === "medical.clearance.manage",
            moduleOn,
          );
          const manager = roles.some((r) => MANAGER.includes(r));
          const desk = roles.includes("front_desk");
          const backOffice = roles.includes("finance") || roles.includes("medical");

          expect(tabs[0]).toBe("today");
          expect(tabs.slice(-2)).toEqual(["inbox", "me"]);
          expect(tabs.includes("desk")).toBe(desk && moduleOn("frontDesk"));
          expect(tabs.includes("incidents")).toBe(manager && moduleOn("incidents"));
          expect(tabs.includes("athletes")).toBe(
            (manager || desk || (backOffice && clearance)) && moduleOn("athletes"),
          );
          expect(new Set(tabs).size).toBe(tabs.length);
        });
      }
    }
  }
});

describe("staffLockRequired", () => {
  it("forces the lock only in the staff persona", () => {
    expect(staffLockRequired("staff")).toBe(true);
    for (const p of ["coach", "family", "athlete", null, undefined] as const)
      expect(staffLockRequired(p)).toBe(false);
  });
});

describe("openIncidentCount", () => {
  it("counts reports not yet signed off", () => {
    expect(openIncidentCount([])).toBe(0);
    expect(
      openIncidentCount([
        { status: "awaiting_sign_off" },
        { status: "disputed" },
        { status: "signed_off" },
      ]),
    ).toBe(2);
  });
});

describe("mergeAlerts", () => {
  it("merges the category pages newest first, each notification once", () => {
    const a = { id: "ntf_a", createdAt: "2026-10-20T08:00:00.000Z" };
    const b = { id: "ntf_b", createdAt: "2026-10-21T08:00:00.000Z" };
    const c = { id: "ntf_c", createdAt: "2026-10-19T08:00:00.000Z" };
    expect(mergeAlerts([[a, c], undefined, [b, a]]).map((n) => n.id)).toEqual([
      "ntf_b",
      "ntf_a",
      "ntf_c",
    ]);
    expect(mergeAlerts([undefined, []])).toEqual([]);
  });
});

describe("staffNotificationKeys (row 15.12)", () => {
  it("reads every staff kind from the catalogue", () => {
    for (const kind of Object.keys(STAFF_PUSH_COPY)) {
      const keys = staffNotificationKeys({ category: "staff", kind });
      expect(keys).toEqual({
        title: `notifications.staff.${kind}.title`,
        body: `notifications.staff.${kind}.body`,
      });
      expect(en[keys!.title as keyof typeof en]).toBe(
        STAFF_PUSH_COPY[kind as keyof typeof STAFF_PUSH_COPY].title,
      );
      expect(en[keys!.body as keyof typeof en]).toBe(
        STAFF_PUSH_COPY[kind as keyof typeof STAFF_PUSH_COPY].body,
      );
    }
  });
  it("leaves other categories and unknown kinds as the server wrote them", () => {
    expect(staffNotificationKeys({ category: "safeguarding", kind: "incident_reported" })).toBe(
      null,
    );
    expect(staffNotificationKeys({ category: "staff", kind: "toString" })).toBeNull();
  });
});
