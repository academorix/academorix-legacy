import {
  AGE_OVERRIDE_ROLES,
  ANNOUNCE_ROLES,
  SCHEDULE_ADMIN_ROLES,
  ATHLETE_STATUS_ROLES,
  ATHLETE_WRITE_ROLES,
  SAFETY_ADMIN_ROLES,
  STRUCTURE_ADMIN_ROLES,
  TRANSFER_APPROVER_ROLES,
  TRANSFER_REQUEST_ROLES,
} from "@academorix/api";
import { COMMERCE_PERMISSIONS, type CommercePermission, type Me, type Role } from "@academorix/domain";
import type { AccessControlProvider, CanParams, CanReturnType } from "@refinedev/core";

import { availableIn, type ModuleId } from "../nav";

/*
 * The console's `can()` — derived from the session's `consoleRole` (and, as scoped
 * grants arrive, `Me.grants`). It only mirrors what the server enforces so buttons can
 * gate themselves; every write is still authorised by the API (`permission_denied`).
 *
 * Reads: any console role. Writes: per resource below. A resource whose write API
 * hasn't shipped answers `can: false` with "Available in M#".
 */

type Action = "list" | "show" | "create" | "edit" | "delete" | "export" | (string & {});

interface Policy {
  module: ModuleId;
  /** Roles that may write today; omitted = the write API isn't here yet. */
  writers?: readonly Role[];
  /** Actions that exist for this resource (default create/edit). */
  writes?: readonly Action[];
  /** Per-action writers where one action has its own role list (M2: status, approve, …). */
  writersFor?: Readonly<Partial<Record<Action, readonly Role[]>>>;
}

const STRUCTURE: readonly Role[] = STRUCTURE_ADMIN_ROLES;
const commerceRoles = (p: CommercePermission): readonly Role[] =>
  COMMERCE_PERMISSIONS[p] as readonly Role[];

const POLICIES: Readonly<Record<string, Policy>> = {
  branches: { module: "M1", writers: STRUCTURE },
  regions: { module: "M1" },
  seasons: { module: "M1", writers: STRUCTURE },
  "registration-windows": { module: "M1", writers: STRUCTURE },
  "age-rules": { module: "M1", writers: STRUCTURE },
  sports: { module: "M1", writers: STRUCTURE, writes: ["edit"] },
  // M2 — the role matrix in TASKS.md "M2 — console integration".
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
  registrations: { module: "M4" },
  // Scheduling: move / resize / create / cancel sessions.
  events: { module: "M5", writers: SCHEDULE_ADMIN_ROLES, writes: ["create", "edit", "delete"] },
  invoices: { module: "M6" },
  refunds: { module: "M6" },
  memberships: { module: "M7" },
  "membership-plans": { module: "M7" },
  staff: { module: "M8" },
  leave: { module: "M8" },
  visitors: { module: "M9" },
  announcements: { module: "M10", writers: ANNOUNCE_ROLES },
  // Notification center: academy defaults (Settings → Notifications) and delivery retries.
  "notification-settings": { module: "M10", writers: ANNOUNCE_ROLES, writes: ["edit"] },
  deliveries: { module: "M10", writers: ANNOUNCE_ROLES, writes: ["retry"] },
  competitions: { module: "M11" },
  // Settings. `tenant-settings` gates the whole tenant block (reads included).
  "tenant-settings": { module: "M1", writers: STRUCTURE },
  account: { module: "M1", writers: STRUCTURE, writes: ["edit"] },
  "business-entities": { module: "M6", writers: STRUCTURE },
  academies: { module: "M1" },
  "scope-settings": { module: "M1", writers: STRUCTURE, writes: ["edit"] },
  // Guardian safety — owners, admins and branch managers (the server re-checks; safeguarding
  // cases are gated by the DSL rota server-side, not here).
  "safety-settings": { module: "M11", writers: SAFETY_ADMIN_ROLES, writes: ["edit"] },
  "safety-credentials": { module: "M11", writers: SAFETY_ADMIN_ROLES },
  "rtp-clearances": { module: "M11", writers: SAFETY_ADMIN_ROLES },
  "emergency-broadcasts": { module: "M11", writers: SAFETY_ADMIN_ROLES },
  // Commerce — mirrors COMMERCE_PERMISSIONS (the server re-checks every write).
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

/** Resources whose reads are restricted too (not just writes). */
const PRIVATE_READS = new Set(["tenant-settings", "account", "business-entities", "academies"]);

const READS: readonly Action[] = ["list", "show", "export"];

const roleName = (r: Role) => r.replace(/_/g, " ");
const roleList = (roles: readonly Role[]) => {
  const n = roles.map(roleName);
  return n.length > 1 ? `${n.slice(0, -1).join(", ")} or ${n[n.length - 1]}` : (n[0] ?? "");
};

export function policyFor(resource: string | undefined): Policy | undefined {
  return resource ? POLICIES[resource] : undefined;
}

export function decide(
  me: Pick<Me, "consoleRole"> | null,
  { resource, action }: CanParams,
): CanReturnType {
  const role = me?.consoleRole;
  if (!role) return { can: false, reason: "Sign in to the console." };
  const p = policyFor(resource);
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

export function createAccessControlProvider(getMe: () => Me | null): AccessControlProvider {
  return {
    can: async (params) => decide(getMe(), params),
    options: { buttons: { enableAccessControl: true, hideIfUnauthorized: false } },
  };
}
