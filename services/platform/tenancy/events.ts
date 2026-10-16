import { Topic } from "encore.dev/pubsub";

/*
 * `tenancy.scope-changed` v1. Services that denormalise `scope_path` (iam grants, and every
 * product table that belongs to a node) subscribe and rewrite paths on `moved`.
 */
export interface ScopeChangedV1 {
  version: 1;
  tenantId: string;
  scopeId: string;
  kind: "created" | "activated" | "renamed" | "moved" | "archived";
  type: string;
  path: string;
  /** Set on `moved`: every path under `oldPath` now sits under `path`. */
  oldPath: string | null;
  occurredAt: string;
}

export const scopeChanged = new Topic<ScopeChangedV1>("scope-changed", {
  deliveryGuarantee: "at-least-once",
});

// --- structure (teams, seasons, age rules, registration windows, staff) -----------------------
//
// tenancy owns the scope tree, and a team IS a `team` scope node — so tenancy is the structure
// owner too: the team's profile, its season, age rule, registration window and coaches, and the
// staff directory. Every message is a full snapshot (subscribers upsert; no diffs to replay).

export interface TeamCoachV1 {
  staffId: string;
  userId: string | null;
  name: string;
  title: string;
  role: "head_coach" | "coach" | "assistant";
}

export interface SeasonRefV1 {
  id: string;
  name: string;
  /** upcoming | active | closed | archived */
  status: string;
  startsOn: string;
  endsOn: string;
}

export interface AgeRuleV1 {
  /** Age is taken on this date (YYYY-MM-DD). */
  cutoff: string;
  minAge: number | null;
  maxAge: number;
}

export interface RegistrationWindowV1 {
  id: string;
  name: string;
  capacity: number | null;
  registered: number;
  closesAt: string;
}

export interface TeamSnapshotV1 {
  teamId: string;
  /** The team's scope node (same uuid as the team id). */
  scopeId: string;
  scopePath: string;
  branch: { scopeId: string; path: string; name: string } | null;
  name: string;
  sportKey: string;
  ageGroup: string;
  level: string;
  capacity: number;
  /** active | archived */
  status: string;
  season: SeasonRefV1 | null;
  ageRule: AgeRuleV1 | null;
  registrationWindow: RegistrationWindowV1 | null;
  plan: { id: string; name: string; price: { amountMinor: number; currency: string } } | null;
  coaches: TeamCoachV1[];
}

/** `tenancy.team-changed` v1 — a team's profile was created, changed or archived. */
export interface TeamChangedV1 {
  version: 1;
  /** `team:<teamId>:<revision>`. */
  dedupeKey: string;
  tenantId: string;
  kind: "created" | "updated" | "archived";
  /** Monotonic per team: a subscriber ignores a revision older than the one it holds. */
  revision: number;
  team: TeamSnapshotV1;
  occurredAt: string;
}

export const teamChanged = new Topic<TeamChangedV1>("team-changed", {
  deliveryGuarantee: "at-least-once",
});

/** `tenancy.season-changed` v1 — a season was created / renamed / moved to another status. */
export interface SeasonChangedV1 {
  version: 1;
  dedupeKey: string;
  tenantId: string;
  season: SeasonRefV1;
  /** Teams in this season (subscribers patch their season name / status). */
  teamIds: string[];
  occurredAt: string;
}

export const seasonChanged = new Topic<SeasonChangedV1>("season-changed", {
  deliveryGuarantee: "at-least-once",
});

/** `tenancy.age-rule-changed` v1 — a team's age rule was set or cleared. */
export interface AgeRuleChangedV1 {
  version: 1;
  dedupeKey: string;
  tenantId: string;
  teamId: string;
  revision: number;
  ageRule: AgeRuleV1 | null;
  occurredAt: string;
}

export const ageRuleChanged = new Topic<AgeRuleChangedV1>("age-rule-changed", {
  deliveryGuarantee: "at-least-once",
});

/** `tenancy.window-changed` v1 — a team's registration window opened, changed or closed. */
export interface WindowChangedV1 {
  version: 1;
  dedupeKey: string;
  tenantId: string;
  teamId: string;
  revision: number;
  registrationWindow: RegistrationWindowV1 | null;
  occurredAt: string;
}

export const windowChanged = new Topic<WindowChangedV1>("window-changed", {
  deliveryGuarantee: "at-least-once",
});

/**
 * `tenancy.staff-changed` v1 — a staff member (and their login + teams) was saved or left.
 * Safety (staff, office flag), calendar-sync (user ↔ staff links), scheduling (person links)
 * and reports (names + e-mail for schedule recipients) subscribe.
 */
export interface StaffChangedV1 {
  version: 1;
  dedupeKey: string;
  tenantId: string;
  kind: "saved" | "left";
  revision: number;
  staff: {
    staffId: string;
    userId: string | null;
    name: string;
    title: string;
    /** PII: work e-mail (report schedule recipients). */
    email: string | null;
    office: boolean;
    teamIds: string[];
    /** active | left */
    status: string;
  };
  occurredAt: string;
}

export const staffChanged = new Topic<StaffChangedV1>("staff-changed", {
  deliveryGuarantee: "at-least-once",
});

// --- plan trial (plans.ts) ---------------------------------------------------------------------

/**
 * `tenancy.trial-reminder` v1 — the academy's 15-day trial reached a reminder day (10 or 14).
 * notifications tells each recipient (the academy's `settings.billing.manage` holders) by email
 * and in-app. Emitted at most once per (tenant, day) by the hourly trial sweep.
 */
export interface TrialReminderV1 {
  version: 1;
  tenantId: string;
  /** The trial day reached: 10 or 14 (@academorix/domain TRIAL_REMINDER_DAYS). */
  day: number;
  /** Whole days left before the academy turns read-only. */
  daysLeft: number;
  trialEndsAt: string;
  recipientUserIds: string[];
  occurredAt: string;
}

export const trialReminder = new Topic<TrialReminderV1>("trial-reminder", {
  deliveryGuarantee: "at-least-once",
});

// --- demo world (staging ops) ---------------------------------------------------------------------
//
// `POST /ops/seed-demo` / `POST /ops/reset-demo` (tenancy/demo-ops.ts) only queue a run: the
// demo world takes minutes to load through the services, longer than a request may stay open.
// tenancy's own worker subscription runs it and records the status in the cache.

export interface DemoSeedRequestedV1 {
  version: 1;
  runId: string;
  /** `review`: the App Store review academy only (tenancy/review-run.ts) — production too. */
  mode: "seed" | "reset" | "review";
  requestedAt: string;
}

export const demoSeedRequested = new Topic<DemoSeedRequestedV1>("demo-seed-requested", {
  deliveryGuarantee: "at-least-once",
});

// --- academy branding (spec 043) -------------------------------------------------------------

/**
 * `tenancy.tenant-updated` v1: an academy-level public field changed (today: its theme). The
 * config service needs no subscription: the member / bootstrap ETag is a hash of the composed
 * payload (config/etag.ts), so clients pick the new theme up on their next check.
 */
export interface TenantUpdatedV1 {
  version: 1;
  tenantId: string;
  /** Which part changed. */
  fields: string[];
  occurredAt: string;
}

export const tenantUpdated = new Topic<TenantUpdatedV1>("tenant-updated", {
  deliveryGuarantee: "at-least-once",
});

// --- tenant erasure (erasure.ts, erasure-run.ts, docs/policies/tenant-erasure.md) ------------

/**
 * The retention an academy chose (Settings → Data & privacy; platform defaults are the floors),
 * snapshotted by tenancy when erasure starts — the settings service erases its own rows too, so
 * every service acts on this copy, never on a live read.
 */
export interface ErasureRetentionV1 {
  /** Financial records are kept this many years after the end of the year erasure started. */
  financialYears: number;
  /** A sealed safeguarding case is kept until the child reaches this age … */
  safeguardingAge: number;
  /** … or this many years after the case closed, whichever is later. */
  safeguardingYearsAfterClose: number;
  /** The audit log is kept at least this many years after each event (and never less than the
   *  event's own retention class). */
  auditYears: number;
}

/**
 * `tenancy.tenant-erasure-requested` v1 — an academy's closure lifecycle:
 *
 *   requested  the academy entered its 30-day `closing` grace period (read-only, cancellable).
 *              Nothing is deleted; subscribers may stop outbound work (reminders, campaigns).
 *   cancelled  the closure was cancelled before the grace period ended; stand down.
 *   due        the grace period is over: every service with tenant data erases its own rows
 *              (hard-delete; financial records anonymised and kept; safeguarding cases sealed;
 *              the audit log kept until its retention) and reports to
 *              `tenancy.recordErasureStep`. A handler re-checks with `tenancy.erasureClearance`
 *              before deleting anything, so a stale or replayed message deletes nothing.
 *   purge      `service`'s kept rows reached the end of their retention: delete what is due and
 *              report again (tenancy re-sends at the next date it reports).
 *
 * Redelivery-safe: every handler is idempotent (deleting what is gone deletes nothing).
 */
export interface TenantErasureRequestedV1 {
  version: 1;
  /** `erasure:<tenantId>:<closingAt>:<kind>[:<service>:<attempt>]`. */
  dedupeKey: string;
  tenantId: string;
  kind: "requested" | "cancelled" | "due" | "purge";
  /** owner | operator | system. */
  source: string;
  /** Earliest start of erasure (closing_at + 30 days); null on `cancelled`. */
  eraseAfter: string | null;
  /** `due` / `purge`: the retention snapshot; null otherwise. */
  retention: ErasureRetentionV1 | null;
  /** `purge`: the one service that acts; null otherwise. */
  service: string | null;
  occurredAt: string;
}

export const tenantErasureRequested = new Topic<TenantErasureRequestedV1>(
  "tenant-erasure-requested",
  { deliveryGuarantee: "at-least-once" },
);
