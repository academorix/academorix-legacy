import { describe, expect, it } from "vitest";

import {
  canOpenConsolePath,
  consoleAreaFor,
  consoleRoleCanOpen,
  grantsFromMe,
  isTeamScopedConsoleRole,
} from "../academy";
import { CONSOLE_ROLE_KEYS } from "../../permissions/roles";

/*
 * The coach console: what a coach may open, what they never see, and that every other
 * console role keeps the whole workspace.
 */

const COACH_ALLOWED = [
  "/",
  // ACA-3192: the Safeguarding page opens to everyone who may raise a concern; off the rota it is
  // the restricted state with Raise a concern, and the server keeps every case to the rota.
  "/health/safeguarding",
  "/health/safeguarding/sgc_1",
  "/schedule/calendar",
  "/schedule/calendar/new",
  "/schedule/training",
  "/attendance/registers",
  "/teams",
  "/teams/rosters",
  "/teams/rosters/tea_u12g",
  "/teams/trials",
  "/teams/trials/tcd_001",
  "/schedule/private-sessions",
  "/people/athletes",
  "/people/athletes/ath_adam",
  "/development/performance",
  "/development/pathways",
  "/development/awards",
  "/studio",
  "/studio/boards/brd_1",
  "/studio/drills",
  "/development/drills",
  "/development/overview",
  "/development/progress",
  "/development/assessments/ath_adam",
  "/communication/messages",
  "/me",
  // "Your settings" are every member's (owner test, 27 Nov 2026): the window, then their own pages.
  "/settings",
  "/settings/you",
  "/settings/you/profile",
  "/settings/you/security",
  "/settings/you/appearance",
  "/settings/you/notifications",
  "/settings/you/privacy",
  "/apps",
  "/ai",
  "/ai/coach",
  "/competition/fixtures",
];

const COACH_DENIED = [
  // workspace-only console pages
  "/academy/regions",
  "/academy/regions/new",
  "/finance/memberships",
  "/finance/memberships/mem_1",
  "/schedule/private-sessions/new",
  "/teams/trials/invite",
  "/teams/trials/sessions/new",
  "/teams/rosters/add",
  // finance, billing, payroll
  "/finance",
  "/finance/overview",
  "/finance/payroll",
  "/finance/expenses",
  "/commerce/orders",
  "/commerce/refunds",
  "/commerce/wallets",
  "/commerce/discounts",
  "/commerce/payment-plans",
  "/settings/billing",
  "/settings/plan",
  "/settings/invoicing",
  // academy settings (everything but "Your settings")
  "/settings/profile", // the academy profile, not the coach's own
  "/settings/privacy", // the academy's data and privacy, not the coach's own choices
  "/settings/notifications",
  "/settings/security",
  "/settings/appearance",
  "/settings/general",
  "/settings/users",
  "/settings/organization",
  "/settings/audit",
  // medical details (safeguarding: the page opens to raise a concern, see COACH_ALLOWED)
  "/health/medical",
  "/health/incidents",
  "/health/access-log",
  // CRM / enrollment and front desk
  "/enrollment/leads",
  "/enrollment/registrations",
  "/enrollment/waitlist",
  "/enrollment/offers",
  "/front-desk",
  // notification system (spec 051 §52): templates follow the notification settings area
  "/communication/notifications/templates",
  "/communication/notifications/log",
  "/attendance/check-in",
  // academy-wide admin
  "/academy/organizations",
  "/people/staff",
  "/people/guardians",
  "/reports",
  "/attendance/analytics",
  "/schedule/facility-bookings",
  "/people/athletes/new",
  "/people/athletes/import",
  "/people/athletes/ath_adam/transfer",
  // an unknown route fails closed
  "/some-new-module",
];

describe("the coach console", () => {
  it("is a console role whose access is team-scoped", () => {
    expect(CONSOLE_ROLE_KEYS).toContain("coach");
    expect(isTeamScopedConsoleRole("coach")).toBe(true);
    expect(isTeamScopedConsoleRole("owner")).toBe(false);
  });

  it.each(COACH_ALLOWED)("coach may open %s", (path) => {
    expect(consoleRoleCanOpen("coach", path)).toBe(true);
  });

  it.each(COACH_DENIED)("coach may not open %s", (path) => {
    expect(consoleRoleCanOpen("coach", path)).toBe(false);
  });

  // Every other role: by the permissions each area names (the persona table lives in the
  // console's scripts/access-map.test.mjs). The owner opens all of it; the admin all but the
  // owner's plan and billing.
  it("keeps the whole workspace for the owner and the admin", () => {
    for (const role of ["owner", "admin"])
      for (const path of [...COACH_ALLOWED, ...COACH_DENIED]) {
        const billing = path === "/settings/plan" || path === "/settings/billing";
        expect([role, path, consoleRoleCanOpen(role, path)]).toEqual([
          role,
          path,
          role === "owner" || !billing,
        ]);
      }
  });

  // ACA-3192: the credential board answers the page's own rule on the server too (board
  // SafetyMapP1: owner / admin see and add, front desk and head coach see, never finance).
  it.each([
    ["owner", true],
    ["admin", true],
    ["branch_manager", true],
    ["front_desk", true],
    ["finance", false],
    ["medical", false],
    ["coach", false],
    ["head_coach", true],
    ["dsl", false],
    ["guardian", false],
  ] as const)("Staff credentials (/health/credentials) for %s: %s", (role, opens) => {
    expect(consoleRoleCanOpen(role, "/health/credentials")).toBe(opens);
    expect(consoleRoleCanOpen(role, "/health/credentials/new")).toBe(opens);
  });

  it("gates workspace pages by permission for the other roles", () => {
    expect(CONSOLE_ROLE_KEYS).toContain("front_desk");
    expect(consoleRoleCanOpen("front_desk", "/settings/payments")).toBe(false);
    expect(consoleRoleCanOpen("front_desk", "/settings/general")).toBe(true);
    expect(consoleRoleCanOpen("front_desk", "/front-desk")).toBe(true);
    expect(consoleRoleCanOpen("front_desk", "/attendance/check-in")).toBe(true);
    expect(consoleRoleCanOpen("finance", "/health/medical")).toBe(false);
    expect(consoleRoleCanOpen("medical", "/health/medical")).toBe(true);
    expect(consoleRoleCanOpen("medical", "/finance")).toBe(false);
    // Families (household details): editors and branch managers only.
    expect(consoleRoleCanOpen("front_desk", "/people/guardians")).toBe(true);
    expect(consoleRoleCanOpen("branch_manager", "/people/guardians")).toBe(true);
    expect(consoleRoleCanOpen("finance", "/people/guardians")).toBe(false);
    expect(consoleRoleCanOpen("medical", "/people/guardians")).toBe(false);
  });

  it("opens the Vision home (ACA-2830) to the roles that read camera health, and no other", () => {
    expect(consoleAreaFor("/vision")?.id).toBe("vision");
    for (const role of CONSOLE_ROLE_KEYS)
      expect([role, consoleRoleCanOpen(role, "/vision")]).toEqual([
        role,
        role === "owner" || role === "admin" || role === "branch_manager",
      ]);
  });

  it("lets the desk roles open the invoice list to take a payment, and nothing else of finance", () => {
    for (const role of ["front_desk", "branch_manager", "finance", "owner", "admin"])
      expect([role, consoleRoleCanOpen(role, "/finance/invoices")]).toEqual([role, true]);
    // issuing and the opening-balances import stay with finance.manage / reports.finance
    for (const path of ["/finance/invoices/new", "/finance/invoices/import"]) {
      expect(consoleRoleCanOpen("finance", path)).toBe(true);
      expect(consoleRoleCanOpen("front_desk", path)).toBe(false);
      expect(consoleRoleCanOpen("branch_manager", path)).toBe(false);
    }
    for (const path of ["/finance", "/finance/overview", "/finance/payroll"])
      expect(consoleRoleCanOpen("front_desk", path)).toBe(false);
    for (const role of ["coach", "medical"])
      expect(consoleRoleCanOpen(role, "/finance/invoices")).toBe(false);
  });

  it("opens 'Your settings' for every console role, academy settings only by permission", () => {
    for (const role of CONSOLE_ROLE_KEYS)
      for (const path of ["/settings", "/settings/you/profile", "/settings/you/privacy"])
        expect([role, path, consoleRoleCanOpen(role, path)]).toEqual([role, path, true]);
    expect(consoleRoleCanOpen("coach", "/settings/general")).toBe(false);
    expect(consoleRoleCanOpen("owner", "/settings/general")).toBe(true);
  });

  // Workforce (ACA-1364): the console pages are for whoever runs or reads the rota; a staff member
  // with only their own shifts (`workforce.self`) uses the staff app.
  it("opens /workforce for workforce.view or workforce.manage only", () => {
    const pages = [
      "/workforce",
      "/workforce/rota",
      "/workforce/tasks",
      "/workforce/checklists",
      "/workforce/templates",
    ];
    for (const path of pages) expect(consoleAreaFor(path)?.id).toBe("workforce");
    for (const role of ["owner", "admin", "branch_manager"])
      for (const path of pages)
        expect([role, path, consoleRoleCanOpen(role, path)]).toEqual([role, path, true]);
    for (const role of ["coach", "head_coach", "front_desk", "finance", "medical", "dsl", "viewer"])
      for (const path of pages)
        expect([role, path, consoleRoleCanOpen(role, path)]).toEqual([role, path, false]);
    const holding =
      (...held: string[]) =>
      (p: string) =>
        p === "console.access" || held.includes(p);
    expect(canOpenConsolePath(holding("workforce.view"), "/workforce/rota")).toBe(true);
    expect(canOpenConsolePath(holding("workforce.manage"), "/workforce/templates")).toBe(true);
    expect(canOpenConsolePath(holding("workforce.self"), "/workforce")).toBe(false);
    expect(canOpenConsolePath(holding(), "/workforce")).toBe(false);
  });

  it("opens nothing for families, athletes or no role", () => {
    for (const role of ["guardian", "parent_guardian", "athlete", null, "nobody"]) {
      expect(consoleRoleCanOpen(role, "/")).toBe(false);
      expect(consoleRoleCanOpen(role, "/settings/you/profile")).toBe(false);
    }
  });

  it("matches the most specific area", () => {
    expect(consoleAreaFor("/communication/notifications/templates")?.id).toBe(
      "settings-notifications",
    );
    expect(consoleAreaFor("/schedule/facility-bookings")?.id).toBe("bookings");
    expect(consoleAreaFor("/schedule/calendar/new")?.id).toBe("schedule");
    expect(consoleAreaFor("/people/athletes/ath_1/transfer")?.id).toBe("athletes-admin");
    expect(consoleAreaFor("/finance")?.id).toBe("finance");
    expect(consoleAreaFor("/settings/languages")?.id).toBe("settings-academy");
    expect(consoleAreaFor("/settings")?.id).toBe("settings-index");
    expect(consoleAreaFor("/settings/")?.id).toBe("settings-index");
    expect(consoleAreaFor("/settings/you/privacy")?.id).toBe("settings-you");
    expect(consoleAreaFor("/settings/general")?.id).toBe("settings");
    expect(consoleAreaFor("/settings/appearance")?.id).toBe("settings");
    expect(consoleAreaFor("/some-new-module")).toBeNull();
  });

  it("never widens a coach's grants to the whole tenant", () => {
    const me = {
      user: { id: "usr_daniel" },
      consoleRole: "coach",
      grants: [
        { role: "coach", scopePath: "elite.downtown.tea_u10", expiresAt: null },
        { role: "head_coach", scopePath: "elite.downtown.tea_u12g", expiresAt: null },
      ],
    } as unknown as Parameters<typeof grantsFromMe>[0];
    expect(grantsFromMe(me).map((g) => g.scopePath)).toEqual([
      "elite.downtown.tea_u10",
      "elite.downtown.tea_u12g",
    ]);
    const headOnly = { ...me!, grants: [me!.grants[1]!] } as typeof me;
    expect(grantsFromMe(headOnly).map((g) => g.scopePath)).toEqual(["elite.downtown.tea_u12g"]);
  });
});
