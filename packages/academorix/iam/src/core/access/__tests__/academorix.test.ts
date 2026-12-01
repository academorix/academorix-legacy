import { COMMERCE_PERMISSIONS, type CommercePermission, type Me } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  academorixIam,
  ACADEMORIX_PERMISSIONS,
  ACADEMORIX_ROLES,
  check,
  consoleRolesWith,
  explain,
  fromDomainRole,
  grantsFromMe,
  resolvePermissions,
  roleCan,
  STAFF_MODE_ROLE_KEYS,
  roleMayHave,
  subjectFromMe,
  tenancyPermissionCheck,
  type AcademorixGrant,
  type AcademorixSubject,
} from "../academy";
import {
  AUTHORITY_PERMISSIONS,
  AUTHORITY_ROLE_PERMISSIONS,
  isAuthorityOnlyPermission,
} from "../../permissions/oversight";

const NOW = new Date("2026-09-28T09:00:00Z");

describe("the Academorix catalog and roles", () => {
  it("staff mode roles are console roles, never coach / dsl / viewer (spec 054 D1)", () => {
    expect([...STAFF_MODE_ROLE_KEYS]).toEqual([
      "owner",
      "admin",
      "branch_manager",
      "front_desk",
      "finance",
      "medical",
    ]);
    for (const key of ["coach", "head_coach", "dsl", "viewer"])
      expect(STAFF_MODE_ROLE_KEYS).not.toContain(key);
  });

  it("every permission is held by at least one role (authority-only keys by an authority role)", () => {
    const orphans = ACADEMORIX_PERMISSIONS.keys.filter((p) =>
      isAuthorityOnlyPermission(p)
        ? !Object.values(AUTHORITY_ROLE_PERMISSIONS).some((bundle) => bundle?.includes(p))
        : academorixIam.rolesWith(p, { includeConditional: true }).length === 0,
    );
    expect(orphans).toEqual([]);
  });

  it("no academy role holds an authority-only key, not even owner or admin through '*'", () => {
    for (const p of AUTHORITY_PERMISSIONS)
      expect(academorixIam.rolesWith(p, { includeConditional: true })).toEqual([]);
  });

  it("owner and admin never reach restricted data through '*'", () => {
    for (const role of ["owner", "admin"] as const) {
      expect(roleCan(role, "safeguarding.cases.read")).toBe(false);
      expect(roleCan(role, "safeguarding.cases.manage")).toBe(false);
      expect(roleCan(role, "medical.card.read")).toBe(false);
    }
    expect(academorixIam.rolesWith("safeguarding.cases.read")).toEqual(["dsl"]);
  });

  it("only owner and admin approve staff official photos; custom roles may add it", () => {
    expect(ACADEMORIX_PERMISSIONS.info("staff.photos.review").restricted).toBeFalsy();
    for (const role of ["owner", "admin"] as const)
      expect(roleCan(role, "staff.photos.review")).toBe(true);
    for (const role of ["coach", "head_coach", "front_desk", "guardian", "athlete"] as const)
      expect(roleCan(role, "staff.photos.review")).toBe(false);
    expect(academorixIam.rolesWith("staff.photos.review", { includeConditional: true })).toEqual([
      "owner",
      "admin",
    ]);
  });

  it("only owner and admin set the SMS provider credentials; branch managers keep notification defaults (ACA-2676)", () => {
    expect(ACADEMORIX_PERMISSIONS.info("notifications.providers.manage").restricted).toBeFalsy();
    expect(
      academorixIam.rolesWith("notifications.providers.manage", { includeConditional: true }),
    ).toEqual(["owner", "admin"]);
    expect(roleCan("branch_manager", "notifications.settings.edit")).toBe(true);
    expect(roleCan("branch_manager", "notifications.deliveries.retry")).toBe(true);
    expect(roleCan("branch_manager", "notifications.providers.manage")).toBe(false);
  });

  it("only owner and admin manage the media library (ACA-893)", () => {
    expect(ACADEMORIX_PERMISSIONS.info("media.manage").restricted).toBeFalsy();
    expect(academorixIam.rolesWith("media.manage", { includeConditional: true })).toEqual([
      "owner",
      "admin",
    ]);
  });

  it("only owner and admin may share a community post outside the academy (CD-22)", () => {
    expect(ACADEMORIX_PERMISSIONS.info("community.publish_external").restricted).toBe(true);
    expect(
      academorixIam.rolesWith("community.publish_external", { includeConditional: true }),
    ).toEqual(["owner", "admin"]);
  });

  it("only coaches watch a camera live, on their own teams; never owner / admin through '*' or a family (ACA-2833)", () => {
    expect(ACADEMORIX_PERMISSIONS.info("cameras.live.view").restricted).toBe(true);
    expect(academorixIam.rolesWith("cameras.live.view")).toEqual([]);
    expect(
      academorixIam.rolesWith("cameras.live.view", { includeConditional: true }).sort(),
    ).toEqual(["coach", "head_coach"]);
    for (const role of [
      "owner",
      "admin",
      "branch_manager",
      "front_desk",
      "finance",
      "dsl",
      "guardian",
      "athlete",
      "medical",
      "viewer",
    ]) {
      expect([role, roleCan(role, "cameras.live.view")]).toEqual([role, false]);
      expect([role, roleMayHave(role, "cameras.live.view")]).toEqual([role, false]);
    }
  });

  it("admin is everything except billing and ownership", () => {
    const owner = [...ACADEMORIX_ROLES.owner.grants.keys()];
    const admin = [...ACADEMORIX_ROLES.admin.grants.keys()];
    expect(owner.filter((p) => !admin.includes(p))).toEqual([
      "settings.billing.manage",
      "settings.ownership.transfer",
    ]);
  });

  // The role constants @academorix/api exported before iam — now derived from these answers.
  it.each([
    // + medical (agent-care, M11): medical staff use the console's Medical page.
    [
      "console.access",
      ["owner", "admin", "branch_manager", "front_desk", "finance", "coach", "medical"],
    ], // CONSOLE_ROLES
    ["structure.edit", ["owner", "admin"]], // STRUCTURE_ADMIN_ROLES
    ["athletes.create", ["owner", "admin", "front_desk"]], // ATHLETE_WRITE_ROLES
    ["athletes.edit", ["owner", "admin", "front_desk"]],
    ["households.view", ["owner", "admin", "branch_manager", "front_desk"]], // Families (2026-10-18)
    ["athletes.status", ["owner", "admin", "branch_manager"]], // ATHLETE_STATUS_ROLES
    ["transfers.request", ["owner", "admin", "branch_manager", "front_desk"]], // TRANSFER_REQUEST_ROLES
    ["transfers.approve", ["owner", "admin", "branch_manager"]], // TRANSFER_APPROVER_ROLES
    ["athletes.override_age", ["owner", "admin"]], // AGE_OVERRIDE_ROLES
    ["events.manage", ["owner", "admin", "branch_manager"]], // SCHEDULE_ADMIN_ROLES
    ["announcements.send", ["owner", "admin", "branch_manager"]], // ANNOUNCE_ROLES
    ["safety.manage", ["owner", "admin", "branch_manager"]], // SAFETY_ADMIN_ROLES
    ["wearables.epts.fetch", ["owner", "admin"]], // EPTS_ADMIN_ROLES (wearables fixture)
    ["studio.academy.edit", ["owner", "admin"]], // studio isAdmin
    ["structure.view", ["owner", "admin", "branch_manager"]], // console consoleCan table
    ["teams.create", ["owner", "admin", "branch_manager"]],
    ["finance.manage", ["owner", "admin", "finance"]],
    ["site.content.edit", ["owner", "admin"]],
  ] as const)("%s → %j", (permission, roles) => {
    expect(consoleRolesWith(permission)).toEqual(roles);
  });

  it("matches COMMERCE_PERMISSIONS for every commerce key", () => {
    for (const [p, roles] of Object.entries(COMMERCE_PERMISSIONS) as [
      CommercePermission,
      readonly string[],
    ][])
      expect([p, consoleRolesWith(p)]).toEqual([p, roles]);
  });

  it("lets the head coach, not a coach, correct a submitted register (spec 058 §10)", () => {
    expect(roleMayHave("head_coach", "attendance.correct")).toBe(true);
    expect(roleMayHave("coach", "attendance.correct")).toBe(false);
    expect(roleMayHave("coach", "attendance.take")).toBe(true);
    expect(consoleRolesWith("attendance.correct")).toEqual(["owner", "admin"]);
  });

  it("maps domain roles (parent_guardian → guardian)", () => {
    expect(fromDomainRole("parent_guardian")).toBe("guardian");
    expect(fromDomainRole("front_desk")).toBe("front_desk");
    expect(fromDomainRole("nobody")).toBeNull();
    expect(roleCan("parent_guardian", "safeguarding.concern.raise")).toBe(true);
  });
});

describe("conditions on Academorix objects", () => {
  const coach: AcademorixSubject = { id: "usr_omar", teamIds: ["team_u12"] };
  const guardian: AcademorixSubject = { id: "usr_khalid", childIds: ["ath_sara"] };
  const athlete: AcademorixSubject = { id: "usr_yousef", athleteId: "ath_yousef" };
  const grants: AcademorixGrant[] = [
    { id: "c", subjectId: "usr_omar", role: "coach", scopePath: "elite.fc.jbr.u12" },
    { id: "g", subjectId: "usr_khalid", role: "guardian", scopePath: "elite" },
    { id: "a", subjectId: "usr_yousef", role: "athlete", scopePath: "elite.fc.jbr.u12" },
    { id: "d", subjectId: "usr_reem", role: "dsl", scopePath: "elite" },
  ];
  const sara = {
    type: "athlete",
    id: "ath_sara",
    scopePath: "elite.fc.jbr.u12",
    ownerIds: ["ath_sara", "team_u12"],
  };
  const other = {
    type: "athlete",
    id: "ath_ali",
    scopePath: "elite.fc.jbr.u12",
    ownerIds: ["ath_ali", "team_u14"],
  };

  it("a coach takes attendance for their own team only", () => {
    const session = {
      type: "event",
      id: "evt_1",
      scopePath: "elite.fc.jbr.u12",
      ownerIds: ["team_u12"],
    };
    expect(check(grants, coach, "attendance.take", session, { now: NOW })).toBe(true);
    expect(
      check(grants, coach, "attendance.take", { ...session, ownerIds: ["team_u14"] }, { now: NOW }),
    ).toBe(false);
    expect(check(grants, coach, "events.manage", session, { now: NOW })).toBe(false);
  });

  it("a guardian sees and pays for their own children only", () => {
    expect(check(grants, guardian, "athletes.view", sara, { now: NOW })).toBe(true);
    expect(check(grants, guardian, "athletes.view", other, { now: NOW })).toBe(false);
    const invoice = { type: "invoice", id: "inv_1", scopePath: "elite", ownerIds: ["ath_sara"] };
    expect(check(grants, guardian, "invoices.pay", invoice, { now: NOW })).toBe(true);
    expect(explain(grants, guardian, "athletes.view", other, { now: NOW }).summary).toBe(
      "Denied: Guardian allows this only for their own children.",
    );
  });

  it("an athlete sees themselves only", () => {
    const me = {
      type: "athlete",
      id: "ath_yousef",
      scopePath: "elite.fc.jbr.u12",
      ownerIds: ["ath_yousef"],
    };
    expect(check(grants, athlete, "athletes.view", me, { now: NOW })).toBe(true);
    expect(check(grants, athlete, "athletes.view", sara, { now: NOW })).toBe(false);
  });

  it("only the DSL reads safeguarding cases", () => {
    const kase = { type: "case", id: "sgc_1", scopePath: "elite.fc", ownerIds: [] };
    expect(check(grants, { id: "usr_reem" }, "safeguarding.cases.read", kase, { now: NOW })).toBe(
      true,
    );
    const owner: AcademorixGrant[] = [
      { id: "o", subjectId: "usr_x", role: "owner", scopePath: "elite" },
    ];
    expect(check(owner, { id: "usr_x" }, "safeguarding.cases.read", kase, { now: NOW })).toBe(
      false,
    );
  });

  it("a time-boxed grant (cover coach) lapses at expiry", () => {
    const cover: AcademorixGrant[] = [
      {
        id: "t",
        subjectId: "usr_omar",
        role: "coach",
        scopePath: "elite.fc.jbr.u14",
        expiresAt: "2026-09-30T00:00:00Z",
      },
    ];
    const u14 = { ...other, scopePath: "elite.fc.jbr.u14" };
    const coverCoach = { ...coach, teamIds: ["team_u14"] };
    expect(check(cover, coverCoach, "athletes.view", u14, { now: NOW })).toBe(true);
    expect(check(cover, coverCoach, "athletes.view", u14, { now: new Date("2026-10-01") })).toBe(
      false,
    );
  });

  it("resolvePermissions at a branch covers its teams but not other branches", () => {
    const bm: AcademorixGrant[] = [
      { id: "b", subjectId: "usr_bm", role: "branch_manager", scopePath: "elite.fc.jbr" },
    ];
    expect(resolvePermissions(bm, "elite.fc.jbr.u12", { now: NOW }).has("events.manage")).toBe(
      true,
    );
    expect(resolvePermissions(bm, "elite.fc.marina", { now: NOW }).has("events.manage")).toBe(
      false,
    );
    expect(resolvePermissions(bm, "elite.fc", { now: NOW }).has("events.manage")).toBe(false);
  });
});

describe("session glue", () => {
  const me = {
    user: { id: "usr_reem" },
    grants: [
      { role: "head_coach", scopePath: "elite.fc.jbr.u12", expiresAt: null },
      { role: "parent_guardian", scopePath: "elite", expiresAt: null },
    ],
    consoleRole: "owner",
    athleteId: null,
  } as unknown as Me;

  it("grantsFromMe maps roles and adds the console role tenant-wide", () => {
    expect(grantsFromMe(me).map((g) => [g.role, g.scopePath])).toEqual([
      ["head_coach", "elite.fc.jbr.u12"],
      ["guardian", "elite"],
      ["owner", "elite"],
    ]);
    expect(grantsFromMe(null)).toEqual([]);
  });

  it("tenancyPermissionCheck answers at a scope, or anywhere for 'All'", () => {
    const desk = { ...me, grants: [], consoleRole: "front_desk" } as unknown as Me;
    const can = tenancyPermissionCheck(() => ({
      grants: grantsFromMe(desk),
      subject: subjectFromMe(desk),
      now: NOW,
    }));
    expect(can("athletes.create", null)).toBe(true);
    expect(can("structure.edit", null)).toBe(false);
    expect(can("athletes.create", { path: "root.branch" })).toBe(true);
    expect(can("not.a_permission", null)).toBe(false);
    expect(tenancyPermissionCheck(() => null)("athletes.create", null)).toBe(false);
  });
});
