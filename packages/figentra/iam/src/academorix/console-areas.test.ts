import { describe, expect, it } from "vitest";

import { consoleAreaFor, consoleRoleCanOpen, grantsFromMe, isTeamScopedConsoleRole } from "./index";
import { CONSOLE_ROLE_KEYS } from "./roles";

/*
 * The coach console: what a coach may open, what they never see, and that every other
 * console role keeps the whole workspace.
 */

const COACH_ALLOWED = [
  "/",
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
  // settings (everything but their profile)
  "/settings",
  "/settings/profile", // the academy profile, not the coach's own
  "/settings/general",
  "/settings/users",
  "/settings/organization",
  "/settings/audit",
  // safeguarding case management and medical details
  "/health/safeguarding",
  "/health/safeguarding/sgc_1",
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
        // Safeguarding cases are the DSL rota's, never implied by "*" (F-3).
        const dslOnly = path.startsWith("/health/safeguarding");
        expect([role, path, consoleRoleCanOpen(role, path)]).toEqual([
          role,
          path,
          !dslOnly && (role === "owner" || !billing),
        ]);
      }
  });

  it("opens safeguarding cases for the DSL rota only (F-3)", () => {
    for (const role of ["owner", "admin", "branch_manager"])
      expect(consoleRoleCanOpen(role, "/health/safeguarding")).toBe(false);
  });

  it("hides pages whose reads the workspace alone doesn't grant (F-4)", () => {
    const hidden = [
      "/teams",
      "/teams/trials",
      "/schedule/private-sessions",
      "/development/overview",
      "/development/goals",
    ];
    for (const role of ["finance", "medical"])
      for (const path of hidden)
        expect([role, path, consoleRoleCanOpen(role, path)]).toEqual([role, path, false]);
    for (const path of ["/teams", "/teams/trials/invite", "/schedule/private-sessions/new"])
      expect(consoleRoleCanOpen("front_desk", path)).toBe(true);
    expect(consoleRoleCanOpen("front_desk", "/development/overview")).toBe(false);
    const branch = [
      "/teams",
      "/development/overview",
      "/development/pathways",
      "/development/awards",
    ];
    for (const path of branch) expect(consoleRoleCanOpen("branch_manager", path)).toBe(true);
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

  it("opens nothing for families, athletes or no role", () => {
    for (const role of ["guardian", "parent_guardian", "athlete", null, "nobody"])
      expect(consoleRoleCanOpen(role, "/")).toBe(false);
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
