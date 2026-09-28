import type { AccessMessages, ResourcePolicy } from "../refine/access-control";
import type { AcademorixPermission } from "./permissions";
import type { AcademorixRole } from "./roles";

/*
 * The console's Refine resources → permissions. Replaces the hand-written role matrix that
 * lived in apps/console `refine/access-control.ts`; `console-resources.test.ts` pins every
 * decision that matrix made. A resource with no `actions` is read-only until its module
 * ships ("Available in M#").
 */

type Policy = ResourcePolicy<AcademorixPermission>;

const structure = (writes: readonly string[] = ["create", "edit"]): Policy["actions"] =>
  Object.fromEntries(writes.map((a) => [a, "structure.edit" as const]));
const all = (p: AcademorixPermission, writes: readonly string[] = ["create", "edit"]) =>
  Object.fromEntries(writes.map((a) => [a, p])) as Policy["actions"];

const TENANT_READ = {
  read: "settings.tenant.view",
  readDeniedReason: "Owners and admins only.",
} as const satisfies Partial<Policy>;

export const CONSOLE_RESOURCE_POLICIES: Readonly<Record<string, Policy>> = {
  // M1 — structure & seasons
  branches: { module: "M1", actions: structure() },
  regions: { module: "M1" },
  seasons: { module: "M1", actions: structure() },
  "registration-windows": { module: "M1", actions: structure() },
  "age-rules": { module: "M1", actions: structure() },
  sports: { module: "M1", actions: structure(["edit"]) },
  // M2 — athletes
  athletes: {
    module: "M2",
    actions: {
      create: "athletes.create",
      edit: "athletes.edit",
      import: "athletes.import",
      enroll: "athletes.enroll",
      status: "athletes.status",
      "override-age": "athletes.override_age",
    },
    strictActions: ["status", "override-age"],
  },
  guardians: { module: "M2", actions: all("guardians.manage", ["create", "edit", "delete"]) },
  documents: { module: "M2", actions: all("documents.manage", ["create", "edit", "verify"]) },
  transfers: {
    module: "M2",
    actions: {
      create: "transfers.request",
      approve: "transfers.approve",
      complete: "transfers.approve",
    },
    strictActions: ["approve", "complete"],
  },
  teams: { module: "M3" },
  coaches: { module: "M3" },
  trials: { module: "M3" },
  registrations: { module: "M4" },
  // M5 — scheduling: move / resize / create / cancel sessions
  events: { module: "M5", actions: all("events.manage", ["create", "edit", "delete"]) },
  invoices: { module: "M6" },
  refunds: { module: "M6" },
  memberships: { module: "M7" },
  "membership-plans": { module: "M7" },
  staff: { module: "M8" },
  leave: { module: "M8" },
  visitors: { module: "M9" },
  // M10 — communication
  announcements: { module: "M10", actions: all("announcements.send") },
  "notification-settings": { module: "M10", actions: all("notifications.settings.edit", ["edit"]) },
  deliveries: { module: "M10", actions: all("notifications.deliveries.retry", ["retry"]) },
  competitions: { module: "M11" },
  // Settings — `tenant-settings` gates the whole tenant block (reads included)
  "tenant-settings": { module: "M1", ...TENANT_READ, actions: all("settings.tenant.edit") },
  account: { module: "M1", ...TENANT_READ, actions: all("settings.tenant.edit", ["edit"]) },
  "business-entities": { module: "M6", ...TENANT_READ, actions: all("settings.tenant.edit") },
  academies: { module: "M1", ...TENANT_READ },
  "scope-settings": { module: "M1", actions: structure(["edit"]) },
  "users-access": {
    module: "M1",
    read: "iam.grants.view",
    readDeniedReason: "Owners and admins only.",
    actions: all("iam.grants.manage", ["create", "edit", "delete"]),
  },
  // Guardian safety (safeguarding cases are gated by the DSL role server-side, not here)
  "safety-settings": { module: "M11", actions: all("safety.manage", ["edit"]) },
  "safety-credentials": { module: "M11", actions: all("safety.manage") },
  "rtp-clearances": { module: "M11", actions: all("safety.manage") },
  "emergency-broadcasts": { module: "M11", actions: all("safety.manage") },
  // Commerce
  orders: { module: "M6", actions: all("orders.manage") },
  "commerce-refunds": {
    module: "M6",
    actions: { create: "refunds.request", approve: "invoices.refund" },
    strictActions: ["approve"],
  },
  returns: { module: "M6", actions: all("returns.manage", ["edit"]) },
  disputes: { module: "M6", actions: all("disputes.manage", ["edit"]) },
  cases: { module: "M6", actions: all("cases.manage") },
  wallets: { module: "M6", actions: all("wallet.adjust", ["create"]) },
  discounts: { module: "M7", actions: all("discounts.manage") },
  "payment-plans": { module: "M7", actions: all("payment_plans.manage") },
  // Website (academy public site, via Sanity through the backend)
  "site-content": { module: "M11", actions: all("site.content.edit", ["create", "edit"]) },
};

const roleName = (r: string) => r.replace(/_/g, " ");
const roleList = (roles: readonly string[]) => {
  const n = roles.map(roleName);
  return n.length > 1 ? `${n.slice(0, -1).join(", ")} or ${n[n.length - 1]}` : (n[0] ?? "");
};
const isOwnersAndAdmins = (roles: readonly string[]) =>
  roles.length === 2 && roles.includes("owner") && roles.includes("admin");

/** The console's denial copy (unchanged from the role matrix it replaces). */
export function consoleAccessMessages(
  moduleLater: (module: string) => string,
): AccessMessages<AcademorixRole> {
  return {
    signIn: "Sign in to the console.",
    notAvailable: "Not available yet.",
    moduleLater,
    readDenied: "Owners and admins only.",
    only: (roles) => `Only ${roleList(roles)} can do this.`,
    viewOnly: (roles) =>
      isOwnersAndAdmins(roles)
        ? "View only — owners and admins can make changes."
        : `View only — ${roleList(roles)} can make changes.`,
  };
}
