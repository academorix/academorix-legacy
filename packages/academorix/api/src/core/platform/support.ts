/**
 * Support access and in-app help (spec 046) — the contract. Served by `services/platform/support`.
 *
 *   - Support Grants: a member lets Academorix support into their account (`account`), or an
 *     Academy Owner into the academy (`academy`), for 1, 4, 24 or 72 hours or 7 days (24 hours
 *     by default) with a reason;
 *     revocable at any time; special-category data (medical, safeguarding, clinical messages)
 *     stays closed unless the grant's Special Allowance opens it.
 *   - Impersonation Sessions: an operator enters an active grant from the Operator Console; every
 *     request is recorded, payments / payouts / bank details and credentials are refused, and the
 *     apps show a non-dismissible banner from `supportSession().actingFor`.
 *   - Help: articles per route, the Help Centre, contact-support tickets, and the support chat
 *     provider (`support.chat.provider`: none, the only choice, so the apps load no chat).
 *
 * Tenant, operator and grant never come from the client: the server reads them from the session.
 */
import type {
  AcademyPlanId,
  CatalogueCurrency,
  DataRegionId,
  InterimRegionKey,
  Iso,
} from "@academorix/domain";

import type { OperatorFactorReset } from "./operator-recovery";
import type {
  OperatorDslRotaCleared,
  OperatorDslRotaHealth,
  OperatorSafeguardingLeadConfirmations,
  SafeguardingLeadConfirmation,
} from "./safeguarding-lead";

export type SupportGrantScope = "account" | "academy";
export type SupportGrantStatus = "active" | "revoked" | "expired";
/**
 * Allowed grant durations, hours (criterion 1.1). Owner decision P-11 (2026-11-10): 24 hours by
 * default, 7 days (168 hours) at most.
 */
export const SUPPORT_GRANT_HOURS = [1, 4, 24, 72, 168] as const;
export type SupportGrantHours = (typeof SUPPORT_GRANT_HOURS)[number];
/** The duration a new grant starts with (P-11). */
export const SUPPORT_GRANT_DEFAULT_HOURS: SupportGrantHours = 24;
/** The longest grant (P-11): 7 days. */
export const SUPPORT_GRANT_MAX_HOURS: SupportGrantHours = 168;

/** How a duration reads in the picker: whole days past one day (72 → 3 days), else hours. */
export function supportGrantSpan(hours: number): { unit: "hours" | "days"; count: number } {
  return hours > 24 && hours % 24 === 0
    ? { unit: "days", count: hours / 24 }
    : { unit: "hours", count: hours };
}
export const SUPPORT_REASON_MIN = 10;
export const SUPPORT_REASON_MAX = 500;

/** The data classes a Special Allowance opens (named in the second confirmation, 1.6). */
export const SPECIAL_ALLOWANCE_CLASSES = ["medical", "safeguarding", "clinical_messages"] as const;

export interface SupportPersonRef {
  userId: string;
  name: string;
}

export interface SupportGrant {
  id: string;
  scope: SupportGrantScope;
  status: SupportGrantStatus;
  reason: string;
  special: boolean;
  hours: number;
  grantor: SupportPersonRef;
  impersonated: SupportPersonRef;
  tenantId: string | null;
  createdAt: Iso;
  expiresAt: Iso;
  endedAt: Iso | null;
  mine: boolean;
  canRevoke: boolean;
  activity: { sessions: number; lastEnteredAt: Iso | null; lastActionAt: Iso | null };
}

export interface SupportActivityEntry {
  at: Iso;
  operatorName: string;
  method: string;
  route: string;
  service: string;
  outcome: string | null;
  redacted: boolean;
}

export interface SupportActivity {
  grant: SupportGrant;
  sessions: readonly {
    id: string;
    operatorName: string;
    startedAt: Iso;
    endedAt: Iso | null;
    endReason: string | null;
  }[];
  entries: readonly SupportActivityEntry[];
}

/** The Acting-For Marker as the apps see it (drives the Impersonation Banner). */
export interface SupportActingFor {
  operatorUserId: string;
  operatorName: string;
  grantId: string;
  grantScope: string;
  sessionId: string;
  special: boolean;
  expiresAt: Iso;
  memberName: string;
}

export interface SupportSession {
  operator: boolean;
  /**
   * The server's answer to criterion 5.3: this sign-in completed a second factor (TOTP, backup
   * code or passkey), so the Operator Console opens. False whenever `operator` is false.
   */
  operatorFactor: boolean;
  capabilities: readonly string[];
  /** The operator's own name and sign-in email; null when not an operator or inside a session. */
  self: { name: string; email: string | null } | null;
  actingFor: SupportActingFor | null;
  /**
   * The operator session policy for this session (null when not an operator; absent from an
   * older server): `idle` = locked until a second factor is proved again, `expired` = past the
   * operator maximum age (sign in again), `enrol` = one second factor or no unused backup codes
   * (ACA-2764: Ops opens with two factors plus codes). The server refuses every operator route in
   * these states; the Ops app only shows the matching screen and runs its own lock timer.
   */
  operatorSession?: OperatorSessionState | null;
}

export interface OperatorSessionState {
  state: "active" | "idle" | "expired" | "enrol";
  /** When the session passes the operator maximum age. */
  expiresAt: Iso;
  /** The idle timeout in minutes. */
  idleMinutes: number;
  /** A second factor was proved in the last few minutes (a sensitive write would pass now). */
  freshFactor: boolean;
}

/**
 * The stable code of the refusal a sensitive operator write answers without a fresh second
 * factor. The HTTP client's `stepUp` option turns it into the app's confirm dialog and sends the
 * same request again, with the same Idempotency-Key.
 */
export const OPERATOR_STEP_UP_CODE = "operator_step_up_required";
/** The operator session is idle-locked: prove a second factor to continue. */
export const OPERATOR_SESSION_LOCKED_CODE = "operator_session_locked";
/** The operator session passed its maximum age: sign in again. */
export const OPERATOR_SESSION_EXPIRED_CODE = "operator_session_expired";
/**
 * ACA-2764: the operator has one second factor or no unused backup codes. Ops opens with two
 * factors (a passkey and the app, or two passkeys) plus backup codes; the gate asks for the rest.
 */
export const OPERATOR_ENROLMENT_INCOMPLETE_CODE = "operator_enrolment_incomplete";

export interface OperatorTenant {
  id: string;
  name: string;
  slug: string;
  status: string;
  plan: string | null;
  planStatus: string | null;
  trialEndsAt: Iso | null;
  /** ISO 3166-1 alpha-2; null when Academorix provisioned the academy. */
  country: string | null;
  /** The academy's home data region (ADR 0046); `dataRegion(id)` gives its name and flag. */
  dataRegion: DataRegionId;
  createdAt: Iso;
  /** Whether the academy is live (out of setup mode); null when it could not be read. */
  live: boolean | null;
  /** When the academy went live; null in setup, or when it could not be read. */
  liveAt: Iso | null;
  usage: { branches: number | null; athletes: number | null; staffLogins: number | null };
  /** The plan's limits; null = unlimited (or no plan record). */
  limits: { branches: number | null; athletes: number | null; staffLogins: number | null };
  /**
   * Open safeguarding cases and nobody on the safeguarding lead rota (a yes or no, never a case);
   * null when the care service could not say. Drives the "No safeguarding lead" attention item.
   */
  noSafeguardingLead: boolean | null;
  /**
   * ACA-2633 (board OpsAcademies "Monthly"): what the academy pays a month for its plan, integer
   * minor units (a yearly plan spread over 12, as the MRR tile counts it; show with `formatMoney`);
   * `amountMinor` 0 while it is not billed. Null when billing could not be read; absent on older
   * answers and on the academy page's own tenant.
   */
  monthly?: { amountMinor: number; currency: string } | null;
  /** When anyone in the academy was last active (a time only, never who); null when unknown. */
  lastActiveAt?: Iso | null;
  /** The organization's owner as a name only (founding owner first); null when none is known. */
  owner?: { userId: string; name: string } | null;
  /** The founding offer key the academy holds (L13), or null without one. */
  foundingOffer?: string | null;
}

/** An academy owner on the ops console: a name and a masked address only. */
export interface OperatorOwner {
  userId: string;
  name: string;
  emailMasked: string;
  emailVerified: boolean;
}

/**
 * Where an operator action came from (ACA-2446): "assistant" = the operator confirmed it on an
 * Ops assistant card (the trail shows "AI suggested"). A mark only; it grants nothing.
 */
export type OperatorActionOrigin = "assistant";

/** A note or an operator action (with its reason) on one academy. */
export interface OperatorLogEntry {
  id: string;
  kind: "note" | "action";
  action: string | null;
  body: string;
  operatorName: string;
  at: Iso;
  /** ACA-2446: "assistant" when confirmed on an Ops assistant card; null or absent = typed. */
  origin?: OperatorActionOrigin | null;
}

export type OperatorFlagValue = boolean | number | string | null;

export interface OperatorStaff extends OperatorOwner {
  role: "admin" | "finance";
}

/** The ops console's academy page (feedback #62): counts, plan, billing, owners, trail. */
export interface OperatorTenantDetail {
  tenant: OperatorTenant;
  subscription: OperatorSubscription | null;
  payments: OperatorPayments | null;
  owners: readonly OperatorOwner[];
  /** Admin and finance members (a person holding both appears twice). */
  staff: readonly OperatorStaff[];
  flags: readonly { key: string; value: OperatorFlagValue; updatedAt: Iso }[];
  grants: readonly OperatorGrant[];
  log: readonly OperatorLogEntry[];
  /** The operator who marked the academy live from ops; null when it went live another way. */
  liveMarkedBy: { operatorName: string; at: Iso } | null;
  /** The founding offer the academy holds (backlog L13), or null without one. */
  offer: OperatorFoundingOffer | null;
  /** The data processing agreement the academy accepted (read-only), or null when none is recorded. */
  dpa: OperatorDpaAcceptance | null;
  /** The academy's business type and the modules added to it (ACA-2583); null when tenancy could not say. */
  typeModules: OperatorTypeModules | null;
  /**
   * ACA-2634 (board OpsAcademy tiles): AI credits and text messages used this month. Absent on older
   * answers; each tile is null when its service could not say.
   */
  usageCounters?: OperatorUsageCounters;
  /**
   * ACA-2634 (board OpsAcademy Subscription card and Recent payments): the price the academy pays,
   * its held price and card, and its own subscription invoices. Null when billing could not say;
   * absent on older answers.
   */
  billing?: OperatorBillingCard | null;
  /**
   * Stacking governance for this academy (ACA-2492): its add-ons against every higher plan that
   * includes them, and the Ops exception in force. Null when the server could not read it.
   */
  stacking: OperatorStacking | null;
}

/**
 * The academy page's usage tiles (ACA-2634). Counts only, never a member or a message.
 * `aiCredits`: credits this month in the unit that applies (`allowance` null = unlimited).
 * `texts`: SMS sent on Academorix's own account this month that count toward the plan's allowance
 * (`limit` null = unlimited); `ownAccount` = the academy sends on its own provider account (its own
 * bill, never limited). Both reset at `resetsAt` (00:00 UTC on the 1st).
 */
export interface OperatorUsageCounters {
  aiCredits: {
    tokenPriced: boolean;
    used: number;
    allowance: number | null;
    remaining: number | null;
    resetsAt: Iso;
  } | null;
  texts: { used: number; limit: number | null; ownAccount: boolean; resetsAt: Iso } | null;
}

/**
 * The academy's Academorix subscription on the ops console (ACA-2634). Money in integer minor
 * units (show with `formatMoney`). `price.heldListMinor` is the list price in force when the
 * academy keeps an older, different price (held until `heldUntil`, a `YYYY-MM-DD` day, when set).
 * A card is its brand word, last four and expiry only.
 */
export interface OperatorBillingCard {
  configured: boolean;
  price: {
    amountMinor: number;
    currency: string;
    interval: "month" | "year";
    heldListMinor: number | null;
    heldUntil: string | null;
  } | null;
  card: { brand: string; last4: string; expMonth: number; expYear: number } | null;
  /** Newest first, drafts left out; null when Stripe could not be read. */
  invoices: readonly OperatorInvoice[] | null;
}

/** One of the academy's own Academorix subscription invoices (Stripe's number, status, amounts). */
export interface OperatorInvoice {
  id: string;
  number: string | null;
  /** paid · open · uncollectible · void */
  status: string;
  amountDue: { amountMinor: number; currency: string };
  amountPaid: { amountMinor: number; currency: string };
  createdAt: Iso;
  /** Stripe's hosted invoice page (https); null when there is none. */
  hostedUrl: string | null;
}

/**
 * "Modules added to this type" (ACA-2583, CTO ruling 2): the academy's business type and each
 * module the type leaves out (catalogue order), with whether an operator added it back for this
 * academy. The server's type rule and the Member Config follow `added` at once.
 */
export interface OperatorTypeModules {
  businessType: string;
  businessTypeLabel: string;
  modules: readonly { key: string; label: string; added: boolean }[];
}

/**
 * One higher plan that includes some of the academy's paid add-ons (ACA-769 / ACA-2492). Amounts
 * are integer minor units of `currency`, the academy's own quote: show with `formatMoney`.
 */
export interface OperatorStackingOffer {
  plan: string;
  /** Catalogue add-on ids (`ADD_ONS` in `@academorix/domain`), catalogue order. */
  addOns: readonly string[];
  /** What those add-ons cost a month on the academy's plan. */
  stackedMonthlyMinor: number;
  /** How much more the higher plan costs a month (never below 0). */
  gapMonthlyMinor: number;
  /** The higher plan's monthly price as quoted to the academy (Enterprise: its "from" price). */
  planMonthlyMinor: number;
  /** The add-ons cost at least the step up: upgrading is the better deal. */
  passesGap: boolean;
  currency: string;
}

/**
 * An Ops stacking exception in force (ACA-2492): until `endsAt` the academy is shown no comparison
 * on Settings > Plan or at checkout. Display only. `setByName` is null when the operator's account
 * is gone.
 */
export interface OperatorStackingException {
  reason: string;
  endsAt: Iso;
  setAt: Iso;
  setByName: string | null;
}

/** An academy's stacking governance as Ops sees it (ACA-2492). */
export interface OperatorStacking {
  /** The plan the add-ons are priced on; null when there is nothing to compare. */
  plan: string | null;
  /**
   * The comparison the academy itself sees now on Settings > Plan and at checkout (self-serve
   * plans only). Null when it sees none: an exception runs, or only a plan it can't choose itself
   * (Enterprise) includes the add-ons.
   */
  shown: OperatorStackingOffer | null;
  /** Every higher plan that includes at least one of the add-ons, cheapest first, Enterprise included. */
  offers: readonly OperatorStackingOffer[];
  exception: OperatorStackingException | null;
}

/**
 * The data processing agreement an academy accepted, as Ops shows it (read-only). `version` is
 * "v1.0", or "v1.0 (pre-record)" for an academy founded before acceptance was recorded (`preRecord`;
 * then `acceptedAt` and `acceptedByName` are null). `acceptedByName` is the member who accepted it
 * at sign-up; null when that account no longer exists.
 */
export interface OperatorDpaAcceptance {
  version: string;
  preRecord: boolean;
  acceptedAt: Iso | null;
  acceptedByName: string | null;
}

/**
 * An academy's founding offer as the operator sees it (L13, ACA-2135). `monthly` is the price during
 * the offer in integer minor units (0 while it is free; show with `formatMoney`). `lockedUntil` is
 * when the free months end and `firstChargeAt` when the first charge at list price falls.
 * `notApplicable`: `lock_ended` means the free months are over (`no_price_for_market` is kept for
 * older answers). While `firstCheckoutDone` (a subscription, or a checkout opened in the last 24
 * hours), the offer can't be set or cleared.
 */
export interface OperatorFoundingOffer {
  key: string;
  applies: boolean;
  notApplicable: "no_price_for_market" | "lock_ended" | null;
  lockedUntil: Iso | null;
  monthly: { amountMinor: number; currency: string } | null;
  firstChargeAt: Iso | null;
  firstCheckoutDone: boolean;
}

/**
 * The Founding Academies offer for the operator (ACA-2135): places used / places total, whether a
 * grant would be refused (`full`), and the terms in force (Ops-global settings).
 */
export interface OperatorFoundingPlaces {
  key: string;
  used: number;
  total: number;
  full: boolean;
  plan: string;
  freeMonths: number;
  /** Monthly price during the offer, integer minor units of the academy's currency (0 = free). */
  monthlyPriceMinor: number;
  noticeDays: number;
}

export type OperatorLeadStage = "setup" | "exploring" | "activated" | "lapsed";

export interface OperatorLead {
  tenantId: string;
  name: string;
  slug: string;
  country: string | null;
  createdAt: Iso;
  stage: OperatorLeadStage;
  planStatus: string | null;
  trialEndsAt: Iso | null;
  athletes: number | null;
  staffLogins: number | null;
}

export interface OperatorFlag {
  key: string;
  kind: string;
  type: string;
  label: string;
  default: boolean | number | string;
  override: OperatorFlagValue;
  tenantOverridable: boolean;
  plans: readonly string[] | null;
  /** An attestation flag's statement, status and newest record (ACA-2587); null for the rest. */
  attestation: OperatorAttestation | null;
}

/**
 * current: on, attested at the version in force · legacy: on before versioning, nobody named ·
 * stale: on, but the statement changed, so it reads off until confirmed again · off.
 */
export type OperatorAttestationStatus = "current" | "legacy" | "stale" | "off";

/**
 * An attestation flag (ACA-2587): what switching it on confirms, and who confirmed which version
 * when. Ids, versions and times only.
 */
export interface OperatorAttestation {
  /** The document it is about (repository path). */
  document: string;
  /** The version in force: what switching it on now confirms (sent as `attestedVersion`). */
  version: string;
  /** The statement confirmed, in English, exactly as shown (never translated). */
  statement: string;
  status: OperatorAttestationStatus;
  /** The newest record; null when there is none (never attested, or legacy). */
  record: {
    id: string;
    state: "attested" | "withdrawn";
    version: string;
    /** The operator (`usr_…`). */
    actorUserId: string;
    at: Iso;
  } | null;
}

/** The platform status: an operational banner (`message`) or maintenance. */
export interface OperatorAnnouncement {
  state: "operational" | "maintenance";
  message: string | null;
  until: Iso | null;
}

/** One hourly health sample (I3): counts and the platform state word only; null = unknown. */
export interface OperatorHealthSample {
  sampledAt: Iso;
  platform: "operational" | "maintenance" | null;
  failedDeliveries: number | null;
  overdueQueued: number | null;
  failedJobs: number | null;
  openTickets: number | null;
}

export interface OperatorHealth {
  environment: string;
  deployId: string;
  revision: string;
  checkedAt: Iso;
  deliveries: {
    failed24h: readonly { channel: string; count: number }[];
    overdueQueued: number;
    failedJobs24h: readonly { kind: string; count: number }[];
  } | null;
  platform: OperatorAnnouncement | null;
  openTickets: number | null;
  /** The latest App Store review academy run; null when none ran (or it could not be read). */
  reviewSeed: OperatorReviewSeedRun | null;
  /** ACA-721: the SMS Verify code length check; null when it could not be read. */
  smsCode: OperatorSmsCodeCheck | null;
}

/** The SMS Verify code length identity last read (ACA-721). Lengths and a time only. */
export interface OperatorSmsCodeCheck {
  /** The length read from SMS Verify; null before a read succeeded. */
  codeLength: number | null;
  /** What the phone sign-in expects (six). */
  expected: number;
  /** Whether the length read is the expected one; null while nothing was read. */
  matches: boolean | null;
  /** The length the phone challenge tells the apps' code fields. */
  announced: number;
  checkedAt: Iso | null;
}

/** One review-academy seed run: progress, each step's summary, and the error (no personal data). */
export interface OperatorReviewSeedRun {
  runId: string;
  status: "queued" | "running" | "succeeded" | "failed";
  requestedAt: Iso;
  finishedAt: Iso | null;
  currentStep: string | null;
  stepsDone: number;
  stepsTotal: number | null;
  error: string | null;
  steps: readonly { name: string; ok: boolean; detail: string }[];
}

/** One operator action on an academy: always a reason (10–500 characters, audited). */
export interface OperatorTenantActionInput {
  idempotencyKey: string;
  id: string;
  reason: string;
}

/** What an operator does with a `country_mismatch` billing review (row 20.17). */
export const COUNTRY_REVIEW_ACTIONS = ["clear", "requote", "set_country"] as const;
export type CountryReviewAction = (typeof COUNTRY_REVIEW_ACTIONS)[number];

/** One academy's plan + Stripe Billing state (ops console, ADR-0015). No person, no Stripe id. */
export interface OperatorSubscription {
  tenantId: string;
  name: string;
  slug: string;
  plan: string | null;
  planStatus: string | null;
  trialEndsAt: Iso | null;
  interval: string | null;
  billingStatus: string | null;
  currentPeriodEnd: Iso | null;
  cancelAtPeriodEnd: boolean;
  lastPaymentFailedAt: Iso | null;
  /** `country_mismatch` while ops must review the billing country (row 20.17). */
  reviewFlag?: string | null;
  reviewNote?: string | null;
  /** The billing currency once quoted; null before the first checkout. */
  currency?: string | null;
  /** When the billing record was opened (checkout started); null before checkout. */
  billingStartedAt?: Iso | null;
}

/** One UTC month of the growth series: counts only, no academy or person. */
export interface OperatorGrowthMonth {
  /** `YYYY-MM`. */
  month: string;
  signups: number;
  academies: number;
  billingStarted: number;
  billedTotal: number;
}

export interface OperatorGrowth {
  months: readonly OperatorGrowthMonth[];
  earlierSignups: number;
}

/** Revenue tiles over customer academies; money in minor units of `currency` (base plan price only). */
export interface OperatorRevenueSummary {
  currency: string;
  mrrMinor: number;
  arrMinor: number;
  customers: number;
  trialing: number;
  trialsEndingSoon: number;
  paying: number;
  readOnly: number;
  pastDue: number;
  cancelling: number;
  /** Subscriptions that ended (Stripe `canceled` / `incomplete_expired`). */
  churned: number;
}

/** Per-currency totals of succeeded direct charges and Academorix's application fees (minor units). */
export interface OperatorFeeTotal {
  currency: string;
  charges: number;
  chargedMinor: number;
  feeMinor: number;
}

/** One academy's Academorix Pay state (ops console Payments, ADR-0015). No person, no full Stripe id. */
export interface OperatorPayments {
  tenantId: string;
  name: string;
  slug: string;
  connectState: "not_started" | "onboarding" | "restricted" | "active";
  /** `acct_…1234` (last 4 only). */
  accountRef: string | null;
  country: string | null;
  chargesEnabled: boolean;
  payoutsEnabled: boolean;
  currentlyDueCount: number;
  /** Stripe's requirement keys still due (names such as `external_account`, never a value). */
  currentlyDue: readonly string[];
  /** When the connected account last changed (the due list is as of then). */
  connectUpdatedAt: Iso | null;
  /** Last 30 days; fees gross of refunds. */
  fees30d: readonly OperatorFeeTotal[];
  openDisputes: number;
  nextEvidenceDueBy: Iso | null;
  /** False when the academy's payments could not be read. */
  available: boolean;
}

export interface OperatorPaymentsSummary {
  academies: number;
  active: number;
  pending: number;
  notStarted: number;
  openDisputes: number;
  /** Academies with dispute evidence due within 3 days. */
  evidenceDueSoon: number;
  fees30d: readonly OperatorFeeTotal[];
}

/** One currency of an academy's Stripe balance, as Stripe reports it now. */
export interface OperatorBalanceLine {
  currency: string;
  /** Ready to pay out. */
  availableMinor: number;
  /** Charged, not yet settled. */
  pendingMinor: number;
}

/** One payout to the academy's bank: amount, status and dates only. */
export interface OperatorPayout {
  /** `po_…1234` (last 4 only). */
  ref: string;
  amountMinor: number;
  currency: string;
  /** Stripe's payout status: paid · pending · in_transit · canceled · failed. */
  status: string;
  /** `YYYY-MM-DD`: the day the bank should have it. */
  arrivalDate: string;
  createdAt: Iso;
}

/**
 * One academy's live Stripe balance and recent payouts (ops console, row 20.19). Read-only;
 * no bank detail. Each read is recorded in the operator trail.
 */
export interface OperatorTenantPayments {
  tenantId: string;
  connectState: "not_started" | "onboarding" | "restricted" | "active";
  accountRef: string | null;
  payoutsEnabled: boolean;
  /** False when there is no connected account or Stripe could not be read just now. */
  live: boolean;
  balances: readonly OperatorBalanceLine[];
  /** Newest first, at most 25. */
  payouts: readonly OperatorPayout[];
  fetchedAt: Iso;
}

/** How an add-on stands on an academy's plan (`ADD_ONS[…].perPlan` in `@academorix/domain`). */
export type OperatorAddOnOnPlan = "included" | "price" | "contract" | "not_sold";

/** Who started a running add-on: the academy's purchase, an Ops grant, a contract or a trial. */
export type OperatorAddOnSource = "purchase" | "operator" | "contract" | "trial";

/**
 * One catalogue add-on on an academy's Ops page (ACA-2501). The server decides `grantable` and
 * `endable` (roster `billing` still checked on every write).
 */
export interface OperatorAddOn {
  id: string;
  /** The catalogue name in English. */
  name: string;
  active: boolean;
  since: Iso | null;
  source: OperatorAddOnSource | null;
  /** Not running: when its last stretch ended. */
  endedAt: Iso | null;
  /** Running with an end already set: it runs until then. */
  endsAt: Iso | null;
  /** Null when the academy has no known plan. */
  onPlan: OperatorAddOnOnPlan | null;
  grantable: boolean;
  endable: boolean;
}

/** `GET /support/operator/tenants/:id/add-ons` (ACA-2501). */
export interface OperatorTenantAddOns {
  tenantId: string;
  plan: string | null;
  addOns: readonly OperatorAddOn[];
}

export interface OperatorGrant {
  id: string;
  scope: SupportGrantScope;
  tenantId: string | null;
  tenantName: string | null;
  grantorName: string;
  impersonatedName: string;
  reason: string;
  special: boolean;
  expiresAt: Iso;
}

/** Active, Ended (someone ended it) or Expired (its time ran out) - ACA-2638. */
export type SupportSessionState = "active" | "ended" | "expired";

/** The lengths an operator picks when starting a session from Ops (minutes). Written out (Encore types rule). */
export type OpsSessionMinutes = 30 | 60 | 240;
export const OPS_SESSION_MINUTES = [30, 60, 240] as const satisfies readonly OpsSessionMinutes[];

/**
 * One support session in the Ops sessions list (ACA-2638, ACA-3951, board OpsSupport). Never a
 * record the operator opened: only the count of requests served.
 */
export interface OperatorSession {
  id: string;
  grantId: string;
  scope: SupportGrantScope;
  tenantId: string | null;
  tenantName: string | null;
  operatorName: string;
  /** The caller's own session (they may continue or end it). */
  mine: boolean;
  memberName: string;
  /** The operator's reason (sessions started from Ops); null for console entries. */
  reason: string | null;
  startedFrom: "console" | "ops";
  /** The grant includes medical and safeguarding pages. */
  special: boolean;
  startedAt: Iso;
  expiresAt: Iso;
  endedAt: Iso | null;
  state: SupportSessionState;
  /** Requests served in the session. */
  pages: number;
}

/** The Ops sessions list: the last `days` days, newest first. */
export interface OperatorSessions {
  sessions: readonly OperatorSession[];
  days: number;
  /** `support.opsSessions` is on and the caller holds `support`: Start a session and Export. */
  canStart: boolean;
}

/** One page opened in a session; medical and safeguarding routes show their service only. */
export interface OperatorSessionPage {
  at: Iso;
  method: string;
  route: string;
  service: string;
  outcome: string | null;
  redacted: boolean;
}

/** "What the academy sees": one session and the pages opened in it (newest first). */
export interface OperatorSessionDetail {
  session: OperatorSession;
  pages: readonly OperatorSessionPage[];
}

/** A session started from Ops: no token (the console continues it). */
export interface StartedOperatorSession {
  sessionId: string;
  grantId: string;
  tenantId: string | null;
  memberName: string;
  expiresAt: Iso;
}

/** The session log as CSV; the operator trail records the count. */
export interface OperatorSessionLogExport {
  csv: string;
  count: number;
  fileName: string;
}

export interface EnteredSupportSession {
  sessionId: string;
  /** A bearer credential for the impersonated member: memory / sessionStorage only, never logged. */
  token: string;
  expiresAt: Iso;
  grantId: string;
  memberName: string;
}

export interface HelpArticle {
  id: string;
  title: string;
  /** One line shown under the title; null when the topic has none. */
  summary: string | null;
  url: string;
}

export interface HelpForRoute {
  route: string;
  articles: readonly HelpArticle[];
  /** "" while no Help Centre address is set (ACA-2124): show no Help Centre link or articles. */
  helpCentreUrl: string;
  /** "" likewise. */
  searchUrl: string;
}

/** Which sign-in screen the slides are for. */
export type SignInSlidesContext = "signin" | "signup";

/** One served sign-in slide (ACA-757): the console's `SignInSlides` shape, read by `readSignInSlides`. */
export interface ServedSignInSlide {
  /** The Studio document's slug (also the analytics `slide_id`). */
  id: string;
  /** One of the console's scenes: "coach" | "family" | "front_desk" | "owner" | "trial" | "founding". */
  scene: string;
  title: string;
  /** "" when the document has none. */
  body: string;
  /** `YYYY-MM-DD` or null. */
  from: string | null;
  /** `YYYY-MM-DD` or null. */
  until: string | null;
}

/** `GET /public/console-content`: empty = show the built-in slides (flag off, nothing published, CDN down). */
export interface ServedSignInSlides {
  context: SignInSlidesContext;
  slides: readonly ServedSignInSlide[];
}

/** One "What's new" note from the Studio (ACA-757). */
export interface WhatsNewNote {
  id: string;
  title: string;
  summary: string;
  /** `YYYY-MM-DD`. */
  publishedAt: string;
  /** An https link to the full note, or null. */
  href: string | null;
}

/** `GET /support/whats-new`: empty = show the built-in release notes. */
export interface WhatsNewNotes {
  notes: readonly WhatsNewNote[];
}

export const SUPPORT_TICKET_CATEGORIES = [
  "question",
  "problem",
  "billing",
  "account",
  "feature_request",
  "other",
] as const;
export type SupportTicketCategory = (typeof SUPPORT_TICKET_CATEGORIES)[number];

export interface SupportTicketInput {
  idempotencyKey: string;
  surface: "console" | "mobile";
  route: string;
  category: SupportTicketCategory;
  message: string;
  appVersion: string;
  locale: string;
  screenshotRef?: string | null;
}

export interface SupportTicket {
  id: string;
  createdAt: Iso;
  status: string;
}

/** Ticket lifecycle (row 2.50): open → waiting_on_member → resolved → closed (final). */
export const SUPPORT_TICKET_STATUSES = ["open", "waiting_on_member", "resolved", "closed"] as const;
export type SupportTicketStatus = (typeof SUPPORT_TICKET_STATUSES)[number];
/** Server limit on one reply. */
export const SUPPORT_TICKET_MESSAGE_MAX = 5000;

/*
 * Platform incidents (R1-108d, ACA-1054; boards OpsIncidents, OpsIncident): an outage or a
 * degradation of Academorix itself, declared and updated by operators in Ops. Operators read them;
 * the public status page stays on Better Stack. The words may be read outside Ops one day, so they
 * carry no personal data: `platformIncidentTextProblem` refuses an email address, a phone number
 * or a person's id, on the server and in the form.
 */
export const PLATFORM_INCIDENT_SEVERITIES = ["minor", "major", "critical"] as const;
export type PlatformIncidentSeverity = (typeof PLATFORM_INCIDENT_SEVERITIES)[number];
/** In the order an incident usually moves through them; `resolved` closes it. */
export const PLATFORM_INCIDENT_STATUSES = [
  "investigating",
  "identified",
  "monitoring",
  "resolved",
] as const;
export type PlatformIncidentStatus = (typeof PLATFORM_INCIDENT_STATUSES)[number];
/** The parts of the platform an incident can affect. */
export const PLATFORM_INCIDENT_AREAS = [
  "api",
  "console",
  "mobile",
  "websites",
  "payments",
  "notifications",
  "video",
  "ops",
] as const;
export type PlatformIncidentArea = (typeof PLATFORM_INCIDENT_AREAS)[number];
/** Which incidents a list asks for (open = not resolved). */
export const PLATFORM_INCIDENT_STATES = ["open", "resolved", "all"] as const;
export type PlatformIncidentState = (typeof PLATFORM_INCIDENT_STATES)[number];
export const PLATFORM_INCIDENT_TITLE_MAX = 120;
export const PLATFORM_INCIDENT_BODY_MAX = 2000;

const INCIDENT_EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/;
const INCIDENT_PERSON_ID = /\b(?:ath|per|usr|stf|enr|doc|dcs|gdn)_[A-Za-z0-9_-]+/;
const INCIDENT_DATE_OR_TIME = /\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}:\d{2}(?::\d{2})?\b/g;
const INCIDENT_DIGIT_RUN = /\+?\d[\d\s().-]*\d/g;
/** A run of this many digits (spaces, dots, dashes and brackets between them) reads as a phone number. */
const INCIDENT_PHONE_DIGITS = 9;

/**
 * Why an incident's words may not be kept, or null when they may: an email address, a phone
 * number (nine digits or more in one run; dates and times of day are not counted) or a person's
 * public id (athlete, person, user, staff, enrolment, document, consent, guardian). Pure.
 */
export function platformIncidentTextProblem(text: string): "email" | "phone" | "person_id" | null {
  if (INCIDENT_EMAIL.test(text)) return "email";
  if (INCIDENT_PERSON_ID.test(text)) return "person_id";
  const rest = text.replace(INCIDENT_DATE_OR_TIME, " ");
  for (const m of rest.matchAll(INCIDENT_DIGIT_RUN))
    if (m[0].replace(/\D/g, "").length >= INCIDENT_PHONE_DIGITS) return "phone";
  return null;
}

/** One update an operator posted on a platform incident (the first one is the declaration). */
export interface PlatformIncidentUpdate {
  /** evt_… */
  id: string;
  status: PlatformIncidentStatus;
  severity: PlatformIncidentSeverity;
  body: string;
  postedByName: string;
  postedAt: Iso;
}

/** A platform incident; its status and severity are those of its latest update. */
export interface PlatformIncident {
  /** inc_… */
  id: string;
  title: string;
  severity: PlatformIncidentSeverity;
  status: PlatformIncidentStatus;
  areas: readonly PlatformIncidentArea[];
  declaredByName: string;
  declaredAt: Iso;
  updatedAt: Iso;
  resolvedAt: Iso | null;
  updateCount: number;
}

/*
 * Ops proposals (R1-32c, ACA-1015; board OpsProposal): what Academorix offers one lead academy,
 * written by sales in Ops from the calculator's quote (the catalogue's own rater) and moved
 * draft -> sent -> accepted / declined, or withdrawn. A proposal keeps the quote as it was rated
 * when it was written (the charges, the price book version), so a later price change never alters
 * an offer already made. Accepting records the academy's yes; it changes no plan (the plan is
 * changed on the academy's page, as today). The note may be pasted to the academy, so it carries
 * no personal data (`opsProposalTextProblem`, the incidents rule), on the server and in the form.
 */
export const OPS_PROPOSAL_STATUSES = [
  "draft",
  "sent",
  "accepted",
  "declined",
  "withdrawn",
] as const;
export type OpsProposalStatus = (typeof OPS_PROPOSAL_STATUSES)[number];
/** Which proposals a list asks for: open = draft or sent; closed = the other three. */
export const OPS_PROPOSAL_STATES = ["open", "closed", "all"] as const;
export type OpsProposalState = (typeof OPS_PROPOSAL_STATES)[number];
/** How a quoted charge is billed (the calculator's cadences). */
export const OPS_PROPOSAL_CADENCES = ["period", "monthly", "yearly", "once"] as const;
export type OpsProposalCadence = (typeof OPS_PROPOSAL_CADENCES)[number];
export const OPS_PROPOSAL_PERIODS = ["month", "year"] as const;
export type OpsProposalPeriod = (typeof OPS_PROPOSAL_PERIODS)[number];
export const OPS_PROPOSAL_NOTE_MAX = 1000;
/** A proposal is valid for at most this many days from the day it is written. */
export const OPS_PROPOSAL_VALID_DAYS_MAX = 180;
export const OPS_PROPOSAL_CHARGES_MAX = 60;
/** The most of any count (athletes, academies, branches, staff logins, add-on units). */
export const OPS_PROPOSAL_COUNT_MAX = 100_000;
/** The largest single charge, in minor units (ten million in the currency). */
export const OPS_PROPOSAL_CHARGE_MAX_MINOR = 1_000_000_000;

/** Where a proposal may move from each status; accepted, declined and withdrawn are final. */
export const OPS_PROPOSAL_MOVES: Readonly<Record<OpsProposalStatus, readonly OpsProposalStatus[]>> =
  {
    draft: ["sent", "withdrawn"],
    sent: ["accepted", "declined", "withdrawn"],
    accepted: [],
    declined: [],
    withdrawn: [],
  };

/** Why a proposal note may not be kept (email, phone, person id), or null: the incidents rule. */
export const opsProposalTextProblem = (text: string): "email" | "phone" | "person_id" | null =>
  platformIncidentTextProblem(text);

/** One quoted charge: the calculator's line key, how it is billed, its amount in that cadence. */
export interface OpsProposalCharge {
  key: string;
  cadence: OpsProposalCadence;
  amountMinor: number;
}

/** A held add-on and its units (0 for a flat one). */
export interface OpsProposalAddOn {
  id: string;
  units: number;
}

/** The totals of a quote, the calculator's sums. Pure; the server stores what this answers. */
export interface OpsProposalTotals {
  /** Charged with each billing period (a month, or a year). */
  periodMinor: number;
  /** Usage billed every month. */
  monthlyMinor: number;
  /** Charged once a year whatever the period. */
  yearlyMinor: number;
  /** Charged once. */
  onceMinor: number;
  /** Everything recurring over a year (the one-off excluded). */
  perYearMinor: number;
}

export function opsProposalTotals(
  charges: readonly OpsProposalCharge[],
  period: OpsProposalPeriod,
): OpsProposalTotals {
  const sum = (c: OpsProposalCadence) =>
    charges.reduce((s, x) => (x.cadence === c ? s + x.amountMinor : s), 0);
  const periodMinor = sum("period");
  const monthlyMinor = sum("monthly");
  const yearlyMinor = sum("yearly");
  return {
    periodMinor,
    monthlyMinor,
    yearlyMinor,
    onceMinor: sum("once"),
    perYearMinor:
      (period === "year" ? periodMinor : periodMinor * 12) + monthlyMinor * 12 + yearlyMinor,
  };
}

/** A proposal to one lead academy (`opr_…`). Money is integer minor units of `currency`. */
export interface OpsProposal extends OpsProposalTotals {
  /** opr_… */
  id: string;
  /** The lead academy (ten_…). */
  tenantId: string;
  /** The academy's name when the proposal was written. */
  academyName: string;
  /** The plan sales chose. */
  plan: AcademyPlanId;
  /** The plan the quote bills (the best-price rule may move it up). */
  billedPlan: AcademyPlanId;
  period: OpsProposalPeriod;
  currency: CatalogueCurrency;
  athletes: number;
  academies: number;
  branches: number;
  staffLogins: number;
  addOns: readonly OpsProposalAddOn[];
  /** The price book version the quote was rated at. */
  priceBookVersion: string;
  charges: readonly OpsProposalCharge[];
  /** The last day the offer stands (YYYY-MM-DD). */
  validUntil: string;
  note: string | null;
  status: OpsProposalStatus;
  createdByName: string;
  createdAt: Iso;
  updatedAt: Iso;
  sentAt: Iso | null;
  /** When it was accepted, declined or withdrawn. */
  closedAt: Iso | null;
}

/** One step in a proposal's history (the first is its writing, as a draft). */
export interface OpsProposalEvent {
  /** evt_… */
  id: string;
  status: OpsProposalStatus;
  note: string | null;
  byName: string;
  at: Iso;
}

/** A ticket in "My requests" (own; owners / admins also see the academy's). */
export interface SupportTicketSummary {
  id: string;
  status: SupportTicketStatus;
  category: SupportTicketCategory;
  surface: string;
  route: string;
  /** First 120 characters of the opening message. */
  preview: string;
  createdAt: Iso;
  updatedAt: Iso;
  closedAt: Iso | null;
  mine: boolean;
  /** The server's answer — never recomputed on the client. */
  can: { reply: boolean; close: boolean };
}

export interface SupportTicketMessage {
  id: string;
  authorKind: "member" | "operator";
  authorName: string;
  body: string;
  /** platform/files ids, never URLs. */
  fileRefs: readonly string[];
  createdAt: Iso;
}

export interface SupportTicketDetail {
  ticket: SupportTicketSummary;
  /** Oldest first; the opening message is the first entry. */
  messages: readonly SupportTicketMessage[];
  /** Files support asked for in this thread (ACA-949), oldest first. */
  fileRequests: readonly SupportFileRequest[];
}

/**
 * A file support asked for inside a request (ACA-949). The ask is the operator's message
 * `messageId` in the thread; this carries ids only. The member answers with their own private
 * `support_file` upload (`useSendRequestedFile`); support reads it through the request only.
 */
export interface SupportFileRequest {
  /** sfq_… */
  id: string;
  /** The operator's message (stm_…) that asks for it. */
  messageId: string;
  status: "open" | "sent";
  /** The sent file (fil_…); null while open. */
  fileId: string | null;
  createdAt: Iso;
  sentAt: Iso | null;
}

/** One request an academy API key made (ACA-949): the route template, never ids or a query. */
export interface ApiKeyRequestEntry {
  /** evt_… */
  id: string;
  at: Iso;
  method: string;
  /** `/people/athletes/:id`: every path value back to its name. */
  route: string;
  status: number;
  latencyMs: number;
}

/** A key's requests meter: counts over the kept log (90 days). */
export interface ApiKeyRequestMeter {
  last24h: number;
  last30d: number;
  /** Answered 4xx or 5xx in the last 30 days. */
  failed30d: number;
}

export interface ApiKeyRequests {
  entries: readonly ApiKeyRequestEntry[];
  nextCursor: string | null;
  meter: ApiKeyRequestMeter;
}

/** Premium support routing (ACA-949): whether the academy holds the `premium_support` add-on. */
export interface SupportRouting {
  premium: boolean;
  /** How it holds it (`plan`, `purchased`, `trial`, `operator_grant`); null without. */
  via: string | null;
}

/** One version of an academy starter policy text (a template with placeholders), draft or approved. */
export interface OperatorStarterVersion {
  version: number;
  /** Names the exact text: send it back with an approval (an edit since is refused). */
  etag: string;
  status: "draft" | "approved";
  body: string;
  changeNote: string;
  /** usr_… who last edited the draft. */
  draftedBy: string;
  draftedByName: string;
  draftedAt: Iso;
  /** Who recorded counsel's approval ("" for a draft). */
  approvedBy: string | null;
  approvedByName: string;
  approvedAt: Iso | null;
  counselName: string | null;
  counselReference: string | null;
}

export type StarterPolicyKind = "terms" | "refund" | "privacy";

/** One kind's starter text: the code's seed, the waiting draft and the approved versions. */
export interface OperatorStarterKind {
  kind: StarterPolicyKind;
  /** The code's wording (a template): served while no version is approved. */
  seed: string;
  draft: OperatorStarterVersion | null;
  /** The approved version academies get now; null = the seed. */
  active: OperatorStarterVersion | null;
  /** Approved versions, newest first. */
  history: readonly OperatorStarterVersion[];
}

export interface OperatorStarterPolicies {
  /** Put in front of every text by the code; a record cannot remove it. */
  notice: string;
  /** The words a template may use in braces. */
  placeholders: readonly string[];
  kinds: readonly OperatorStarterKind[];
  /** The caller may write (roster `platform_config`); the server re-checks. */
  canEdit: boolean;
}

/** One version of the platform's default wording for a notification (draft, published or withdrawn). */
export interface OperatorCopyVersion {
  version: number;
  status: "draft" | "published" | "withdrawn";
  subject: string | null;
  body: string;
  changeNote: string;
  editedBy: string;
  editedByName: string;
  editedAt: Iso;
  publishedBy: string | null;
  publishedByName: string;
  publishedAt: Iso | null;
  /** The text filled with the sample values. */
  preview: { subject: string | null; body: string };
}

/** One channel of a notification in one language: what is served, what waits, what was. */
export interface OperatorCopyChannel {
  channel: "push" | "sms" | "whatsapp" | "email";
  hasSubject: boolean;
  /** False where the wording is fixed by the privacy rules (`fixedReason`). */
  editable: boolean;
  fixedReason: "email_fixed" | "text_fixed" | null;
  draft: OperatorCopyVersion | null;
  /** What academies without their own copy get now; null = the code's text. */
  published: OperatorCopyVersion | null;
  history: readonly OperatorCopyVersion[];
}

export interface OperatorCopyDetail {
  key: string;
  locale: "en" | "ar" | "ru";
  name: string;
  description: string;
  variables: readonly { name: string; sample: string }[];
  channels: readonly OperatorCopyChannel[];
  /** The caller may write (roster `platform_config`); the server re-checks. */
  canEdit: boolean;
}

export interface OperatorCopyOverview {
  templates: readonly {
    key: string;
    category: string;
    name: string;
    description: string;
    /** The channels that can have platform wording (the fixed ones are left out). */
    channels: readonly string[];
    /** Language and channel pairs served from a platform version now. */
    served: number;
    /** Pairs with a draft waiting. */
    drafts: number;
  }[];
  canEdit: boolean;
}

/** A ticket in the operator inbox (ACA-505): the summary plus academy, member id and client. */
export interface OperatorTicket extends SupportTicketSummary {
  tenantId: string;
  userId: string;
  appVersion: string;
  locale: string;
}

/** One request support served in an academy (the Ops workbench's request log, ACA-2445). */
export interface OperatorRequestLogEntry {
  id: string;
  at: Iso;
  /** Null while the request is still running (or it never finished). */
  endedAt: Iso | null;
  method: string;
  service: string;
  /** The route without its query; a special-category route shows only its service. */
  route: string;
  /** `ok`, `error:<code>`, `refused:financial`; null when unfinished. */
  outcome: string | null;
  redacted: boolean;
  sessionId: string;
  grantId: string;
}

/**
 * One academy's erasure as Ops sees it (ACA-2110): the state, dates and which services have
 * reported their erasure run. Names of services and dates only, nothing from the academy.
 */
export interface OperatorErasureStatus {
  /** `active` / `setup` (no closure), `closing` (read-only, may still be taken back), `erasing`, `erased`. */
  status: string;
  /** Who started the closure: `owner` or `operator`; null without one. */
  source: string | null;
  closingAt: Iso | null;
  /** When the grace period ends and erasure starts; after it nothing can be taken back. */
  eraseAfter: Iso | null;
  erasedAt: Iso | null;
  /** Services that reported their erasure run. */
  reported: readonly string[];
  /** Services still to report (while erasing). */
  waiting: readonly string[];
}

/** Start an academy's erasure from Ops (roster `support`, a fresh second factor, ACA-2110). */
export interface OperatorErasureStartInput extends OperatorTenantActionInput {
  /** The academy's name, typed exactly as the confirmation. */
  academyName: string;
  /** The day the academy's agreement ended (ISO date, today or earlier); brings erasure forward. */
  endedAt?: string | null;
}

/** One platform's minimum / force-update versions (config's release policy). */
export interface OperatorRelease {
  platform: "ios" | "android" | "web";
  minimumVersion: string;
  forceUpdateBelow: string;
  updateUrl: string | null;
}

/** Where a "Live now" block on Ops → Releases reads from (ACA-2433). */
export type OperatorLiveReleaseSource = "app_store" | "play" | "web" | "eas";

/**
 * One live line (ACA-2433), in the provider's words: the App Store's version on sale or in review,
 * a Play track release, a Worker's active deployment, or an EAS channel's newest update.
 */
export interface OperatorLiveReleaseEntry {
  kind: "store_live" | "store_review" | "play_track" | "web_worker" | "eas_channel";
  /** The Play track, the Worker ("console" / "landing") or the EAS channel; null for the App Store. */
  name: string | null;
  /** Marketing version / version name / Worker tag / EAS runtime version. */
  version: string | null;
  /** Build number / version codes / Worker version id / EAS update group (short). */
  build: string | null;
  /** The provider's own state word (WAITING_FOR_REVIEW, completed, the EAS branch …). */
  status: string | null;
  /** Provider free text cut to one line, or a Play staged-rollout share. */
  detail: string | null;
  platforms: readonly string[];
  at: string | null;
}

/** One source of the "Live now" blocks; `not_connected` = its credential isn't set (ACA-2433). */
export interface OperatorLiveReleaseSourceStatus {
  source: OperatorLiveReleaseSource;
  platform: "ios" | "android" | "web" | null;
  state: "ok" | "not_connected" | "unavailable";
  /** The dotted version on sale (iOS, Android production), for "Set minimum to the live version". */
  liveVersion: string | null;
  entries: readonly OperatorLiveReleaseEntry[];
  checkedAt: string;
}

/** One Encore cron (ACA-505 Technical ops); `schedule` is `every 5m` or a UTC cron expression. */
export interface OperatorCron {
  name: string;
  title: string;
  schedule: string;
  service: string;
}

/** A dead-lettered delivery (retries exhausted): no recipient, title or body. */
export interface OperatorDeadLetter {
  id: string;
  tenantId: string;
  tenantName: string | null;
  channel: string;
  kind: string;
  category: string;
  attempts: number;
  /** Provider error with contact details and person ids redacted. */
  error: string | null;
  failedAt: Iso;
}

/** A background job running or finished in the last 24 hours (no label). */
export interface OperatorBackgroundJob {
  id: string;
  tenantId: string;
  tenantName: string | null;
  kind: string;
  status: "running" | "done" | "failed";
  done: number;
  total: number | null;
  step: string | null;
  error: string | null;
  startedAt: Iso;
  updatedAt: Iso;
}

export interface OperatorJobs {
  /** null when the notifications service could not be read. */
  deadLetters: readonly OperatorDeadLetter[] | null;
  jobs: readonly OperatorBackgroundJob[] | null;
  crons: readonly OperatorCron[];
  canRetry: boolean;
}

/** Operator roster capabilities (least privilege; none implies another). */
export const OPERATOR_CAPABILITIES = [
  "support",
  "roster",
  "verification_review",
  "releases",
  // Flags (global, per academy, per user), platform-scope settings, the platform banner.
  "platform_config",
  // An academy's plan, trial, credit, founding offer, unpaid hold, billing-country review.
  "billing",
  // The website's words, starter templates and policy templates (sites revamp wave 3g).
  "website_content",
  // The public website's controlled content: promotions, status chips, providers, price catalogue.
  "website",
] as const;
export type OperatorCapability = (typeof OPERATOR_CAPABILITIES)[number];

export interface OperatorRosterEntry {
  userId: string;
  name: string;
  capabilities: readonly string[];
  addedAt: Iso;
  you: boolean;
  /**
   * "Invited, not yet enrolled" until this time: the operator may set up a first second factor
   * after an emailed sign-in. Null = established (or the invite lapsed); absent on an older server.
   */
  invitedUntil?: Iso | null;
}

export const ACADEMY_INVITE_STATUSES = ["open", "redeemed", "revoked", "expired"] as const;
export type AcademyInviteStatus = (typeof ACADEMY_INVITE_STATUSES)[number];

/** An operator-issued academy invite (invite-only sign-up). The code itself is never listed. */
export interface OperatorAcademyInvite {
  id: string;
  /** The address the code is bound to; null on an older invite anyone holding the code can use. */
  email: string | null;
  note: string;
  /** The founding offer the invite carries (backlog L13, `FOUNDING_OFFERS` key), or null. */
  offer: string | null;
  /** The issuing operator (`usr_…`). */
  createdBy: string;
  createdAt: Iso;
  expiresAt: Iso;
  status: AcademyInviteStatus;
}

/*
 * Ops sales leads (ACA-2636, board `OpsLeads`): a school or club the sales team talks to before an
 * academy exists. Roster `support` only. The contact is personal data of someone who is not a
 * member: shown to operators only, never logged, cached past the screen or sent to analytics.
 */
export const SALES_LEAD_STAGES = [
  "new",
  "contacted",
  "demo_booked",
  "invited",
  "signed_up",
] as const;
export type SalesLeadStage = (typeof SALES_LEAD_STAGES)[number];
/** The stages an operator sets by hand; Invited comes from the invitation, Signed up from its use. */
export const MANUAL_SALES_LEAD_STAGES = [
  "new",
  "contacted",
  "demo_booked",
] as const satisfies readonly SalesLeadStage[];
export type ManualSalesLeadStage = (typeof MANUAL_SALES_LEAD_STAGES)[number];
export const SALES_LEAD_SOURCES = [
  "website_demo",
  "referral",
  "event",
  "outbound",
  "other",
] as const;
export type SalesLeadSource = (typeof SALES_LEAD_SOURCES)[number];

export interface OperatorSalesLead {
  /** sld_… */
  id: string;
  academyName: string;
  contactName: string | null;
  contactRole: string | null;
  email: string | null;
  phone: string | null;
  /** ISO 3166-1 alpha-2. */
  country: string | null;
  athletes: number | null;
  branches: number | null;
  source: SalesLeadSource;
  stage: SalesLeadStage;
  demoAt: Iso | null;
  /** The plan talked about (`@academorix/domain` plan id). */
  plan: string | null;
  /** The academy invite sent from this lead (null before Send invitation). */
  invitation: {
    id: string;
    /** null when the invite is older than the invite list keeps. */
    status: AcademyInviteStatus | null;
    sentAt: Iso | null;
    expiresAt: Iso | null;
    offer: string | null;
  } | null;
  /** The operator who added it (`usr_…`). */
  createdBy: string;
  createdAt: Iso;
  updatedAt: Iso;
  /** When the stage last changed (the board's age). */
  stageAt: Iso;
}

/** The fields an operator adds or edits; an edit sends only what changed (null clears). */
export interface SalesLeadInput {
  academyName?: string;
  contactName?: string | null;
  contactRole?: string | null;
  email?: string | null;
  phone?: string | null;
  country?: string | null;
  athletes?: number | null;
  branches?: number | null;
  source?: SalesLeadSource;
  demoAt?: Iso | null;
  plan?: string | null;
}

/** Which record a Change history line comes from. */
export const OPERATOR_CHANGE_SOURCES = ["flags", "settings", "platform", "trail"] as const;
export type OperatorChangeSource = (typeof OPERATOR_CHANGE_SOURCES)[number];

/**
 * One Change history line: a flag override change, a platform-scope setting change, a release
 * policy or platform status change, or an operator-trail line. `before` / `after` are JSON text
 * (masked by the server where the key is sensitive); null = none.
 */
export interface OperatorChange {
  id: string;
  source: OperatorChangeSource;
  action: string | null;
  key: string | null;
  layer: string | null;
  tenantId: string | null;
  tenantName: string | null;
  subjectUserId: string | null;
  actorId: string | null;
  actorName: string;
  before: string | null;
  after: string | null;
  reason: string;
  at: Iso;
}

export interface OperatorChangeQuery {
  source: OperatorChangeSource;
  /** A key, or a prefix ending in `*`. */
  key?: string;
  tenantId?: string;
  actorId?: string;
  limit?: number;
}

export interface OperatorTrailEntry {
  id: string;
  source: "action" | "roster";
  action: string;
  tenantId: string | null;
  tenantName: string | null;
  operatorName: string;
  body: string;
  at: Iso;
  /** ACA-2446: "assistant" when confirmed on an Ops assistant card; null or absent otherwise. */
  origin?: OperatorActionOrigin | null;
}

/**
 * Which support chat the platform runs (`support.chat.provider`): "none", the only choice. Support
 * is in the app (help articles, the Help Centre, contact-support tickets) and runs on Zoho Desk.
 */
export type SupportChatProvider = "none";

/** `GET /support/chat/identity`: the provider only, and no identity. */
export interface SupportChatIdentity {
  provider: SupportChatProvider;
}

export interface SupportApi {
  createSupportGrant(input: {
    idempotencyKey: string;
    scope: SupportGrantScope;
    hours: SupportGrantHours;
    reason: string;
    special?: boolean;
    impersonatedUserId?: string;
  }): Promise<SupportGrant>;
  supportGrants(): Promise<readonly SupportGrant[]>;
  revokeSupportGrant(input: { idempotencyKey: string; id: string }): Promise<SupportGrant>;
  supportGrantActivity(id: string): Promise<SupportActivity>;
  supportSession(): Promise<SupportSession>;
  operatorTenants(): Promise<readonly OperatorTenant[]>;
  operatorGrants(): Promise<readonly OperatorGrant[]>;
  /** ACA-2638: the support sessions of the last 30 days (every operator reads). */
  operatorSessions(): Promise<OperatorSessions>;
  /** ACA-2638: one session and the pages opened in it (special-category routes redacted). */
  operatorSession(id: string): Promise<OperatorSessionDetail>;
  /**
   * ACA-2638: start a session under an open grant for 30, 60 or 240 minutes (never past the grant),
   * with a reason the academy's owner reads. Roster `support` and a fresh second factor; refused
   * with `support_ops_sessions_off` while `support.opsSessions` is off (off in production).
   */
  startOperatorSession(input: {
    idempotencyKey: string;
    grantId: string;
    minutes: OpsSessionMinutes;
    reason: string;
  }): Promise<StartedOperatorSession>;
  /**
   * ACA-2638: continue the caller's own open session in the console (a fresh member token).
   * Roster `support` and a fresh second factor; behind `support.opsSessions`.
   */
  resumeSupportSession(id: string): Promise<EnteredSupportSession>;
  /** ACA-2638: the session log as CSV. Roster `support`, a fresh second factor; recorded with its count. */
  exportOperatorSessions(): Promise<OperatorSessionLogExport>;
  operatorSubscriptions(): Promise<{
    subscriptions: readonly OperatorSubscription[];
    summary: OperatorRevenueSummary;
  }>;
  /** `GET /support/operator/growth` - sign-ups and billed academies per month (counts). */
  operatorGrowth(): Promise<OperatorGrowth>;
  operatorPayments(): Promise<{
    payments: readonly OperatorPayments[];
    summary: OperatorPaymentsSummary;
  }>;
  enterSupportGrant(input: { idempotencyKey: string; id: string }): Promise<EnteredSupportSession>;
  exitSupportSession(id: string): Promise<{ ended: boolean }>;
  /** `PUT /support/operator/tenants/:id/suspend` — every call into the academy is refused. */
  suspendAcademy(input: {
    idempotencyKey: string;
    id: string;
    reason: string;
    origin?: OperatorActionOrigin;
  }): Promise<{ status: string }>;
  /** `PUT /support/operator/tenants/:id/reinstate` — back to active. */
  reinstateAcademy(input: {
    idempotencyKey: string;
    id: string;
    reason: string;
    origin?: OperatorActionOrigin;
  }): Promise<{ status: string }>;
  /** `GET /support/operator/tenants/:id` — one academy's ops page. */
  operatorTenant(id: string): Promise<OperatorTenantDetail>;
  /**
   * `GET /support/operator/tenants/:id/payments` — the academy's live Stripe balance and recent
   * payouts. Needs the roster's `support` capability; each read lands in the operator trail.
   */
  operatorTenantPayments(id: string): Promise<OperatorTenantPayments>;
  addOperatorNote(input: {
    idempotencyKey: string;
    id: string;
    body: string;
    origin?: OperatorActionOrigin;
  }): Promise<OperatorLogEntry>;
  extendAcademyTrial(
    input: OperatorTenantActionInput & { days: number; origin?: OperatorActionOrigin },
  ): Promise<{ trialEndsAt: Iso }>;
  changeAcademyPlan(
    input: OperatorTenantActionInput & { plan: string; origin?: OperatorActionOrigin },
  ): Promise<{ plan: string }>;
  /**
   * `PUT /support/operator/tenants/:id/founding-offer` — set (a catalogue key) or clear (null) the
   * founding offer on an academy that has not subscribed yet (L13). Roster `support`, a reason,
   * audited. Refused once the academy subscribed, over the cap or after the deadline (the rule in
   * words). Setting the key it already holds changes nothing (`changed: false`; the lock keeps its
   * start). Never takes a price.
   */
  setAcademyFoundingOffer(
    input: OperatorTenantActionInput & { offer: string | null },
  ): Promise<{ offer: OperatorFoundingOffer | null; changed: boolean }>;
  /**
   * `PUT /support/operator/tenants/:id/stacking-exception` (ACA-2492) — excuse the academy from the
   * add-on stacking comparison for `days` (1–365), or clear it (`days: null`). Roster `billing` and
   * the second factor, a reason, audited. Display only: nothing is charged or refused. Clearing an
   * academy with none in force answers `changed: false`.
   */
  setAcademyStackingException(
    input: OperatorTenantActionInput & { days: number | null },
  ): Promise<{ exception: OperatorStackingException | null; changed: boolean }>;
  /**
   * `GET /support/operator/tenants/:id/add-ons` (ACA-2501) — every catalogue add-on of the academy:
   * running or not, since, source, end, how its plan has it and whether Ops may grant or end it.
   */
  operatorTenantAddOns(id: string): Promise<OperatorTenantAddOns>;
  /**
   * `POST /support/operator/tenants/:id/add-ons/:addOn/grant` (ACA-2501) — start an add-on as an
   * Ops grant (`operator`, the default) or a `contract`. Roster `billing`, a fresh second factor, a
   * reason, audited. Refused while it runs, when the plan includes it, or for an add-on Ops does
   * not grant (the own domain today). `changed: false` when the academy's own purchase or trial
   * started it in between.
   */
  grantAcademyAddOn(
    input: OperatorTenantActionInput & { addOn: string; source?: "operator" | "contract" },
  ): Promise<{ addOn: OperatorAddOn; changed: boolean }>;
  /**
   * `POST /support/operator/tenants/:id/add-ons/:addOn/end` (ACA-2501) — end an add-on Ops granted,
   * now (`at` null) or on a date up to a year ahead. Roster `billing`, a fresh second factor, a
   * reason, audited. A purchase or a trial is never ended from Ops.
   */
  endAcademyAddOn(
    input: OperatorTenantActionInput & { addOn: string; at: Iso | null },
  ): Promise<{ addOn: OperatorAddOn; ended: boolean }>;
  /** A customer-balance credit in the academy's billing currency (minor units). */
  applyAcademyCredit(
    input: OperatorTenantActionInput & { amountMinor: number },
  ): Promise<{ amountMinor: number; currency: string }>;
  /**
   * `POST /support/operator/tenants/:id/coupon` (ACA-2135) — `percentOff` (1–100) off the academy's
   * Academorix subscription for `months` (1–24) months, a Stripe coupon. Roster `billing` and the
   * second factor, a reason, audited. `appliesTo`: on the running subscription now, or on the
   * academy's first checkout when it has none yet.
   */
  applyAcademyCoupon(
    input: OperatorTenantActionInput & { percentOff: number; months: number },
  ): Promise<{ percentOff: number; months: number; appliesTo: "subscription" | "checkout" }>;
  resendOwnerEmail(
    input: OperatorTenantActionInput & { userId: string },
  ): Promise<{ sent: boolean }>;
  requestSupportAccess(input: OperatorTenantActionInput): Promise<{ notified: number }>;
  /**
   * `POST /support/operator/tenants/:id/billing-review` — resolve a billing-country review
   * (row 20.17): `clear` drops the flag, `requote` moves the subscription back to the billing
   * country's own price book and drops the flag, `set_country` corrects the pinned billing
   * country (ISO 3166-1 alpha-2; the flag stays until a clear or re-quote). Audited with the reason.
   */
  resolveCountryReview(
    input: OperatorTenantActionInput & {
      action: CountryReviewAction;
      country?: string;
    },
  ): Promise<{ priceBook: string | null }>;
  setAcademyFlag(
    input: OperatorTenantActionInput & { key: string; value: OperatorFlagValue },
  ): Promise<{ key: string; value: OperatorFlagValue }>;
  /**
   * `PUT /support/operator/tenants/:id/type-modules` (ACA-2583) — replace the modules added to the
   * academy's business type (keys of modules the type leaves out). Roster `platform_config`, a
   * fresh second factor and a reason; audited with the keys before and after.
   */
  setAcademyTypeModules(
    input: OperatorTenantActionInput & { modules: readonly string[] },
  ): Promise<OperatorTypeModules>;
  operatorLeads(): Promise<readonly OperatorLead[]>;
  /**
   * `interimRegion` (ACA-3137): the interim EU entry the cell runs in (`eu-milan`, `eu-paris`), or
   * null/absent; the Ops banner and region chips name the running region from it.
   */
  operatorFlags(): Promise<{
    flags: readonly OperatorFlag[];
    environment: string;
    interimRegion?: InterimRegionKey | null;
  }>;
  /**
   * Roster `platform_config` + a fresh second factor. Switching an attestation flag on
   * (`OperatorFlag.attestation`, ACA-2587) sends the version of the statement the operator
   * confirmed; without it, or with a version no longer in force, the server refuses.
   */
  setGlobalFlag(input: {
    idempotencyKey: string;
    key: string;
    value: OperatorFlagValue;
    reason: string;
    attestedVersion?: string;
  }): Promise<{ key: string; value: OperatorFlagValue }>;
  /**
   * Roster `platform_config` (read too): the overrides one account has (`usr_…`). Only a key the
   * catalogue marks user-overridable can be set; an unknown account is `not_found`.
   */
  operatorUserFlags(userId: string): Promise<{
    userId: string;
    overrides: readonly { key: string; value: OperatorFlagValue; updatedAt: Iso }[];
  }>;
  setUserFlag(input: {
    idempotencyKey: string;
    userId: string;
    key: string;
    value: OperatorFlagValue;
    reason: string;
  }): Promise<{ key: string; value: OperatorFlagValue }>;
  operatorAnnouncement(): Promise<OperatorAnnouncement>;
  /** Roster `platform_config`; a reason (10–500) is kept with the status history. */
  setAnnouncement(
    input: OperatorAnnouncement & { idempotencyKey: string; reason: string },
  ): Promise<OperatorAnnouncement>;
  operatorHealth(): Promise<OperatorHealth>;
  /** The hourly health samples of the last `days` (1–14, default 7), oldest first (I3). */
  operatorHealthHistory(days?: number): Promise<{ samples: OperatorHealthSample[] }>;
  /**
   * `GET /support/operator/tenants/:id/requests` — the requests support served in one academy
   * during Impersonation Sessions, newest first (roster `support`; codes only, ACA-2445).
   */
  operatorTenantRequests(q: {
    id: string;
    cursor?: string;
    limit?: number;
  }): Promise<{ entries: readonly OperatorRequestLogEntry[]; nextCursor: string | null }>;
  /** `GET /support/operator/tickets` — every academy's tickets (roster `support`), or one academy's. */
  operatorTickets(q?: {
    status?: SupportTicketStatus;
    /** One academy's tickets (`ten_…`), for the Ops workbench. */
    academy?: string;
    cursor?: string;
    limit?: number;
  }): Promise<{ items: readonly OperatorTicket[]; nextCursor: string | null }>;
  operatorTicket(id: string): Promise<{
    ticket: OperatorTicket;
    messages: readonly SupportTicketMessage[];
    /** Files asked for in this thread (ACA-949), oldest first. */
    fileRequests: readonly SupportFileRequest[];
  }>;
  /**
   * `POST /support/operator/tickets/:id/file-requests` (ACA-949): ask the member for a file. The
   * text goes in the thread as the operator's message; the member gets the reply notice (no text).
   * Roster `support`; at most 5 open asks per ticket; a closed ticket is `failed_precondition`.
   */
  operatorRequestFile(input: {
    idempotencyKey: string;
    id: string;
    body: string;
  }): Promise<{ message: SupportTicketMessage; request: SupportFileRequest }>;
  /**
   * `GET /support/operator/tickets/:id/file-requests/:requestId/file`: a five-minute signed link to
   * the file sent for a request (roster `support`; on the operator trail). Nothing sent: not_found.
   */
  operatorRequestedFile(input: { id: string; requestId: string }): Promise<{
    url: string;
    expiresAt: Iso;
  }>;
  operatorReplyTicket(input: {
    idempotencyKey: string;
    id: string;
    body: string;
  }): Promise<SupportTicketMessage>;
  operatorResolveTicket(input: { idempotencyKey: string; id: string }): Promise<OperatorTicket>;
  /** `GET /support/operator/notification-copy` — the catalogue with what the platform has set (every operator). */
  operatorNotificationCopy(): Promise<OperatorCopyOverview>;
  operatorNotificationCopyOne(input: {
    key: string;
    locale: "en" | "ar" | "ru";
  }): Promise<OperatorCopyDetail>;
  /** Roster `platform_config`, a fresh second factor; `changeNote` (10–500) says why. */
  saveOperatorNotificationCopyDraft(input: {
    idempotencyKey: string;
    key: string;
    locale: "en" | "ar" | "ru";
    channel: string;
    subject?: string | null;
    body: string;
    changeNote: string;
  }): Promise<OperatorCopyDetail>;
  discardOperatorNotificationCopyDraft(input: {
    idempotencyKey: string;
    key: string;
    locale: "en" | "ar" | "ru";
    channel: string;
    reason: string;
  }): Promise<OperatorCopyDetail>;
  /** Publish the draft version: academies without their own copy get it. A reason (10–500). */
  publishOperatorNotificationCopy(input: {
    idempotencyKey: string;
    key: string;
    locale: "en" | "ar" | "ru";
    channel: string;
    version: number;
    reason: string;
  }): Promise<OperatorCopyDetail>;
  /** Back to the code's wording for this language and channel. A reason (10–500). */
  withdrawOperatorNotificationCopy(input: {
    idempotencyKey: string;
    key: string;
    locale: "en" | "ar" | "ru";
    channel: string;
    reason: string;
  }): Promise<OperatorCopyDetail>;
  /**
   * `GET /support/operator/incidents` — platform incidents, open ones first, then the newest
   * (every operator reads; R1-108d, ACA-1054). `state` defaults to `all`.
   */
  operatorIncidents(q?: { state?: PlatformIncidentState }): Promise<{
    items: readonly PlatformIncident[];
  }>;
  /** One platform incident and its updates, oldest first (every operator reads). */
  operatorIncident(id: string): Promise<{
    incident: PlatformIncident;
    updates: readonly PlatformIncidentUpdate[];
  }>;
  /**
   * Declare a platform incident (roster `support`): its title, severity, the areas affected and
   * the first update's words. No personal data (`platformIncidentTextProblem`); on the trail.
   */
  declareOperatorIncident(input: {
    idempotencyKey: string;
    title: string;
    severity: PlatformIncidentSeverity;
    areas: readonly PlatformIncidentArea[];
    body: string;
  }): Promise<PlatformIncident>;
  /**
   * Post an update (roster `support`): the status it is in now, what changed and, when it
   * changed, the severity. `resolved` closes the incident; a resolved one takes no more updates.
   */
  postOperatorIncidentUpdate(input: {
    idempotencyKey: string;
    id: string;
    status: PlatformIncidentStatus;
    body: string;
    severity?: PlatformIncidentSeverity;
  }): Promise<PlatformIncident>;
  /**
   * `GET /support/operator/proposals` — proposals to lead academies, open ones first, then the
   * newest (every operator reads; R1-32c, ACA-1015). `state` defaults to `all`.
   */
  operatorProposals(q?: { state?: OpsProposalState }): Promise<{
    items: readonly OpsProposal[];
  }>;
  /** One proposal and its history, oldest first (every operator reads). */
  operatorProposal(id: string): Promise<{
    proposal: OpsProposal;
    events: readonly OpsProposalEvent[];
  }>;
  /**
   * Write a proposal to a lead academy, as a draft (roster `billing`): the calculator's terms and
   * the quote it rated. The server checks the ids against the catalogue and works out the totals
   * from the charges. No personal data in the note; on the operator trail of that academy.
   */
  createOperatorProposal(input: {
    idempotencyKey: string;
    tenantId: string;
    plan: AcademyPlanId;
    billedPlan: AcademyPlanId;
    period: OpsProposalPeriod;
    currency: CatalogueCurrency;
    athletes: number;
    academies: number;
    branches: number;
    staffLogins: number;
    addOns: readonly OpsProposalAddOn[];
    priceBookVersion: string;
    charges: readonly OpsProposalCharge[];
    validUntil: string;
    note?: string;
  }): Promise<OpsProposal>;
  /**
   * Move a proposal (roster `billing`): send a draft, record the academy's answer to a sent one
   * (accepted after `validUntil` is refused), or withdraw it. `OPS_PROPOSAL_MOVES` lists the moves.
   */
  moveOperatorProposal(input: {
    idempotencyKey: string;
    id: string;
    status: OpsProposalStatus;
    note?: string;
  }): Promise<OpsProposal>;
  /**
   * `GET /support/operator/tenants/:id/safeguarding-lead/confirmations` (ACA-2885 s2) — the
   * academy's open safeguarding-lead confirmation requests. Roster `support`.
   */
  operatorSafeguardingLeadConfirmations(id: string): Promise<OperatorSafeguardingLeadConfirmations>;
  /**
   * `POST /support/operator/safeguarding-lead/confirmations/:confirmationId/confirm` (ACA-2885 s2) —
   * Academorix Ops confirms a waiting safeguarding-lead change in an academy with exactly one owner.
   * Roster `support`, a fresh second factor and a reason (10–500), audited with the operator's id.
   * Refused with two or more owners (`iam_dsl_ops_confirm_not_single_owner`) and for an operator in
   * the grant or an owner (`iam_dsl_ops_confirmer_in_grant`).
   */
  confirmOperatorSafeguardingLead(input: {
    idempotencyKey: string;
    confirmationId: string;
    reason: string;
  }): Promise<{ tenantId: string; confirmation: SafeguardingLeadConfirmation }>;
  /**
   * `GET /support/operator/safeguarding/dsl-rota/health` (ACA-2960) — the safeguarding rota's
   * delivery health on Ops Health: a yes / no, the reasons and counts only. Every operator reads.
   */
  operatorDslRotaHealth(): Promise<OperatorDslRotaHealth>;
  /**
   * `POST /support/operator/safeguarding/dsl-rota/dead-letters/clear` (ACA-2960) — clears the
   * safeguarding-routing dead-letter count after the replay (runbook incident.md 5b step 5). Roster
   * `support`, a fresh second factor and a reason (10–500); the operator trail keeps the reason and
   * the count, nothing else. A second clear answers 0.
   */
  clearOperatorDslRotaDeadLetters(input: {
    idempotencyKey: string;
    reason: string;
  }): Promise<OperatorDslRotaCleared>;
  /** `GET /support/operator/starter-policies` — every operator reads; the roster's `platform_config` writes. */
  operatorStarterPolicies(): Promise<OperatorStarterPolicies>;
  /**
   * Save the kind's draft (a new version or the waiting one). `changeNote` (10–500) says why and
   * lands in the operator trail; a fresh second factor is required.
   */
  saveOperatorStarterDraft(input: {
    idempotencyKey: string;
    kind: StarterPolicyKind;
    body: string;
    changeNote: string;
  }): Promise<OperatorStarterVersion>;
  /** Drop the kind's waiting draft; a reason (10–500) is required. */
  discardOperatorStarterDraft(input: {
    idempotencyKey: string;
    kind: StarterPolicyKind;
    reason: string;
  }): Promise<{ discarded: boolean }>;
  /**
   * Record counsel's approval of the waiting draft (counsel approves outside Ops): their name and
   * a reference. Refused for the operator who last edited the text.
   */
  approveOperatorStarterVersion(input: {
    idempotencyKey: string;
    kind: StarterPolicyKind;
    version: number;
    etag: string;
    counselName: string;
    counselReference: string;
  }): Promise<OperatorStarterVersion>;
  operatorReleases(): Promise<{ releases: readonly OperatorRelease[]; canEdit: boolean }>;
  /** What is live in the stores, on the Workers and on EAS Update (ACA-2433); read-only. */
  operatorLiveReleases(): Promise<{ sources: readonly OperatorLiveReleaseSourceStatus[] }>;
  /** Roster `releases`; a reason (10–500) is required and lands in the operator trail. */
  setOperatorRelease(
    input: OperatorRelease & { idempotencyKey: string; reason: string },
  ): Promise<OperatorRelease>;
  /** Roster `roster` only. */
  operatorRoster(): Promise<readonly OperatorRosterEntry[]>;
  setOperatorRoster(input: {
    idempotencyKey: string;
    userId: string;
    capabilities: readonly string[];
    reason: string;
  }): Promise<{ userId: string; capabilities: readonly string[] }>;
  /**
   * Roster `roster`: invite an operator by email. The account is created if the address has none
   * and joins the roster "invited, not yet enrolled" for 7 days. A reason (10–500) is required.
   */
  inviteOperator(input: {
    idempotencyKey: string;
    email: string;
    name: string;
    capabilities: readonly string[];
    reason: string;
  }): Promise<{ userId: string; capabilities: readonly string[]; enrolUntil: Iso | null }>;
  removeOperatorRoster(input: {
    idempotencyKey: string;
    userId: string;
    reason: string;
  }): Promise<{ removed: boolean }>;
  /**
   * Roster `roster`: ASKS to clear another roster member's second step (never your own, never a
   * non-operator: `not_found`). Nothing is cleared until ANOTHER operator holding `roster` or
   * `platform_config` approves it (`decideOperatorFactorReset`); asking again returns the pending
   * request. A reason (10–500) lands in the operator trail.
   */
  resetOperatorFactor(input: {
    idempotencyKey: string;
    userId: string;
    reason: string;
  }): Promise<OperatorFactorReset>;
  /** Roster `roster` only: operator actions (academy + platform) and roster changes, newest first. */
  operatorTrail(): Promise<readonly OperatorTrailEntry[]>;
  /**
   * "Change history": what was changed, by whom, why and when, newest first, filtered by key,
   * academy and actor. `sources` are the ones this operator may read (`trail` needs `roster`).
   */
  operatorChangeHistory(q: OperatorChangeQuery): Promise<{
    entries: readonly OperatorChange[];
    sources: readonly OperatorChangeSource[];
  }>;
  /**
   * Roster `support`; a reason (10–500) is required and lands in the operator trail. Ends setup
   * mode (families start receiving push and email). `changed` is false when it was live already;
   * a sandbox is refused (`failed_precondition`).
   */
  markAcademyLive(
    input: OperatorTenantActionInput & { origin?: OperatorActionOrigin },
  ): Promise<{ liveAt: Iso; changed: boolean }>;
  /** `GET /support/operator/tenants/:id/erasure`: one academy's erasure progress (any operator). */
  operatorErasure(id: string): Promise<OperatorErasureStatus>;
  /**
   * `POST /support/operator/tenants/:id/erasure` (ACA-2110): close and erase an academy whose
   * agreement ended. Roster `support`, a fresh second factor (the Ops app asks for it), a reason and
   * the academy's name typed exactly. `deadline` is clause 9.3's: 90 days after `endedAt`.
   */
  startOperatorErasure(
    input: OperatorErasureStartInput,
  ): Promise<OperatorErasureStatus & { deadline: Iso | null; changed: boolean }>;
  /**
   * `POST /support/operator/tenants/:id/erasure/cancel` (ACA-2110): take back an operator-started
   * closure, only before `eraseAfter`. Roster `support`, a fresh second factor and a reason;
   * audited. An owner's own closure, or one past `eraseAfter`, is `failed_precondition`.
   */
  cancelOperatorErasure(
    input: OperatorTenantActionInput,
  ): Promise<OperatorErasureStatus & { changed: boolean }>;
  /**
   * `GET /support/operator/tenants/:id/erasure/confirmation` (ACA-2110): a five-minute link to the
   * written deletion confirmation of an erased academy (academy name, dates, services; no person
   * data). Roster `support`; on the operator trail. Not erased yet: `not_found`.
   */
  operatorErasureConfirmation(id: string): Promise<{ url: string; expiresAt: Iso }>;
  /** Roster `support`: academy invites, newest first (at most 200). */
  operatorAcademyInvites(): Promise<readonly OperatorAcademyInvite[]>;
  /** ACA-2135: the founding offer's places used / total and its terms. */
  operatorFoundingPlaces(): Promise<OperatorFoundingPlaces>;
  /**
   * Roster `support`. The code is in this answer only: show it once, never store or log it. The
   * server takes no idempotency key here, so a repeat issues a second code. The founder is also
   * emailed the code; `emailSent` is false when that did not go out (the invite still exists).
   */
  issueAcademyInvite(input: {
    email: string;
    note?: string;
    ttlDays?: number;
    /** Language of the founder's invitation email (default `en`). */
    language?: "en" | "ar" | "ru";
    /** A founding offer key (L13); the academy founded with this invite is charged its price. */
    offer?: string | null;
  }): Promise<{ invite: OperatorAcademyInvite; code: string; emailSent: boolean }>;
  /** Roster `support`; false when the invite was not open any more. */
  revokeAcademyInvite(id: string): Promise<{ revoked: boolean }>;
  /**
   * Roster `support`: free the founding offer place held by a redeemed invite whose academy was
   * never created. A reason (10-500) is required and lands in the operator trail; `released` is
   * false when the invite held no place.
   */
  releaseFoundingOfferPlace(input: { id: string; reason: string }): Promise<{ released: boolean }>;
  /**
   * `GET /support/operator/sales-leads` (ACA-2636): roster `support`, the sales leads newest change
   * first; a lead untouched for two years is deleted on this read. Signed up is the invitation's
   * own status (redeemed).
   */
  operatorSalesLeads(): Promise<readonly OperatorSalesLead[]>;
  /** `POST /support/operator/sales-leads`: add a lead (an academy name is required). */
  createSalesLead(input: SalesLeadInput & { academyName: string }): Promise<{
    lead: OperatorSalesLead;
  }>;
  /**
   * `PATCH /support/operator/sales-leads/:id`: edit fields and / or move to a manual stage. A lead
   * with an open or used invitation cannot be moved (`support_sales_lead_invitation_open`).
   */
  updateSalesLead(
    input: SalesLeadInput & { id: string; stage?: ManualSalesLeadStage },
  ): Promise<{ lead: OperatorSalesLead }>;
  /** `DELETE /support/operator/sales-leads/:id`: the prospect's data goes; any invite stays. */
  deleteSalesLead(id: string): Promise<{ deleted: boolean }>;
  /**
   * `POST /support/operator/sales-leads/:id/invitation`: issue an academy invite to the lead's
   * email (fresh second factor, same refusals, trail and founder email as `issueAcademyInvite`).
   * The code is in this answer only: show it once, never store or log it.
   */
  inviteSalesLead(input: {
    id: string;
    ttlDays?: number;
    language?: "en" | "ar" | "ru";
    offer?: string | null;
  }): Promise<{
    lead: OperatorSalesLead;
    invite: OperatorAcademyInvite;
    code: string;
    emailSent: boolean;
  }>;
  /** Technical ops: background jobs, dead letters and crons (every operator). */
  operatorJobs(): Promise<OperatorJobs>;
  /** Roster `support`; a reason (10–500) is required and lands in the operator trail. */
  operatorRetryDeadLetter(input: {
    idempotencyKey: string;
    id: string;
    reason: string;
  }): Promise<{ id: string; status: string }>;
  helpForRoute(q: { route: string; locale?: string }): Promise<HelpForRoute>;
  /**
   * `GET /public/console-content` — the sign-in panel's Studio slides (public: no session needed).
   * Empty while `console.content.sanity` is off, nothing is published or the CDN is down: the
   * console then shows its built-in slides (ACA-757).
   */
  signInSlides(q: { context: SignInSlidesContext; locale?: string }): Promise<ServedSignInSlides>;
  /** `GET /support/whats-new` — the Studio's "What's new" notes for the caller; empty = the built-ins. */
  whatsNewNotes(q: { locale?: string }): Promise<WhatsNewNotes>;
  createSupportTicket(input: SupportTicketInput): Promise<SupportTicket>;
  /** `GET /support/tickets` — "My requests", newest activity first. */
  supportTickets(q?: {
    status?: SupportTicketStatus;
    cursor?: string;
    limit?: number;
  }): Promise<{ items: readonly SupportTicketSummary[]; nextCursor: string | null }>;
  /** `GET /support/tickets/:id` — the ticket and its thread; another academy's is `not_found`. */
  supportTicket(id: string): Promise<SupportTicketDetail>;
  /** `POST /support/tickets/:id/messages` — a closed ticket answers `failed_precondition`. */
  postSupportTicketMessage(input: {
    idempotencyKey: string;
    id: string;
    body: string;
  }): Promise<SupportTicketMessage>;
  /** `PUT /support/tickets/:id/close` — idempotent. */
  closeSupportTicket(input: { idempotencyKey: string; id: string }): Promise<SupportTicketSummary>;
  /**
   * `POST /support/tickets/:id/file-requests/:requestId/send` (ACA-949): send the file support
   * asked for: the caller's own clean `support_file` upload. A sent request or a closed ticket is
   * `failed_precondition`; another purpose `invalid_argument`; someone else's file `not_found`.
   */
  sendRequestedFile(input: {
    idempotencyKey: string;
    id: string;
    requestId: string;
    fileId: string;
  }): Promise<SupportFileRequest>;
  /**
   * `GET /support/api-keys/:keyId/requests` (ACA-949): one API key's request log, newest first,
   * page by page, and its requests meter. Owners / admins (`settings.tenant.edit`).
   */
  apiKeyRequests(q: { keyId: string; cursor?: string; limit?: number }): Promise<ApiKeyRequests>;
  /** `GET /support/routing` (ACA-949): premium support routing for the caller's academy. */
  supportRouting(): Promise<SupportRouting>;
  /** `GET /support/chat/identity` — the chat provider (none). */
  supportChatIdentity(): Promise<SupportChatIdentity>;
}
