import { consoleRolesWith, createConsoleAccessControl } from "../academy";
import {
  COMMERCE_PERMISSIONS,
  type CommercePermission,
  type Me,
  type Role,
} from "@academorix/domain";
import { describe, expect, it } from "vitest";

/*
 * Parity: the console's Refine access control, rebuilt on iam, answers exactly what the
 * hand-written role matrix in apps/academorix/console `refine/access-control.ts` answered — same
 * `can`, same reason — for every resource × action × console role.
 *
 * LEGACY below is a frozen copy of that matrix and its `decide()` (role constants inlined
 * from @academorix/api as they stood when iam replaced them). Don't edit it to make a test
 * pass: a difference is a behaviour change and needs a decision.
 */

// --- the frozen oracle -----------------------------------------------------------------------
const STRUCTURE_ADMIN_ROLES: readonly Role[] = ["owner", "admin"];
const ATHLETE_WRITE_ROLES: readonly Role[] = ["owner", "admin", "front_desk"];
const ATHLETE_STATUS_ROLES: readonly Role[] = ["owner", "admin", "branch_manager"];
const TRANSFER_REQUEST_ROLES: readonly Role[] = ["owner", "admin", "branch_manager", "front_desk"];
const TRANSFER_APPROVER_ROLES: readonly Role[] = ["owner", "admin", "branch_manager"];
const AGE_OVERRIDE_ROLES: readonly Role[] = ["owner", "admin"];
const SCHEDULE_ADMIN_ROLES: readonly Role[] = ["owner", "admin", "branch_manager"];
const ANNOUNCE_ROLES: readonly Role[] = ["owner", "admin", "branch_manager"];
const SAFETY_ADMIN_ROLES: readonly Role[] = ["owner", "admin", "branch_manager"];

type Action = string;
interface LegacyPolicy {
  module: string;
  writers?: readonly Role[];
  writes?: readonly Action[];
  writersFor?: Readonly<Partial<Record<Action, readonly Role[]>>>;
}
const STRUCTURE = STRUCTURE_ADMIN_ROLES;
const commerceRoles = (p: CommercePermission): readonly Role[] =>
  COMMERCE_PERMISSIONS[p] as readonly Role[];

const LEGACY: Readonly<Record<string, LegacyPolicy>> = {
  branches: { module: "M1", writers: STRUCTURE },
  regions: { module: "M1" },
  seasons: { module: "M1", writers: STRUCTURE },
  "registration-windows": { module: "M1", writers: STRUCTURE },
  "age-rules": { module: "M1", writers: STRUCTURE },
  sports: { module: "M1", writers: STRUCTURE, writes: ["edit"] },
  athletes: {
    module: "M2",
    writers: ATHLETE_WRITE_ROLES,
    writes: ["create", "edit", "import", "enroll", "status", "override-age"],
    writersFor: { status: ATHLETE_STATUS_ROLES, "override-age": AGE_OVERRIDE_ROLES },
  },
  guardians: { module: "M2", writers: ATHLETE_WRITE_ROLES, writes: ["create", "edit", "delete"] },
  documents: { module: "M2", writers: ATHLETE_WRITE_ROLES, writes: ["create", "edit", "verify"] },
  transfers: {
    module: "M2",
    writers: TRANSFER_REQUEST_ROLES,
    writes: ["create", "approve", "complete"],
    writersFor: { approve: TRANSFER_APPROVER_ROLES, complete: TRANSFER_APPROVER_ROLES },
  },
  teams: { module: "M3" },
  coaches: { module: "M3" },
  trials: { module: "M3" },
  // M4 shipped (agent-enrollment-crm, 2026-09-28): the owner decided registrations are
  // reviewed by the roles that may create athletes, since accepting one creates the athlete.
  registrations: {
    module: "M4",
    writers: ATHLETE_WRITE_ROLES,
    writes: ["create", "edit", "approve"],
  },
  events: { module: "M5", writers: SCHEDULE_ADMIN_ROLES, writes: ["create", "edit", "delete"] },
  invoices: {
    module: "M6",
    writers: consoleRolesWith("finance.manage") as readonly Role[],
    writes: ["create"],
  },
  refunds: { module: "M6" },
  memberships: { module: "M7" },
  "membership-plans": { module: "M7" },
  staff: { module: "M8" },
  leave: { module: "M8" },
  // M9 shipped (agent-front-desk, 2026-09-28): visitors + day passes are written by the
  // roles holding `visitors.manage` (owner, admin, branch manager, front desk).
  visitors: { module: "M9", writers: ["owner", "admin", "branch_manager", "front_desk"] },
  announcements: { module: "M10", writers: ANNOUNCE_ROLES },
  "notification-settings": { module: "M10", writers: ANNOUNCE_ROLES, writes: ["edit"] },
  deliveries: { module: "M10", writers: ANNOUNCE_ROLES, writes: ["retry"] },
  competitions: { module: "M11" },
  "tenant-settings": { module: "M1", writers: STRUCTURE },
  account: { module: "M1", writers: STRUCTURE, writes: ["edit"] },
  "business-entities": { module: "M6", writers: STRUCTURE },
  academies: { module: "M1" },
  "scope-settings": { module: "M1", writers: STRUCTURE, writes: ["edit"] },
  "safety-settings": { module: "M11", writers: SAFETY_ADMIN_ROLES, writes: ["edit"] },
  "safety-credentials": { module: "M11", writers: SAFETY_ADMIN_ROLES },
  "rtp-clearances": { module: "M11", writers: SAFETY_ADMIN_ROLES },
  "emergency-broadcasts": { module: "M11", writers: SAFETY_ADMIN_ROLES },
  orders: { module: "M6", writers: commerceRoles("orders.manage"), writes: ["create", "edit"] },
  "commerce-refunds": {
    module: "M6",
    writers: commerceRoles("refunds.request"),
    writes: ["create", "approve"],
    writersFor: { approve: commerceRoles("invoices.refund") },
  },
  returns: { module: "M6", writers: commerceRoles("returns.manage"), writes: ["edit"] },
  disputes: { module: "M6", writers: commerceRoles("disputes.manage"), writes: ["edit"] },
  cases: { module: "M6", writers: commerceRoles("cases.manage") },
  wallets: { module: "M6", writers: commerceRoles("wallet.adjust"), writes: ["create"] },
  discounts: { module: "M7", writers: commerceRoles("discounts.manage") },
  "payment-plans": { module: "M7", writers: commerceRoles("payment_plans.manage") },
};
const PRIVATE_READS = new Set(["tenant-settings", "account", "business-entities", "academies"]);
const READS: readonly Action[] = ["list", "show", "export"];
const availableIn = (m: string) => `Available in ${m === "M11" ? "M11+" : m}`;
const roleName = (r: Role) => r.replace(/_/g, " ");
const roleList = (roles: readonly Role[]) => {
  const n = roles.map(roleName);
  return n.length > 1 ? `${n.slice(0, -1).join(", ")} or ${n[n.length - 1]}` : (n[0] ?? "");
};

function legacyDecide(role: Role | null, resource: string | undefined, action: Action) {
  if (!role) return { can: false, reason: "Sign in to the console." };
  const p = resource ? LEGACY[resource] : undefined;
  if (READS.includes(action)) {
    if (resource && PRIVATE_READS.has(resource) && !STRUCTURE.includes(role))
      return { can: false, reason: "Owners and admins only." };
    return { can: true };
  }
  if (!p) return { can: false, reason: "Not available yet." };
  const writes = p.writes ?? ["create", "edit"];
  if (!p.writers || !writes.includes(action)) return { can: false, reason: availableIn(p.module) };
  const perAction = p.writersFor?.[action];
  if (perAction)
    return perAction.includes(role)
      ? { can: true }
      : { can: false, reason: `Only ${roleList(perAction)} can do this.` };
  if (!p.writers.includes(role))
    return {
      can: false,
      reason:
        p.writers === STRUCTURE
          ? "View only — owners and admins can make changes."
          : `View only — ${roleList(p.writers)} can make changes.`,
    };
  return { can: true };
}

// --- the new provider ---------------------------------------------------------------------------
const meFor = (role: Role | null): Me | null =>
  role === null
    ? null
    : ({
        user: { id: "usr_test" },
        grants: [{ role, scopePath: "elite", expiresAt: null }],
        consoleRole: role,
        athleteId: null,
      } as unknown as Me);

const ROLES: readonly (Role | null)[] = [
  null,
  "owner",
  "admin",
  "branch_manager",
  "front_desk",
  "finance",
];
const ACTIONS = [
  "list",
  "show",
  "export",
  "create",
  "edit",
  "delete",
  "import",
  "enroll",
  "status",
  "override-age",
  "verify",
  "approve",
  "complete",
  "retry",
  "clone",
];
const RESOURCES = [...Object.keys(LEGACY), "unknown-resource", undefined];

describe("console access control parity with the legacy role matrix", () => {
  for (const role of ROLES) {
    it(`matches every decision for ${role ?? "signed out"}`, () => {
      let me = meFor(role);
      const ac = createConsoleAccessControl({ getMe: () => me, moduleLater: availableIn });
      const diffs: string[] = [];
      for (const resource of RESOURCES)
        for (const action of ACTIONS) {
          const want = legacyDecide(role, resource, action);
          const got = ac.decide(resource === undefined ? { action } : { resource, action });
          if (JSON.stringify(got) !== JSON.stringify(want))
            diffs.push(
              `${resource}/${action}: want ${JSON.stringify(want)} got ${JSON.stringify(got)}`,
            );
        }
      expect(diffs).toEqual([]);
      me = null;
      expect(ac.decide({ resource: "athletes", action: "list" })).toEqual({
        can: false,
        reason: "Sign in to the console.",
      });
    });
  }

  it("answers through the async Refine `can` too", async () => {
    const ac = createConsoleAccessControl({
      getMe: () => meFor("finance"),
      moduleLater: availableIn,
    });
    await expect(ac.can({ resource: "wallets", action: "create" })).resolves.toEqual({ can: true });
    expect(ac.options.buttons).toEqual({ enableAccessControl: true, hideIfUnauthorized: false });
  });
});

describe("console access control beyond the legacy matrix", () => {
  it("gates Users & access to owners and admins", () => {
    const owner = createConsoleAccessControl({
      getMe: () => meFor("owner"),
      moduleLater: availableIn,
    });
    const desk = createConsoleAccessControl({
      getMe: () => meFor("front_desk"),
      moduleLater: availableIn,
    });
    expect(owner.decide({ resource: "users-access", action: "create" })).toEqual({ can: true });
    expect(desk.decide({ resource: "users-access", action: "list" })).toEqual({
      can: false,
      reason: "Owners and admins only.",
    });
  });

  it("gates making short links on marketing.manage (row 11.7)", () => {
    const decide = (role: Role) =>
      createConsoleAccessControl({ getMe: () => meFor(role), moduleLater: availableIn }).decide({
        resource: "short-links",
        action: "create",
      });
    expect(decide("owner")).toEqual({ can: true });
    expect(decide("front_desk").can).toBe(false);
  });

  it("gates making a boost on marketing.manage (ACA-1521)", () => {
    const decide = (role: Role) =>
      createConsoleAccessControl({ getMe: () => meFor(role), moduleLater: availableIn }).decide({
        resource: "boosts",
        action: "create",
      });
    expect(decide("owner")).toEqual({ can: true });
    expect(decide("front_desk").can).toBe(false);
  });

  it("honours an active scope: a branch grant doesn't reach a sibling branch", () => {
    const me = {
      user: { id: "usr_bm" },
      grants: [{ role: "branch_manager", scopePath: "elite.aq.north", expiresAt: null }],
      consoleRole: "branch_manager",
    } as unknown as Me;
    let scope: string | null = "elite.aq.north.u12";
    const ac = createConsoleAccessControl({
      getMe: () => me,
      moduleLater: availableIn,
      getScopePath: () => scope,
    });
    expect(ac.decide({ resource: "events", action: "create" })).toEqual({ can: true });
    scope = "elite.aq.south";
    expect(ac.decide({ resource: "events", action: "create" }).can).toBe(false);
    scope = null;
    expect(ac.decide({ resource: "events", action: "create" })).toEqual({ can: true });
  });

  it("drops an expired console grant", () => {
    const me = {
      user: { id: "usr_x" },
      grants: [{ role: "admin", scopePath: "elite", expiresAt: "2026-01-01T00:00:00Z" }],
      consoleRole: "admin",
    } as unknown as Me;
    const ac = createConsoleAccessControl({
      getMe: () => me,
      moduleLater: availableIn,
      now: () => new Date("2026-09-28T00:00:00Z"),
    });
    expect(ac.decide({ resource: "branches", action: "list" })).toEqual({
      can: false,
      reason: "Sign in to the console.",
    });
  });
});
