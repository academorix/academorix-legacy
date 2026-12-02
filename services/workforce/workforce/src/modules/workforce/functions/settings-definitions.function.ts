import { defineSettings } from "@academorix/settings";

/*
 * Workforce settings as spec 049 keys: data only (the Settings Service's registry and
 * `pnpm academorix gen settings` import it). The academy sets them; the platform default applies until it
 * does. None of them is a security rule: the bounds are strict so a value can't switch a check
 * off (clock-in always checks the place, a swap always checks leave, availability and overlap).
 * The last two only let an academy pick the STRICTER choice: refuse a clock-in that sent no
 * location reading, and narrow a branch manager's rota to their own venues. The two planning
 * limits (rest between shifts, hours in a week) can only be made stricter by an academy.
 *
 * The publish rules (CTO ruling 26 Nov, ACA-1340): each of the four ruled planning rules is
 * `block` (publish refused, no reason overrides it) or `warn` (a manager publishes over it with a
 * reason, audited). Defaults are the ruling: credential and safeguarding lead block, first aider and
 * rest warn. An academy may only pick the stricter `block`; the platform value is Ops'.
 */

const EDIT = { tenant: "workforce.manage" } as const;

/** The two choices of a publish rule, strictest first (`stricterOnly: rank`). */
const RULE_OPTIONS = {
  options: [
    { id: "block", i18n: "setting.option.workforceRotaRule.block" },
    { id: "warn", i18n: "setting.option.workforceRotaRule.warn" },
  ],
};

/** Whether `v` is a whole number from `min` to `max`. */
const wholeBetween = (v: unknown, min: number, max: number): boolean =>
  typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;

export default defineSettings("workforce", {
  // On: a swap or cover offer waits for a manager after the taker accepts. Off: the accept
  // completes it (the same leave, availability and overlap checks still apply).
  "workforce.swaps.needApproval": {
    type: "boolean",
    default: true,
    scopes: ["platform", "tenant"],
    permission: EDIT,
    sensitivity: "public",
    i18n: {
      label: "setting.workforce.swaps.needApproval",
      description: "setting.workforce.swaps.needApproval.description",
    },
    keywords: ["shift", "swap", "cover", "approval", "rota", "workforce"],
    page: "workforce",
    group: "swaps",
    order: 1,
    surfaces: ["console"],
  },
  // Minutes after a shift starts before a clock-in is flagged "late".
  "workforce.clock.graceMinutes": {
    type: "integer",
    default: 15,
    scopes: ["platform", "tenant"],
    permission: EDIT,
    validate: (v) => (wholeBetween(v, 0, 120) ? null : "Choose 0 to 120"),
    sensitivity: "public",
    i18n: {
      label: "setting.workforce.clock.graceMinutes",
      description: "setting.workforce.clock.graceMinutes.description",
    },
    keywords: ["clock", "late", "grace", "shift", "workforce"],
    page: "workforce",
    group: "clock",
    order: 1,
    ui: { min: 0, max: 120, unit: "setting.unit.minutes" },
    surfaces: ["console"],
  },
  // Minutes before a shift starts that a clock-in is still "on time" (earlier is flagged "early").
  "workforce.clock.earlyMinutes": {
    type: "integer",
    default: 30,
    scopes: ["platform", "tenant"],
    permission: EDIT,
    validate: (v) => (wholeBetween(v, 0, 240) ? null : "Choose 0 to 240"),
    sensitivity: "public",
    i18n: {
      label: "setting.workforce.clock.earlyMinutes",
      description: "setting.workforce.clock.earlyMinutes.description",
    },
    keywords: ["clock", "early", "shift", "workforce"],
    page: "workforce",
    group: "clock",
    order: 2,
    ui: { min: 0, max: 240, unit: "setting.unit.minutes" },
    surfaces: ["console"],
  },
  // How close to the venue's pin a phone clock-in counts as "at the venue".
  "workforce.clock.placeRadiusMeters": {
    type: "integer",
    default: 150,
    scopes: ["platform", "tenant"],
    permission: EDIT,
    validate: (v) => (wholeBetween(v, 50, 1000) ? null : "Choose 50 to 1000"),
    sensitivity: "public",
    i18n: {
      label: "setting.workforce.clock.placeRadiusMeters",
      description: "setting.workforce.clock.placeRadiusMeters.description",
    },
    keywords: ["clock", "place", "radius", "venue", "distance", "workforce"],
    page: "workforce",
    group: "clock",
    order: 3,
    ui: { min: 50, max: 1000, unit: "setting.unit.meters" },
    surfaces: ["console"],
  },
  // A phone clock-in that sent no location reading at all: "flag" (default) records it with the
  // flag weak_location; "refuse" answers workforce_location_required and records nothing. A
  // reading that is only imprecise, or a venue with no pin, is never refused.
  "workforce.clock.missingLocation": {
    type: "enum",
    default: "flag",
    scopes: ["platform", "tenant"],
    permission: EDIT,
    // Strictest first: an academy may pick "refuse" over a platform "flag", never the reverse.
    stricterOnly: { kind: "rank" },
    sensitivity: "public",
    i18n: {
      label: "setting.workforce.clock.missingLocation",
      description: "setting.workforce.clock.missingLocation.description",
    },
    keywords: ["clock", "location", "gps", "place", "refuse", "flag", "workforce"],
    page: "workforce",
    group: "clock",
    order: 4,
    ui: {
      options: [
        { id: "refuse", i18n: "setting.option.workforceMissingLocation.refuse" },
        { id: "flag", i18n: "setting.option.workforceMissingLocation.flag" },
      ],
    },
    surfaces: ["console"],
  },
  // A phone clock-in or clock-out without a presence proof (ACA-1975: the bound phone's Face ID / fingerprint yes): "optional"
  // (default) records it as before; "require" answers workforce_presence_proof_required and records nothing. A manager's manual
  // entry stays the fallback either way.
  "workforce.clock.presenceProof": {
    type: "enum",
    default: "optional",
    scopes: ["platform", "tenant"],
    permission: EDIT,
    // Strictest first: an academy may pick "require" over a platform "optional", never the reverse.
    stricterOnly: { kind: "rank" },
    sensitivity: "public",
    i18n: {
      label: "setting.workforce.clock.presenceProof",
      description: "setting.workforce.clock.presenceProof.description",
    },
    keywords: [
      "clock",
      "face",
      "fingerprint",
      "biometric",
      "phone",
      "proof",
      "presence",
      "workforce",
    ],
    page: "workforce",
    group: "clock",
    order: 5,
    ui: {
      options: [
        { id: "require", i18n: "setting.option.workforcePresenceProof.require" },
        { id: "optional", i18n: "setting.option.workforcePresenceProof.optional" },
      ],
    },
    surfaces: ["console"],
  },
  // Whole days of notice a leave request needs before its first day (0 = none).
  "workforce.leave.noticeDays": {
    type: "integer",
    default: 0,
    scopes: ["platform", "tenant"],
    permission: EDIT,
    validate: (v) => (wholeBetween(v, 0, 60) ? null : "Choose 0 to 60"),
    sensitivity: "public",
    i18n: {
      label: "setting.workforce.leave.noticeDays",
      description: "setting.workforce.leave.noticeDays.description",
    },
    keywords: ["leave", "notice", "holiday", "workforce"],
    page: "workforce",
    group: "leave",
    order: 1,
    ui: { min: 0, max: 60, unit: "setting.unit.days" },
    surfaces: ["console"],
  },
  // On (default): a manager or viewer with the permission at any branch sees and manages the whole
  // academy's rota. Off: their reach stops at the venues inside the scope where they hold it
  // (owners and admins with academy-wide grants still see everything). Leave, availability and
  // balances are staff-level and are not narrowed. Lockable: Ops can write "off" with `enforced`
  // so no academy turns it back on (the stricter choice is the false one, which stricterOnly
  // "true" can't express).
  "workforce.rota.branchManagersSeeAll": {
    type: "boolean",
    default: true,
    scopes: ["platform", "tenant"],
    permission: EDIT,
    lockable: true,
    sensitivity: "public",
    i18n: {
      label: "setting.workforce.rota.branchManagersSeeAll",
      description: "setting.workforce.rota.branchManagersSeeAll.description",
    },
    keywords: ["rota", "branch", "manager", "venue", "scope", "reach", "workforce"],
    page: "workforce",
    group: "rota",
    order: 1,
    surfaces: ["console"],
  },
  // Hours of rest between one person's two shifts the rota checks while planning (CTO ruling 26
  // Nov: 10 h). A shorter gap is handled as `workforce.rota.restRule` says (a warning a manager
  // overrides with a reason, by default). The academy may only RAISE the platform value.
  "workforce.rota.minRestHours": {
    type: "integer",
    default: 10,
    scopes: ["platform", "tenant"],
    permission: EDIT,
    validate: (v) => (wholeBetween(v, 0, 24) ? null : "Choose 0 to 24"),
    sensitivity: "public",
    stricterOnly: { kind: "min" },
    i18n: {
      label: "setting.workforce.rota.minRestHours",
      description: "setting.workforce.rota.minRestHours.description",
    },
    keywords: ["rota", "rest", "gap", "hours", "shift", "planning", "workforce"],
    page: "workforce",
    group: "rota",
    order: 2,
    ui: { min: 0, max: 24, unit: "setting.unit.hours" },
    surfaces: ["console"],
  },
  // Hours one person may be planned in a local week (Monday to Sunday). More is a warning a manager
  // overrides with a reason when the rota is published. The academy may only LOWER the platform value.
  "workforce.rota.maxWeeklyHours": {
    type: "integer",
    default: 48,
    scopes: ["platform", "tenant"],
    permission: EDIT,
    validate: (v) => (wholeBetween(v, 1, 84) ? null : "Choose 1 to 84"),
    sensitivity: "public",
    stricterOnly: { kind: "max" },
    i18n: {
      label: "setting.workforce.rota.maxWeeklyHours",
      description: "setting.workforce.rota.maxWeeklyHours.description",
    },
    keywords: ["rota", "weekly", "hours", "overtime", "limit", "shift", "planning", "workforce"],
    page: "workforce",
    group: "rota",
    order: 3,
    ui: { min: 1, max: 84, unit: "setting.unit.hours" },
    surfaces: ["console"],
  },
  // A person on a shift whose credential safety won't clear (CTO ruling 26 Nov: blocks).
  "workforce.rota.credentialRule": {
    type: "enum",
    default: "block",
    scopes: ["platform", "tenant"],
    permission: EDIT,
    // Strictest first: an academy may pick "block" over a platform "warn", never the reverse.
    stricterOnly: { kind: "rank" },
    sensitivity: "public",
    i18n: {
      label: "setting.workforce.rota.credentialRule",
      description: "setting.workforce.rota.credentialRule.description",
    },
    keywords: ["rota", "publish", "credential", "vetting", "background", "check", "workforce"],
    page: "workforce",
    group: "rota",
    order: 4,
    ui: RULE_OPTIONS,
    surfaces: ["console"],
  },
  // A venue-day with shifts and nobody as safeguarding lead (CTO ruling 26 Nov: blocks).
  "workforce.rota.safeguardingLeadRule": {
    type: "enum",
    default: "block",
    scopes: ["platform", "tenant"],
    permission: EDIT,
    // Strictest first: an academy may pick "block" over a platform "warn", never the reverse.
    stricterOnly: { kind: "rank" },
    sensitivity: "public",
    i18n: {
      label: "setting.workforce.rota.safeguardingLeadRule",
      description: "setting.workforce.rota.safeguardingLeadRule.description",
    },
    keywords: ["rota", "publish", "safeguarding", "lead", "dsl", "cover", "workforce"],
    page: "workforce",
    group: "rota",
    order: 5,
    ui: RULE_OPTIONS,
    surfaces: ["console"],
  },
  // A venue-day with shifts and nobody as first aider (CTO ruling 26 Nov: warns, a manager overrides).
  "workforce.rota.firstAiderRule": {
    type: "enum",
    default: "warn",
    scopes: ["platform", "tenant"],
    permission: EDIT,
    // Strictest first: an academy may pick "block" over a platform "warn", never the reverse.
    stricterOnly: { kind: "rank" },
    sensitivity: "public",
    i18n: {
      label: "setting.workforce.rota.firstAiderRule",
      description: "setting.workforce.rota.firstAiderRule.description",
    },
    keywords: ["rota", "publish", "first", "aid", "aider", "cover", "workforce"],
    page: "workforce",
    group: "rota",
    order: 6,
    ui: RULE_OPTIONS,
    surfaces: ["console"],
  },
  // Less rest between two shifts than workforce.rota.minRestHours (CTO ruling 26 Nov: warns, a manager overrides).
  "workforce.rota.restRule": {
    type: "enum",
    default: "warn",
    scopes: ["platform", "tenant"],
    permission: EDIT,
    // Strictest first: an academy may pick "block" over a platform "warn", never the reverse.
    stricterOnly: { kind: "rank" },
    sensitivity: "public",
    i18n: {
      label: "setting.workforce.rota.restRule",
      description: "setting.workforce.rota.restRule.description",
    },
    keywords: ["rota", "publish", "rest", "gap", "hours", "fatigue", "workforce"],
    page: "workforce",
    group: "rota",
    order: 7,
    ui: RULE_OPTIONS,
    surfaces: ["console"],
  },
});
