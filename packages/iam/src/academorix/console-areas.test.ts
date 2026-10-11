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
  "/messages",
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
  "/orders",
  "/refunds",
  "/wallets",
  "/discounts",
  "/payment-plans",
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

  it("keeps the whole workspace for every other console role", () => {
    for (const role of CONSOLE_ROLE_KEYS.filter((r) => r !== "coach"))
      for (const path of [...COACH_ALLOWED, ...COACH_DENIED])
        expect([role, path, consoleRoleCanOpen(role, path)]).toEqual([role, path, true]);
  });

  it("opens nothing for families, athletes or no role", () => {
    for (const role of ["guardian", "parent_guardian", "athlete", null, "nobody"])
      expect(consoleRoleCanOpen(role, "/")).toBe(false);
  });

  it("matches the most specific area", () => {
    expect(consoleAreaFor("/schedule/facility-bookings")?.id).toBe("bookings");
    expect(consoleAreaFor("/schedule/calendar/new")?.id).toBe("schedule");
    expect(consoleAreaFor("/people/athletes/ath_1/transfer")?.id).toBe("athletes-admin");
    expect(consoleAreaFor("/finance")).toBeNull();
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
