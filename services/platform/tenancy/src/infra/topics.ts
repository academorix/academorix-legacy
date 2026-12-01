import { Topic } from "encore.dev/pubsub";

import type { JobRequestedV1 } from "#lib/queued-jobs";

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
  /** Absent = `updated`. `rolled_over`: `season` is the target season and `rollover` is set. */
  kind?: "updated" | "rolled_over";
  /** Set on `rolled_over`: each source team and the team its athletes move into. */
  rollover?: SeasonRolloverV1 | null;
  occurredAt: string;
}

export interface SeasonRolloverV1 {
  fromSeasonId: string;
  toSeasonId: string;
  teamMap: { fromTeamId: string; toTeamId: string }[];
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

/**
 * `tenancy.staff-transfer-completed` v1 (ACA-448, row 2.13 / G.1) — a staff member's branch
 * transfer completed (on approval or by the sweep). iam re-points their coach grants from the
 * branch they left to the new one. Ids and paths only, never a name.
 */
export interface StaffTransferCompletedV1 {
  version: 1;
  /** `staff-transfer:<transferId>`. */
  dedupeKey: string;
  tenantId: string;
  transferId: string;
  staffId: string;
  /** The staff member's login, or null without one (nothing to re-point). */
  userId: string | null;
  fromBranch: { scopeId: string; path: string } | null;
  toBranch: { scopeId: string; path: string } | null;
  /** The role in the new branch (head_coach | coach | assistant_coach | front_desk | admin). */
  role: string;
  effectiveOn: string;
  /** When the transfer completed: grants given after it are never touched by a redelivery. */
  completedAt: string;
  occurredAt: string;
}

export const staffTransferCompleted = new Topic<StaffTransferCompletedV1>(
  "staff-transfer-completed",
  { deliveryGuarantee: "at-least-once" },
);

// --- plan trial (plans.ts) ---------------------------------------------------------------------

/**
 * `tenancy.trial-reminder` v1 — the academy's trial reached a notice offset (Legal v2.2 T11: 7 days
 * and 1 day before it ends, the day it ends, and 30, 60, 83 and 89 days after while the end-of-service
 * lifecycle is in force). notifications tells each recipient (the academy's `settings.billing.manage`
 * holders) by email and in-app. Emitted at most once per (tenant, offset) by the hourly trial sweep.
 * A message without `offset` (sent before T11) is a pre-expiry reminder on trial day `day`.
 */
export interface TrialReminderV1 {
  version: 1;
  tenantId: string;
  /** The trial day the notice went out on (1 = the first day of the trial). */
  day: number;
  /**
   * Whole days left: to the trial's end before it; to the end of the export window on the expiry
   * day; to the deletion deadline after that.
   */
  daysLeft: number;
  trialEndsAt: string;
  /** The trial length in force when it was sent (the catalogue's); absent = @academorix/domain TRIAL_DAYS. */
  trialDays?: number;
  /** Days from the trial's end (−7, −1, 0, 30, 60, 83, 89). */
  offset?: number;
  /** ending | ended | archived | deleting (`@academorix/domain` trialNoticeStage). */
  stage?: string;
  /** The end of the 30-day export window; null while the lifecycle is not in force. */
  exportUntil?: string | null;
  /** The end of day 90, when the academy's data is deleted; null while the lifecycle is not in force. */
  deletesOn?: string | null;
  recipientUserIds: string[];
  occurredAt: string;
}

export const trialReminder = new Topic<TrialReminderV1>("trial-reminder", {
  deliveryGuarantee: "at-least-once",
});

/**
 * `tenancy.dunning-stage` v1 (row 2.71, owner decision D-10) — an unpaid academy reached an
 * automatic stage: `read_only` (staff view / export only) or `suspended` (data kept). notifications
 * tells each recipient (the academy's `settings.billing.manage` holders). Emitted once per stage
 * change by the hourly dunning sweep; a paid invoice lifts the stage without an event.
 */
export interface DunningStageV1 {
  version: 1;
  tenantId: string;
  stage: "read_only" | "suspended";
  /** When the first unpaid renewal failed. */
  unpaidSince: string;
  /** While read-only: the unpaid day count at which the academy is suspended; null once suspended. */
  suspendsAfterDays: number | null;
  recipientUserIds: string[];
  occurredAt: string;
}

export const dunningStageReached = new Topic<DunningStageV1>("dunning-stage", {
  deliveryGuarantee: "at-least-once",
});

/**
 * `tenancy.account-notice` v1 (notification gaps audit, 2026-11-11) — something happened to the
 * academy's account that its owners or billing managers should hear: the trial ended, the first
 * subscription payment failed, or an Academorix operator extended the trial / changed the plan /
 * applied a credit / marked the academy live. Recipients are resolved by the publisher inside the
 * tenant (`account-notices.ts`). System values only: a plan key, a date, an amount; no free text.
 */
export interface AccountNoticeV1 {
  version: 1;
  /** One notice per occurrence (`trial-ended:<tenant>`, `operator:<action>:<key>`, …). */
  dedupeKey: string;
  tenantId: string;
  /** `admins`: owners and admins, the holders of `settings.tenant.edit` (requirement decisions). */
  audience: "billing" | "owners" | "admins";
  kind:
    | "trial_ended"
    | "payment_failed"
    | "trial_extended"
    | "plan_changed"
    | "credit_applied"
    | "went_live"
    | "requirement_approved"
    | "requirement_changes"
    /** ACA-2135: a founding academy's free months end; `trialEndsAt` is the first charge. */
    | "founding_first_charge";
  plan?: string;
  /** A requirement key (`trade_licence` …) for `requirement_*` notices: a system word, never the reviewer's reason. */
  requirement?: string;
  trialEndsAt?: string;
  amountMinor?: number;
  currency?: string;
  recipientUserIds: string[];
  occurredAt: string;
}

export const accountNotice = new Topic<AccountNoticeV1>("account-notice", {
  deliveryGuarantee: "at-least-once",
});

// --- demo world (staging ops) ---------------------------------------------------------------------
//
// `POST /ops/seed-demo` / `POST /ops/reset-demo` (tenancy/demo-ops.ts) only queue a run: the
// demo world takes minutes to load through the services, longer than a request may stay open.
// tenancy's own worker subscription runs it one step per message (each publishing the next) and
// records the status and progress in the database.

export interface DemoSeedRequestedV1 {
  version: 1;
  runId: string;
  /** `review`: the App Store review academy only (tenancy/review-run.ts) — production too. */
  mode: "seed" | "reset" | "review" | "top-up";
  requestedAt: string;
  /** Which step of the run this message runs (tenancy/demo-ops.ts); absent = the first. */
  step?: number;
  /** Retries so far of a step whose instance went away (tenancy/demo-ops.ts); absent = 0. */
  attempt?: number;
}

export const demoSeedRequested = new Topic<DemoSeedRequestedV1>("demo-seed-requested", {
  deliveryGuarantee: "at-least-once",
});

// --- academy branding (spec 043) -------------------------------------------------------------

/**
 * `tenancy.tenant-updated` v1: an academy-level public field changed (today: its theme).
 * Config needs no subscription: `/me/config` and the bootstrap read the theme per request and
 * their ETag is a hash of the payload, so clients pick the new theme up on their next check.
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

// --- tenant erasure (erasure.ts, apps/academorix/docs/src/internal/policies/tenant-erasure.md) -------------------------------

/**
 * `tenancy.tenant-erasure-requested` v1: an academy entered its 30-day `closing` grace period,
 * or left it. Nothing is deleted on `requested`; per-service erasure handlers subscribe and act
 * only on `due` (the grace period ended; the academy is now `erasing` and can't be cancelled).
 * `cancelled` tells them to stand down.
 */
export interface TenantErasureRequestedV1 {
  version: 1;
  /** `erasure:<tenantId>:<closingAt>:<kind>`. */
  dedupeKey: string;
  tenantId: string;
  kind: "requested" | "cancelled" | "due";
  /** owner | operator. */
  source: string;
  /** Earliest start of erasure (closing_at + 30 days); null on `cancelled`. */
  eraseAfter: string | null;
  occurredAt: string;
}

export const tenantErasureRequested = new Topic<TenantErasureRequestedV1>(
  "tenant-erasure-requested",
  { deliveryGuarantee: "at-least-once" },
);

/**
 * `tenancy.tenant-erasure-handled` v1: one service finished its part of an academy's erasure
 * (published by `handleTenantErasure` in services/platform/service-kit/tenant-erasure.ts, or by the services with
 * a custom handler). Tenancy records a receipt per service and flips the academy `erasing` ->
 * `erased` once every expected service (erasure-services.ts) has reported. Counts only.
 */
export interface TenantErasureHandledV1 {
  version: 1;
  /** `erasure-handled:<tenantId>:<service>` — a redelivery records the same receipt. */
  dedupeKey: string;
  tenantId: string;
  /** The reporting service's name (erasure-services.ts). */
  service: string;
  deleted: number;
  anonymised: number;
  /** Tables left with rows (statutory carve-outs), names only. */
  retained: string[];
  occurredAt: string;
}

export const tenantErasureHandled = new Topic<TenantErasureHandledV1>("tenant-erasure-handled", {
  deliveryGuarantee: "at-least-once",
});

/**
 * `tenancy.erasure-certificate-issued` v1 (ACA-854): an erased academy's certificate of erasure was
 * made. Identity emails the owner recorded at closing a signed link to it (never an attachment).
 * Ids and dates only.
 */
export interface ErasureCertificateIssuedV1 {
  version: 1;
  dedupeKey: string;
  tenantId: string;
  /** The user who held the owner role when closing started. */
  ownerUserId: string;
  fileId: string;
  /** When the certificate is deleted (erasure + retention.audit.years). */
  keptUntil: string;
  occurredAt: string;
}

export const erasureCertificateIssued = new Topic<ErasureCertificateIssuedV1>(
  "erasure-certificate-issued",
  { deliveryGuarantee: "at-least-once" },
);

// --- custom domains (domains.ts, ADR-0014 §4 / §7) ----------------------------------------------

/**
 * `tenancy.custom-domain-removed` v1: an academy removed a custom domain. identity revokes every
 * session signed in on that host (ADR-0014 §7).
 */
export interface CustomDomainRemovedV1 {
  version: 1;
  tenantId: string;
  hostname: string;
  occurredAt: string;
}

export const customDomainRemoved = new Topic<CustomDomainRemovedV1>("custom-domain-removed", {
  deliveryGuarantee: "at-least-once",
});

/**
 * `tenancy.academy-signed-up` v1 — a self-serve sign-up whose visitor said yes to Advertising
 * (row 20.16). Published only with that yes (`signupConversion`); marketing's ad-conversions
 * worker relays it to Meta CAPI / GA4 Measurement Protocol / Google Ads. No tenant id, no plain
 * email: the email is a SHA-256 of the normalised address and `eventId` is a hash of the tenant
 * id.
 */
export interface AcademySignedUpV1 {
  version: 1;
  /** Dedupe id shared with the client pixel and across redelivery. */
  eventId: string;
  occurredAt: string;
  /** Always true when published; the worker checks it again. */
  advertising: boolean;
  emailSha256: string | null;
  fbp: string | null;
  fbc: string | null;
  gaClientId: string | null;
  /** Google Ads click id; absent on messages published before the Google Ads provider. */
  gclid?: string | null;
  userAgent: string | null;
}

export const academySignedUp = new Topic<AcademySignedUpV1>("academy-signed-up", {
  deliveryGuarantee: "at-least-once",
});

/**
 * `tenancy-job-requested` v1 (row 20.14) — a member queued a large team import; the request
 * returned at once and tenancy's own worker (`teams-import.ts`) runs it in the background as
 * that member (their AuthData, captured server-side at request time — never request input),
 * reporting progress on the notifications job. The CSV is not in the message: it waits in
 * tenancy's cache until the worker claims it. Internal to tenancy: no other subscriber.
 *
 * @internal-job — only this service publishes and subscribes; exempt from event versioning.
 */
export const tenancyJobRequested = new Topic<JobRequestedV1>("tenancy-job-requested", {
  deliveryGuarantee: "at-least-once",
});

/*
 * `tenancy-workflow-tick` — a poke for this service's workflow engine (BL 14.15,
 * workflows.ts) after a run starts outside a request that drives it. No payload beyond the
 * time; a lost poke only delays the work to the one-minute cron.
 */
export interface WorkflowTickV1 {
  version: 1;
  at: string;
}

/** @internal-job — only tenancy subscribes (jobs.ts). */
export const workflowTick = new Topic<WorkflowTickV1>("tenancy-workflow-tick", {
  deliveryGuarantee: "at-least-once",
});

/**
 * `tenancy.realm-host-removed` v1 — an organization or authority host was removed or lost its
 * verification (sign-in by realm, step a). identity ends every session bound to that host
 * (custom-host child sessions) and drops its pending one-time codes. Ids and the host only.
 */
export interface RealmHostRemovedV1 {
  version: 1;
  realmKind: "organization" | "authority";
  /** acc_… or aut_… */
  realmId: string;
  host: string;
  occurredAt: string;
}

export const realmHostRemoved = new Topic<RealmHostRemovedV1>("realm-host-removed", {
  deliveryGuarantee: "at-least-once",
});
