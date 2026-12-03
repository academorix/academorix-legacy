import { isOrgAction } from "@academorix/domain";
import type { ActionRisk, OrgAction } from "@academorix/domain";

import type { AcademorixPermission } from "./permissions";

/*
 * The risk level of every permission key (platform foundations F5, ADR 0054). A side table, so the
 * catalogue in permissions.ts is not edited by this work and a key another branch adds shows up as
 * one report-only finding ("permission-without-risk"), not as a broken merge.
 *
 * Levels (`RISK_MEANING` in @academorix/domain): L0 own or non-personal reads; L1 other people's
 * ordinary data or a small self-service write; L2 an ordinary write that can be undone; L3 money,
 * access, mass messages, exports, outside publishing, hard to undo; L4 special category, ownership,
 * revealing masked data. Every `restricted` key is L4.
 *
 * Read by packages/academorix/cli/src/core/scripts/api/action-catalogue.script.mjs as text (`"key": "Ln"` pairs): keep one pair per line.
 * Nothing reads it at run time until the owner accepts the policy (owner item O3).
 */
export const PERMISSION_RISK = {
  // --- console + tenant
  "console.access": "L0",
  "console.workspace": "L1",
  "structure.view": "L0",
  "structure.edit": "L2",
  "settings.tenant.view": "L0",
  "settings.tenant.edit": "L3",
  "settings.billing.manage": "L3",
  "settings.ownership.transfer": "L4",
  "notifications.providers.manage": "L3",
  "iam.grants.view": "L1",
  "iam.grants.manage": "L3",
  "audit.view": "L1",
  "workflows.view": "L0",
  "workflows.manage": "L2",
  "audit.reveal_pii": "L4",
  "audit.reveal_special": "L4",
  // --- people
  "athletes.view": "L1",
  "athletes.create": "L2",
  "athletes.edit": "L2",
  "athletes.import": "L3",
  "athletes.enroll": "L2",
  "athletes.status": "L2",
  "athletes.override_age": "L2",
  "guardians.manage": "L2",
  "households.view": "L1",
  "documents.manage": "L2",
  "documents.upload": "L2",
  "documents.templates.manage": "L2",
  "documents.signatures.send": "L2",
  "documents.sign": "L3",
  "transfers.request": "L2",
  "transfers.approve": "L3",
  "leads.manage": "L2",
  "leads.message": "L2",
  "registrations.review": "L2",
  "waitlist.manage": "L2",
  "registrations.submit": "L1",
  "offers.respond": "L2",
  "teams.view": "L0",
  "teams.create": "L2",
  // --- sessions and attendance
  "events.manage": "L2",
  "events.cancel": "L2",
  "attendance.view": "L1",
  "attendance.take": "L2",
  "attendance.correct": "L2",
  "rsvp.chase": "L2",
  "rsvp.respond": "L1",
  // --- messages, notifications, marketing, community
  "announcements.send": "L3",
  "notifications.settings.edit": "L2",
  "notifications.deliveries.retry": "L2",
  "marketing.view": "L1",
  "marketing.manage": "L3",
  "marketing.approve": "L3",
  "messages.send": "L2",
  "messages.broadcast": "L3",
  "messages.reply": "L2",
  "messages.oversee": "L4",
  "community.view": "L0",
  "community.participate": "L1",
  "community.post": "L2",
  "community.live": "L3",
  "community.moderate": "L2",
  "community.oversee": "L4",
  "community.publish_external": "L4",
  // ACA-893: a take-down hides at once and deletes after the retention window (hard to undo).
  "media.manage": "L3",
  // Showcase (spec 059): a draft is cheap; publishing a child's likeness is the risky step.
  "showcase.edit": "L2",
  "showcase.publish": "L4",
  // --- care
  "safety.manage": "L3",
  "medical.card.read": "L4",
  "medical.status.read": "L1",
  "medical.profile.read": "L4",
  "medical.profile.edit": "L4",
  "medical.clearance.manage": "L4",
  "pickup.manage": "L4",
  "pickup.release": "L3",
  "safeguarding.concern.raise": "L2",
  "safeguarding.cases.read": "L4",
  "safeguarding.cases.manage": "L4",
  // --- money
  "orders.manage": "L3",
  "refunds.request": "L2",
  "invoices.refund": "L3",
  "invoices.pay": "L3",
  "wallet.adjust": "L3",
  "payments.record_desk": "L3",
  "returns.manage": "L3",
  "disputes.manage": "L3",
  "cases.manage": "L2",
  "discounts.manage": "L3",
  "payment_plans.manage": "L3",
  "tax.manage": "L3",
  "finance.manage": "L3",
  "pricing.manage": "L3",
  "entitlements.view": "L1",
  "entitlements.adjust": "L3",
  "entitlements.exception": "L3",
  "extras.decide": "L3",
  "expenses.view": "L1",
  "expenses.submit": "L2",
  "expenses.approve": "L3",
  "expenses.approve_large": "L3",
  "expenses.pay": "L3",
  "expenses.manage": "L2",
  "payroll.view": "L3",
  "payroll.prepare": "L3",
  "payroll.approve": "L3",
  "payroll.export": "L4",
  "payroll.manage": "L4",
  // --- coaching
  "studio.use": "L1",
  "studio.team.edit": "L2",
  "studio.academy.edit": "L2",
  "playercard.assess": "L2",
  "wearables.view": "L1",
  "wearables.connect": "L3",
  "wearables.epts.fetch": "L2",
  "wearables.suggestions.approve": "L2",
  "development.tests.record": "L2",
  "development.pb.approve": "L2",
  "development.pathways.manage": "L2",
  "scouting.read": "L1",
  "scouting.write": "L2",
  "scouting.panel": "L2",
  "awards.issue": "L2",
  "awards.manage": "L2",
  "goals.view": "L1",
  "goals.propose": "L1",
  "goals.manage": "L2",
  "goals.settings": "L2",
  "competitions.manage": "L2",
  "competitions.results.enter": "L2",
  "competitions.match.score": "L2",
  // --- front desk, venue, staff
  "reception.use": "L1",
  "reception.checkin": "L2",
  "visitors.manage": "L2",
  "inspections.confirm": "L2",
  "approvals.view": "L1",
  "approvals.request": "L1",
  "leave.approve": "L2",
  "staff.photos.review": "L2",
  // ACA-2767: another person's sign-in factors removed and their sessions ended (access, hard to undo).
  "staff.security.reset": "L3",
  // ACA-2771: proposes another person's sign-in address (they confirm it; access, reversible).
  "staff.email.propose": "L2",
  "workforce.view": "L1",
  "workforce.self": "L1",
  "workforce.status.view": "L1",
  "workforce.manage": "L3",
  "mediaday.manage": "L3",
  "mediaday.look": "L3",
  "mediaday.run": "L3",
  "mediaday.download": "L3",
  "facilities.view": "L0",
  "facilities.manage": "L2",
  "facilities.book": "L2",
  "facilities.book_public": "L2",
  "cameras.view": "L1",
  "cameras.manage": "L3",
  "cameras.live.view": "L4",
  "planning.plan": "L2",
  "planning.view": "L0",
  "person_links.view": "L1",
  "person_links.request": "L2",
  "person_links.decide": "L3",
  // --- reports, website
  "reports.view": "L1",
  "reports.finance": "L1",
  "reports.export": "L3",
  "site.content.edit": "L3",
  // --- oversight (authority-only)
  "oversight.answers.permit": "L4",
  "oversight.answers.settings": "L4",
} as const satisfies Partial<Record<AcademorixPermission, ActionRisk>>;

export type PermissionWithRisk = keyof typeof PERMISSION_RISK;

/** An organization permission as the action catalogue names it (`org:manage_sso`, ADR 0030). */
export type OrgPermissionKey = `org:${OrgAction}`;

/**
 * The risk level of every organization action (`orgCan`'s table in @academorix/domain), keyed the
 * way the action catalogue names an organization guard: `org:<action>` (ACA-2720). A full record,
 * so an action added to `OrgAction` without a level fails the type check. Same scale as above;
 * read by packages/academorix/cli/src/core/scripts/api/action-catalogue.script.mjs as text, one pair per line.
 */
export const ORG_PERMISSION_RISK: Readonly<Record<OrgPermissionKey, ActionRisk>> = {
  // the organization's home: roll-up counts and money in minor units, no person
  "org:view": "L0",
  // a new academy (a new tenant, its plan and billing)
  "org:create_academy": "L3",
  // the name, and with it the hub's domains and site: outside publishing
  "org:rename": "L3",
  // who belongs to the organization and how far they reach: access
  "org:manage_members": "L3",
  // an academy changes hands: ownership
  "org:move_academy": "L4",
  // a count of concerns raised lately: a number, never a case or a child
  "org:view_safeguarding_count": "L1",
  // how everyone in every academy signs in: access
  "org:manage_sso": "L3",
  // a bearer token for directory sync: a credential that reaches every academy
  "org:mint_scim_token": "L4",
  // what the Assistant may do in every academy of the organization (ACA-2744): settings
  "org:manage_ai_policy": "L3",
};

/** The level of an `org:<action>` key, or null for an action that does not exist. */
export function orgPermissionRisk(key: string): ActionRisk | null {
  if (!key.startsWith("org:")) return null;
  const action = key.slice("org:".length);
  return isOrgAction(action) ? ORG_PERMISSION_RISK[`org:${action}`] : null;
}

/** The level of a key, or null when the table has no row for it (a report-only finding). */
export function permissionRisk(key: string): ActionRisk | null {
  if (key.startsWith("org:")) return orgPermissionRisk(key);
  return (PERMISSION_RISK as Readonly<Record<string, ActionRisk>>)[key] ?? null;
}
