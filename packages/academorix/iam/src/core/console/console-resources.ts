import type { AccessMessages, ResourcePolicy } from "@academorix/iam-core/refine";
import type { AcademorixPermission } from "../permissions/permissions";
import type { AcademorixRole } from "../permissions/roles";

/*
 * The console's Refine resources → permissions. Replaces the hand-written role matrix that
 * lived in apps/academorix/console `refine/access-control.ts`; `console-resources.test.ts` pins every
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
  // M4 — enrollment & CRM (accepting a registration creates the athlete)
  registrations: {
    module: "M4",
    actions: all("registrations.review", ["create", "edit", "approve"]),
  },
  waitlist: { module: "M4", actions: all("waitlist.manage", ["create", "edit"]) },
  offers: { module: "M4", actions: all("waitlist.manage", ["create", "edit"]) },
  leads: {
    module: "M4",
    actions: { ...all("leads.manage", ["create", "edit"]), message: "leads.message" },
  },
  // M5 — scheduling: move / resize / create / cancel sessions
  events: { module: "M5", actions: all("events.manage", ["create", "edit", "delete"]) },
  // Finance › Invoices: issue (New invoice) needs finance.manage; recording / voiding gate themselves.
  invoices: { module: "M6", actions: { create: "finance.manage" } },
  refunds: { module: "M6" },
  memberships: { module: "M7" },
  "membership-plans": { module: "M7" },
  staff: { module: "M8" },
  // The staff file (Staff 360): HR documents + benefits (payroll), career entries (structure).
  "staff-records": {
    module: "M8",
    read: "payroll.view",
    readDeniedReason: "Owners, admins and finance only.",
    actions: all("payroll.manage", ["create", "edit", "delete"]),
  },
  "staff-career": { module: "M8", actions: structure(["create", "edit", "delete"]) },
  leave: { module: "M8" },
  // agent-care — messages (M10) and medical (M11); both pages also gate themselves
  messages: {
    module: "M10",
    read: "messages.send",
    readDeniedReason: "Academy staff who message families.",
  },
  medical: {
    module: "M11",
    read: "medical.status.read",
    readDeniedReason: "Medical staff, owners, admins and branch managers.",
  },
  // M9 — front desk: the visitor log + day passes (writes), reception + approvals (reads)
  visitors: { module: "M9", actions: all("visitors.manage", ["create", "edit"]) },
  // M10 — communication
  announcements: { module: "M10", actions: all("announcements.send") },
  "notification-settings": { module: "M10", actions: all("notifications.settings.edit", ["edit"]) },
  deliveries: { module: "M10", actions: all("notifications.deliveries.retry", ["retry"]) },
  // Short links + QR (row 11.7): make and revoke need `marketing.manage`, like the server.
  "short-links": { module: "M10", actions: all("marketing.manage", ["create", "edit"]) },
  // Boost (ACA-1521): making and sending a boost needs `marketing.manage`, like the server.
  boosts: { module: "M10", actions: all("marketing.manage", ["create", "edit"]) },
  competitions: { module: "M11" },
  // Development + Competition (the legacy `competitions` row above stays frozen for parity)
  "performance-tests": {
    module: "M11",
    actions: { create: "development.tests.record", approve: "development.pb.approve" },
    strictActions: ["approve"],
  },
  pathways: {
    module: "M11",
    actions: all("development.pathways.manage", ["create", "edit", "promote"]),
  },
  scouting: {
    module: "M11",
    read: "scouting.read",
    readDeniedReason: "Scouting is restricted to coaching staff with scouting access.",
    actions: all("scouting.write", ["create", "edit", "invite"]),
  },
  awards: {
    module: "M11",
    actions: {
      create: "awards.issue",
      edit: "awards.manage",
      revoke: "awards.manage",
      template: "awards.manage",
    },
  },
  goals: { module: "M11", actions: all("goals.manage", ["create", "edit"]) },
  "competition-admin": { module: "M11", actions: all("competitions.manage", ["create", "edit"]) },
  "fixture-results": { module: "M11", actions: all("competitions.results.enter", ["edit"]) },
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
  // Facilities & bookings (M11) + Academorix ID links (cross-academy, M2)
  facilities: {
    module: "M11",
    read: "facilities.view",
    readDeniedReason: "Owners, admins, branch managers, front desk and finance only.",
    actions: all("facilities.manage", ["create", "edit"]),
  },
  "facility-bookings": {
    module: "M11",
    read: "facilities.view",
    readDeniedReason: "Owners, admins, branch managers, front desk and finance only.",
    actions: all("facilities.book", ["create", "edit", "delete"]),
  },
  // Venue cameras (ACA-2830 / ACA-2832): camera health to read; pairing, cameras and recording switches to manage.
  cameras: {
    module: "M11",
    read: "cameras.view",
    readDeniedReason: "Owners, admins and branch managers only.",
    actions: all("cameras.manage", ["create", "edit", "delete"]),
  },
  "person-links": {
    module: "M2",
    read: "person_links.view",
    readDeniedReason: "Owners, admins, branch managers and front desk only.",
    actions: all("person_links.request", ["create", "edit"]),
  },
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
  // Schools that pay (ACA-783): academy-wide accounts holding a contact's personal data; the server
  // requires finance.manage at the academy root for every read and write.
  schools: {
    module: "M7",
    read: "finance.manage",
    readDeniedReason: "Owners, admins and finance only.",
    actions: all("finance.manage"),
  },
  // Finance ops — reads gated too (costs and pay aren't for every console role)
  expenses: {
    module: "M11",
    read: "expenses.view",
    readDeniedReason: "Owners, admins, branch managers and finance only.",
    actions: { create: "expenses.submit", approve: "expenses.approve", edit: "expenses.manage" },
    strictActions: ["approve"],
  },
  payroll: {
    module: "M11",
    read: "payroll.view",
    readDeniedReason: "Owners, admins and finance only.",
    actions: {
      create: "payroll.prepare",
      approve: "payroll.approve",
      edit: "payroll.manage",
      export: "payroll.export",
    },
    strictActions: ["approve"],
  },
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
