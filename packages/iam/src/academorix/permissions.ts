import { definePermissions } from "../core/permissions";

/*
 * Academorix's permission catalog — every module that exists today. Adding a feature adds
 * its keys here and to the role bundles in roles.ts; nothing else hard-codes a role list.
 *
 * Commerce keys keep the names `COMMERCE_PERMISSIONS` (domain) already used, so the console
 * and fixture checks swap one-for-one.
 */
export const ACADEMORIX_PERMISSIONS = definePermissions({
  // --- console + tenant --------------------------------------------------------------------
  "console.access": { group: "Console", label: "Open the academy console" },
  "structure.view": { group: "Academy structure", label: "View organizations, branches and teams" },
  "structure.edit": {
    group: "Academy structure",
    label: "Change branches, seasons, age rules and sport settings",
  },
  "settings.tenant.view": { group: "Settings", label: "See academy-wide settings" },
  "settings.tenant.edit": {
    group: "Settings",
    label: "Change academy profile, account and business entities",
  },
  "settings.billing.manage": { group: "Settings", label: "Manage the academy's plan and billing" },
  "settings.ownership.transfer": { group: "Settings", label: "Transfer academy ownership" },
  "iam.grants.view": { group: "Users & access", label: "See staff and their access" },
  "iam.grants.manage": { group: "Users & access", label: "Give, change and revoke access" },
  "audit.view": { group: "Users & access", label: "Read the audit log" },
  "audit.reveal_pii": {
    group: "Users & access",
    label: "Reveal personal data in the audit log",
    description: "Unmask personal values in an audit diff. Needs a reason; every reveal is itself audited.",
    restricted: true,
  },
  "audit.reveal_special": {
    group: "Users & access",
    label: "Reveal special-category data in the audit log",
    description: "Unmask medical and safeguarding values in an audit diff. DSL rota only.",
    restricted: true,
  },

  // --- athletes (M2) -----------------------------------------------------------------------
  "athletes.view": { group: "Athletes", label: "View athlete profiles" },
  "athletes.create": { group: "Athletes", label: "Register athletes" },
  "athletes.edit": { group: "Athletes", label: "Edit athlete details" },
  "athletes.import": { group: "Athletes", label: "Import athletes" },
  "athletes.enroll": { group: "Athletes", label: "Enroll athletes on teams" },
  "athletes.status": { group: "Athletes", label: "Suspend, reactivate and archive athletes" },
  "athletes.override_age": { group: "Athletes", label: "Enroll outside the age group" },
  "guardians.manage": { group: "Athletes", label: "Add and edit guardians" },
  "documents.manage": { group: "Athletes", label: "Add, edit and verify documents" },
  "documents.upload": { group: "Athletes", label: "Upload a child's documents" },
  "transfers.request": { group: "Athletes", label: "Request transfers" },
  "transfers.approve": { group: "Athletes", label: "Approve and complete transfers" },

  // --- teams + scheduling (M3, M5) -----------------------------------------------------------
  "teams.view": { group: "Teams & scheduling", label: "View teams and rosters" },
  "teams.create": { group: "Teams & scheduling", label: "Create teams" },
  "events.manage": {
    group: "Teams & scheduling",
    label: "Create, move and cancel sessions",
  },
  "events.cancel": { group: "Teams & scheduling", label: "Cancel a session with a reason" },
  "attendance.view": { group: "Teams & scheduling", label: "View attendance" },
  "attendance.take": { group: "Teams & scheduling", label: "Take attendance" },
  "rsvp.chase": { group: "Teams & scheduling", label: "Chase missing RSVPs" },
  "rsvp.respond": { group: "Teams & scheduling", label: "Answer RSVPs" },

  // --- communication (M10) -----------------------------------------------------------------
  "announcements.send": { group: "Communication", label: "Send announcements" },
  "notifications.settings.edit": {
    group: "Communication",
    label: "Change academy notification defaults",
  },
  "notifications.deliveries.retry": { group: "Communication", label: "Retry failed deliveries" },

  // --- guardian safety -----------------------------------------------------------------------
  "safety.manage": {
    group: "Safety",
    label: "Manage safety settings, credentials, clearances and emergency broadcasts",
  },
  "medical.card.read": {
    group: "Safety",
    label: "Read a child's medical card",
    description: "Special-category data: every read is access-logged.",
    restricted: true,
  },
  "pickup.manage": { group: "Safety", label: "Manage pickup people and codes" },
  "pickup.release": { group: "Safety", label: "Release a child at pickup" },
  "safeguarding.concern.raise": { group: "Safeguarding", label: "Raise a safeguarding concern" },
  "safeguarding.cases.read": {
    group: "Safeguarding",
    label: "Read safeguarding cases",
    description: "DSL rota only. Never implied by owner or admin.",
    restricted: true,
  },
  "safeguarding.cases.manage": {
    group: "Safeguarding",
    label: "Triage, assign and close safeguarding cases",
    restricted: true,
  },

  // --- commerce (M6, M7) — keys match COMMERCE_PERMISSIONS -----------------------------------
  "orders.manage": { group: "Commerce", label: "Manage orders" },
  "refunds.request": { group: "Commerce", label: "Request refunds" },
  "invoices.refund": { group: "Commerce", label: "Approve refunds" },
  "invoices.pay": { group: "Commerce", label: "Pay invoices" },
  "wallet.adjust": { group: "Commerce", label: "Adjust wallets" },
  "returns.manage": { group: "Commerce", label: "Manage returns" },
  "disputes.manage": { group: "Commerce", label: "Manage disputes" },
  "cases.manage": { group: "Commerce", label: "Manage cases" },
  "discounts.manage": { group: "Commerce", label: "Manage discounts" },
  "payment_plans.manage": { group: "Commerce", label: "Manage payment plans" },
  "tax.manage": { group: "Commerce", label: "Change tax settings" },
  "finance.manage": { group: "Commerce", label: "Invoices, payments and finance reports" },

  // --- coach studio, player cards, wearables -----------------------------------------------
  "studio.use": { group: "Coaching", label: "Use Coach Studio" },
  "studio.team.edit": { group: "Coaching", label: "Edit a team's boards, plans and lineups" },
  "studio.academy.edit": { group: "Coaching", label: "Edit the academy drill library" },
  "playercard.assess": { group: "Coaching", label: "Assess athletes (player card)" },
  "wearables.view": { group: "Wearables", label: "View wearable session data" },
  "wearables.connect": { group: "Wearables", label: "Connect a wearable" },
  "wearables.epts.fetch": { group: "Wearables", label: "Fetch EPTS sessions" },
  "wearables.suggestions.approve": {
    group: "Wearables",
    label: "Approve player-card suggestions from measured data",
  },

  // --- website -----------------------------------------------------------------------------
  "site.content.edit": { group: "Website", label: "Edit the academy website" },
});

export type AcademorixPermission = (typeof ACADEMORIX_PERMISSIONS.keys)[number];
