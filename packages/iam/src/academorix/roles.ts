import { defineRoles } from "../core/roles";
import { ACADEMORIX_CONDITIONS } from "./conditions";
import { ACADEMORIX_PERMISSIONS } from "./permissions";

/*
 * Academorix's roles. Key order matters: console roles come first, in the order the old
 * role constants listed them, so derived lists ("owner, admin or front desk") read the same.
 *
 * Restricted permissions (safeguarding cases, the medical card) are never reached by "*":
 * only the DSL role, guardians, on-duty coaches and medical staff name them.
 */
export const ACADEMORIX_ROLES = defineRoles(ACADEMORIX_PERMISSIONS, ACADEMORIX_CONDITIONS, {
  owner: {
    label: "Owner",
    description: "Everything, including billing and deleting the academy.",
    permissions: ["*"],
  },
  admin: {
    label: "Admin",
    description: "Everything except billing and ownership.",
    permissions: ["*"],
    except: ["settings.billing.manage", "settings.ownership.transfer"],
  },
  branch_manager: {
    label: "Branch manager",
    description: "Runs their branches: people, schedule and attendance.",
    permissions: [
      "console.access",
      "structure.view",
      "athletes.view",
      "athletes.status",
      "transfers.*",
      "teams.*",
      "events.*",
      "attendance.view",
      "announcements.send",
      "notifications.*",
      "safety.manage",
      "orders.manage",
      "refunds.request",
      "returns.manage",
      "cases.manage",
      "studio.use",
      "wearables.view",
      "safeguarding.concern.raise",
    ],
  },
  front_desk: {
    label: "Front desk",
    description: "Check-in, registrations, visitors and day passes; read-only elsewhere.",
    permissions: [
      "console.access",
      "athletes.view",
      "athletes.create",
      "athletes.edit",
      "athletes.import",
      "athletes.enroll",
      "guardians.manage",
      "documents.manage",
      "transfers.request",
      "teams.view",
      "attendance.view",
      "orders.manage",
      "refunds.request",
      "returns.manage",
      "cases.manage",
      "studio.use",
      "safeguarding.concern.raise",
    ],
  },
  finance: {
    label: "Finance",
    description: "Invoices, payments, refunds and reports.",
    permissions: [
      "console.access",
      "athletes.view",
      "orders.manage",
      "refunds.request",
      "invoices.refund",
      "wallet.adjust",
      "disputes.manage",
      "cases.manage",
      "discounts.manage",
      "payment_plans.manage",
      "finance.manage",
      "studio.use",
      "safeguarding.concern.raise",
    ],
  },
  head_coach: {
    label: "Head coach",
    description: "A coach who also cancels and reschedules their teams' sessions.",
    permissions: [
      { permission: "athletes.view", when: "own-teams" },
      { permission: "teams.view", when: "own-teams" },
      { permission: "attendance.*", when: "own-teams" },
      { permission: "rsvp.chase", when: "own-teams" },
      { permission: "events.cancel", when: "own-teams" },
      { permission: "medical.card.read", when: "own-teams" },
      { permission: "pickup.release", when: "own-teams" },
      { permission: "studio.team.edit", when: "own-teams" },
      { permission: "playercard.assess", when: "own-teams" },
      { permission: "wearables.view", when: "own-teams" },
      { permission: "wearables.epts.fetch", when: "own-teams" },
      { permission: "wearables.suggestions.approve", when: "own-teams" },
      "studio.use",
      "safeguarding.concern.raise",
    ],
  },
  coach: {
    label: "Coach",
    description: "Their teams: rosters, attendance, RSVPs, assessments and Studio.",
    permissions: [
      { permission: "athletes.view", when: "own-teams" },
      { permission: "teams.view", when: "own-teams" },
      { permission: "attendance.*", when: "own-teams" },
      { permission: "rsvp.chase", when: "own-teams" },
      { permission: "medical.card.read", when: "own-teams" },
      { permission: "pickup.release", when: "own-teams" },
      { permission: "studio.team.edit", when: "own-teams" },
      { permission: "playercard.assess", when: "own-teams" },
      { permission: "wearables.view", when: "own-teams" },
      { permission: "wearables.epts.fetch", when: "own-teams" },
      { permission: "wearables.suggestions.approve", when: "own-teams" },
      "studio.use",
      "safeguarding.concern.raise",
    ],
  },
  dsl: {
    label: "Designated safeguarding lead",
    description: "The DSL rota: the only readers of safeguarding cases.",
    permissions: [
      "safeguarding.concern.raise",
      "safeguarding.cases.read",
      "safeguarding.cases.manage",
      "audit.reveal_pii",
      "audit.reveal_special",
    ],
  },
  guardian: {
    label: "Guardian",
    description: "Their children: schedule, RSVPs, payments, documents, safety and wearables.",
    permissions: [
      { permission: "athletes.view", when: "own-children" },
      { permission: "rsvp.respond", when: "own-children" },
      { permission: "invoices.pay", when: "own-children" },
      { permission: "documents.upload", when: "own-children" },
      { permission: "medical.card.read", when: "own-children" },
      { permission: "pickup.manage", when: "own-children" },
      { permission: "wearables.view", when: "own-children" },
      { permission: "wearables.connect", when: "own-children" },
      "safeguarding.concern.raise",
    ],
  },
  athlete: {
    label: "Athlete",
    description: "Themselves: schedule, RSVPs, progress and wearable data.",
    permissions: [
      { permission: "athletes.view", when: "self" },
      { permission: "rsvp.respond", when: "self" },
      { permission: "wearables.view", when: "self" },
      "safeguarding.concern.raise",
    ],
  },
  medical: {
    label: "Medical staff",
    description: "Medical cards and athlete profiles in their scope; every read is logged.",
    permissions: ["athletes.view", "medical.card.read", "safeguarding.concern.raise"],
  },
  viewer: {
    label: "Viewer",
    description: "Read-only: structure, teams, athletes and attendance.",
    permissions: ["structure.view", "teams.view", "athletes.view", "attendance.view"],
  },
});

export type AcademorixRole = keyof typeof ACADEMORIX_ROLES;

/** Roles that open the web console, in display order. */
export const CONSOLE_ROLE_KEYS = [
  "owner",
  "admin",
  "branch_manager",
  "front_desk",
  "finance",
] as const satisfies readonly AcademorixRole[];

/** Roles staff can be given in the console's "Users & access" (not family roles). */
export const STAFF_ROLE_KEYS = [
  ...CONSOLE_ROLE_KEYS,
  "head_coach",
  "coach",
  "dsl",
  "medical",
  "viewer",
] as const satisfies readonly AcademorixRole[];
