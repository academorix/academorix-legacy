import {
  PLAN_LIMIT_FIELD,
  PLAN_STATUS_FIELD,
  type AcademyPlanId,
  type AiCreditPackId,
  type VideoPackId,
  type PriceBookId,
  type AcademyPlanLimits,
  type AcademyPlanStatus,
  type BillingInterval,
  type DataRegionId,
  type Id,
  type InterimRegionKey,
  type Money,
  type PlanLimitKind,
  type SignupCountry,
  type SignupLanguage,
  type SportKey,
} from "@academorix/domain";

import { isApiError } from "../errors";

/*
 * Self-serve sign-up and the academy's Academorix plan. Owner decision 2026-10-03: there is no
 * Free plan — every new academy starts a 15-day trial with Pro features (no card), then turns
 * read-only (reads work, writes answer `failed_precondition` "Choose a plan to keep working")
 * until a plan is chosen with `chooseAcademyPlan`. Nothing is deleted.
 *
 *   1. registerAccount   → identity: Better Auth account + a verification email (or a magic
 *                          link when `password` is null). Same answer whether or not the
 *                          address already has an account (no enumeration). Rate-limited per
 *                          IP and per email.
 *   2. the emailed link  → over http it lands on Better Auth, which verifies the address, signs
 *                          the browser in and redirects to `callbackURL`; the fixture's link is
 *                          `/sign-up?verify=<token>`, completed with `verifyAccount`.
 *   3. createAcademy     → tenancy: tenant + academy → one branch, the caller as owner, the
 *                          plan record (a 15-day Pro trial), audit. Needs a verified,
 *                          signed-in account.
 *
 * Tenant and scope are never inputs: `createAcademy` makes the session enter the new academy.
 */

export interface RegisterAccountInput {
  email: string;
  /** null → passwordless: the magic link verifies the address and signs in at once. */
  password: string | null;
  firstName: string;
  lastName: string;
  /** The language the emails are written in. */
  locale: SignupLanguage;
  /** Where the emailed link lands — a console URL (a trusted origin server-side). */
  callbackURL: string;
  /** The Cloudflare Turnstile token (action `signup`); needed only while `captcha` is on. */
  turnstileToken?: string;
}

export interface RegisterAccountResult {
  status: "verification_sent";
  email: string;
  method: "password" | "magic_link";
  /**
   * Opaque sign-up claim for `signupStatus` (≥ 128 random bits). Keep it in the signing-up tab
   * only (memory / sessionStorage) — never in a URL, a log or analytics. It answers one bit and
   * is never exchanged for a session.
   */
  claim: string;
  /**
   * The `Set-Cookie` header of the response (a nonce cookie for the browser that created the
   * password, or an expired no-op). The browser stores it; never read it, log it or keep it.
   */
  setCookie: string;
}

/** How long a sign-up claim answers (and how long the verify step polls). */
export const SIGNUP_CLAIM_TTL_MS = 30 * 60_000;
/** How often the verify step asks while its tab is visible. */
export const SIGNUP_STATUS_POLL_MS = 4_000;

/** Is a claim issued at `issuedAt` (epoch ms) past its 30 minutes? No issue time → yes. */
export const signupClaimExpired = (issuedAt: number | null, now: number): boolean =>
  issuedAt === null || now - issuedAt >= SIGNUP_CLAIM_TTL_MS;

/**
 * The verify step's poll: every 4 s until the address is verified or the claim expired, then
 * stop (`false`). A hidden tab is paused by React Query itself (`refetchIntervalInBackground`).
 */
export const signupStatusPollInterval = (
  answer: { verified: boolean } | undefined,
  issuedAt: number | null,
  now: number,
): number | false =>
  answer?.verified || signupClaimExpired(issuedAt, now) ? false : SIGNUP_STATUS_POLL_MS;

/** A link "emailed" by the fixture or a local backend (never available in a live environment). */
export interface SignupOutboxEntry {
  kind: "verify_email" | "magic_link";
  /** Open it in this browser: a Better Auth URL (http) or `/sign-up?verify=…` (fixture). */
  url: string;
}

export interface WorkspaceSlugAvailability {
  slug: string;
  available: boolean;
  reason: "taken" | "reserved" | "invalid" | null;
  /** A free alternative when this one can't be used. */
  suggestion: string | null;
}

export interface CreateAcademyInput {
  idempotencyKey: string;
  name: string;
  sports: readonly SportKey[];
  country: SignupCountry;
  language: SignupLanguage;
  slug: string;
  /**
   * Where the academy's data is stored (ADR 0046); omitted = the cell's own region. The server
   * accepts only its own live region (`tenancy_data_region_not_served` otherwise).
   */
  dataRegion?: DataRegionId;
  /** Operator-issued invitation code; required while sign-up is invite-only. */
  inviteCode?: string;
  /** Ad attribution from the sign-up page; the server ignores it without `advertising: true`. */
  attribution?: SignupAttribution;
  /**
   * The language of the DPA the page linked (T16): founding the academy accepts that text, and the
   * server records its hash. Omitted: Arabic for an Arabic academy, otherwise English.
   */
  documentLocale?: "en" | "ar";
}

/** `GET /signup/data-regions`: the cell's region and whether sign-up shows the region choice. */
export interface SignupDataRegions {
  /** The only region an academy created here can live in. */
  cellRegion: DataRegionId;
  /** Flag `tenancy.signup.regionPicker`: show "Where should your academy's data be stored?". */
  pickerEnabled: boolean;
  /**
   * The interim EU entry the cell runs in (ACA-3137: `eu-milan`, `eu-paris`), or null/absent. Where
   * `cellRegion`'s data is hosted reads from it (`hostedDataRegion(cellRegion, cellInterim)`).
   */
  cellInterim?: InterimRegionKey | null;
}

/**
 * What the sign-up page forwards for the server-side ad conversion (row 20.16). Sent only after
 * the visitor's Advertising yes; every field is the visitor's own browser cookie, never a name,
 * an email or an id of ours.
 */
export interface SignupAttribution {
  /** The visitor's Advertising consent answer. Only `true` counts. */
  advertising?: boolean;
  /** Meta browser id cookie `_fbp`. */
  fbp?: string;
  /** Meta click id cookie `_fbc`. */
  fbc?: string;
  /** GA4 client id from the `_ga` cookie. */
  gaClientId?: string;
  /** Google Ads click id (`gclid`). */
  gclid?: string;
}

export type ReadinessStepState = "not_started" | "in_progress" | "done" | "blocked";
export type ReadinessStepId =
  | "companyInfo"
  | "profile"
  | "plan"
  | "team"
  | "coach"
  | "athletes"
  | "families"
  | "payments"
  | "payouts"
  | "sampleData"
  | "domain";

export interface ReadinessStep {
  id: ReadinessStepId;
  state: ReadinessStepState;
  required: boolean;
  /** The figure the hint shows (invites pending, details needed, sample records left). */
  count: number | null;
  /** English fallback when the step isn't done; the console localises by `id` + `state`. */
  reason: string | null;
  /** Console path where the step is finished. */
  link: string;
}

/** Server-computed go-live readiness (`GET /tenancy/readiness`). */
export interface ReadinessView {
  /** False while the academy is in setup mode (nothing reaches families yet). */
  live: boolean;
  liveAt: string | null;
  steps: readonly ReadinessStep[];
  doneCount: number;
  total: number;
  canGoLive: boolean;
  blockedReason: string | null;
}

/** What suspended the academy (ACA-3186): a platform operator, or the Academorix renewal unpaid. */
export type AcademySuspensionCause = "operator" | "renewal_unpaid";

/**
 * `GET /tenancy/suspension` (ACA-3186): whether the active academy is suspended, and for the people
 * who manage billing, why and whether paying the overdue invoice restores it. Every other member
 * gets `cause: null` (never the academy's billing state). The server decides every field.
 */
export interface AcademySuspension {
  suspended: boolean;
  /** Null for a member who doesn't manage billing, and when not suspended. */
  cause: AcademySuspensionCause | null;
  /** Renewal unpaid: the first failed renewal still unpaid (ISO); null otherwise. */
  unpaidSince: string | null;
  /** Paying the overdue invoice is the way out, and the caller may pay. */
  canPay: boolean;
}
export interface AcademyPlanView {
  /**
   * null for an academy provisioned by us (sales / demo) with no plan record: no limits. During
   * the trial this is the trial's plan (Pro).
   */
  plan: AcademyPlanId | null;
  name: string;
  /** trialing → active once a plan is chosen; read_only when the trial ended without one. */
  status: AcademyPlanStatus | null;
  /** ISO time the trial ends (kept after it ended); null when there was no trial. */
  trialEndsAt: string | null;
  /** Whole days left in a running trial; null when not trialing. */
  daysLeft: number | null;
  /**
   * ACA-2135: the kind of trial running: `founding` while a founding academy's free months run
   * (`trialEndsAt` is their end; never show it as the 15-day trial), `trial` for the standard
   * 15-day trial, null when not trialing. The server's answer; never worked out from `offer`.
   */
  trialKind: "trial" | "founding" | null;
  limits: AcademyPlanLimits | null;
  /** What the academy uses today, where the server can count it cheaply (null = not counted). */
  usage: { branches: number; athletes: number | null; staffLogins: number | null };
  /**
   * What the plan includes (row 20.40): feature keys (`PlanFeatureKey` in @academorix/domain),
   * file storage in bytes and managed-sender messages per month per channel (null = unlimited).
   * Null with no plan record (sales-provisioned): everything included.
   */
  entitlements: {
    features: string[];
    storageBytes: number | null;
    managedMessagesPerMonth: number | null;
  } | null;
  /**
   * The Academorix subscription's Stripe status (`past_due` while a renewal is being retried);
   * null before the academy subscribed.
   */
  billingStatus: string | null;
  /**
   * The regional price book the academy is priced on (row 20.17), pinned once subscribed, and
   * the billing country it follows. Prices: `quotedPeriodMinor` in @academorix/domain.
   */
  pricing: {
    billingCountry: string | null;
    priceBook: PriceBookId;
    version: number;
    currency: string;
  };
  /**
   * What choosing each self-serve plan charges now, per interval, in integer minor units: the
   * server's own quote, the one `subscribeAcademyPlan` charges (a running subscription keeps its
   * pinned price on its plan; any other plan is today's list). `held` marks the plan a running
   * subscription keeps below today's list price. Show these, never a price worked out from
   * `pricing`; an applying founding `offer` wins.
   */
  prices: {
    plan: string;
    interval: BillingInterval;
    amountMinor: number | null;
    currency: string;
    held: boolean;
  }[];
  /**
   * Whether the caller may manage billing (`settings.billing.manage`), answered by
   * `GET /tenancy/plan` (backlog S18). Absent on plan views returned by other calls.
   */
  canManageBilling?: boolean;
  /**
   * Backlog L13, ACA-2135: the founding offer the academy holds, or null. Amounts are integer minor
   * units for the academy's own market (0 while the offer is free, `free`); show them with
   * `formatMoney`, never compute them. Show the offer only when `applies`; `notApplicable` says why
   * not (`lock_ended`). `lockedUntil` is when the free months end; `firstChargeAt` when the first
   * charge at list price falls (at least `noticeDays` after its notice).
   */
  offer: {
    key: string;
    plan: string;
    monthly: { amountMinor: number; currency: string } | null;
    yearly: { amountMinor: number; currency: string } | null;
    lockMonths: number;
    lockedUntil: string | null;
    free: boolean;
    firstChargeAt: string | null;
    noticeDays: number;
    applies: boolean;
    notApplicable: "no_price_for_market" | "lock_ended" | null;
  } | null;
  /**
   * R1-73 (ACA-840): what the plan bills above its allowance this month, from today's counts, in
   * the academy's currency: athletes past the plan's free tolerance, extra branches / staff logins
   * and the best-price adjustment (negative). Integer minor units; show them with `formatMoney`,
   * never compute them. Null outside an active self-serve plan and for members who do not manage
   * billing. Metered use (messages, AI past the allowance) is not in this figure.
   */
  overage: AcademyPlanOverage | null;
}

/** One line billed above the plan (`AcademyPlanView.overage`). */
export type AcademyPlanOverageLineKey =
  | "athletes"
  | "extra_branch"
  | "extra_staff_login"
  | "best_price_adjustment";

export interface AcademyPlanOverage {
  currency: string;
  /** Athletes included, never billed up to `free`, `perExtraMinor` each past it; `extra` null = not counted. */
  athletes: { included: number; free: number; perExtraMinor: number; extra: number | null };
  /** `units` = extras the line bills (0 on the adjustment). */
  lines: { key: AcademyPlanOverageLineKey; units: number; amountMinor: number }[];
  totalMinor: number;
}

/** A metered allowance on the usage ledger (`AcademyUsageLedger.lines`). */
export type AcademyUsageMeterKey = "sms" | "whatsapp" | "ai_credits" | "video" | "storage";

/** What happens past a meter's allowance: rated at the usage price, drawn from packs, or refused. */
export type AcademyUsagePast = "rated" | "packs" | "refused";

/** A meter's alert level this month (`near` from 80 % of the allowance or the academy's cap). */
export type AcademyUsageState = "ok" | "near" | "used_up" | "over" | "at_cap";

/**
 * R1-73 (ACA-840): the month's metered usage against the plan's allowances, one ledger. Managed
 * SMS / WhatsApp sends (an academy's own sender is never counted; never-metered safety, check-in
 * and security sends in `notCounted`, never rated), Sidekick credits and Video Analytics videos
 * (drawn from packs past the allowance; listed only while that pool is metered) and stored bytes
 * (uploads refused past the plan's storage). Integer minor units in the academy's currency, rated
 * by the server at the catalogue's UAE usage price (an estimate); show them with `formatMoney`,
 * never compute them. `unread` / `used: null` = the server could not count that meter this time.
 */
export interface AcademyUsageLedger {
  currency: string;
  /** `YYYY-MM`, UTC. */
  month: string;
  lines: {
    key: AcademyUsageMeterKey;
    unit: "messages" | "credits" | "videos" | "bytes";
    past: AcademyUsagePast;
    unread: boolean;
    used: number | null;
    notCounted: number | null;
    /** null = no plan limit. */
    included: number | null;
    over: number;
    cap: number | null;
    packsLeft: number | null;
    state: AcademyUsageState | null;
    /** null = not rated (packs or refused past the allowance). */
    perUnitMinor: number | null;
    amountMinor: number;
  }[];
  totalMinor: number;
}

/** The academy's Academorix subscription (Stripe Billing on the platform account). */
export interface AcademySubscription {
  plan: string | null;
  interval: BillingInterval | null;
  /** Stripe's status: trialing | active | past_due | unpaid | canceled | incomplete | … */
  status: string | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  trialEnd: string | null;
  /** The last renewal failed and Stripe is retrying. */
  paymentFailed: boolean;
}

export interface AcademyBillingInvoice {
  id: string;
  number: string | null;
  status: string;
  amountDue: Money;
  amountPaid: Money;
  createdAt: string;
  /** Stripe-hosted invoice page / PDF. */
  hostedUrl: string | null;
  pdfUrl: string | null;
}

export interface AcademyBillingView {
  /** false: this environment has no Stripe key, so plans can't be paid for here yet. */
  configured: boolean;
  canManage: boolean;
  subscription: AcademySubscription | null;
  /** Newest first; only for `settings.billing.manage`. */
  invoices: readonly AcademyBillingInvoice[];
  /** AI top-up packs (row 20.32): purchased credits left and the packs on sale here. */
  aiTopUps: AiTopUpsView;
  /** Video Analytics packs: purchased videos left and the packs on sale (none while off). */
  videoTopUps: VideoTopUpsView;
}

/** Why an add-on can't be bought on the Billing page (ACA-750). */
export type BillingAddOnNotSold =
  | "included"
  | "contract"
  | "not_sold"
  | "not_self_serve"
  | "no_price";

/** One catalogue add-on on the Billing page: its price on the academy's plan, and whether it runs. */
export interface BillingAddOn {
  /** The catalogue id (`own_domain`, `white_label`, …). */
  id: string;
  /** The price per billing period on the academy's plan, integer minor units; null when not sold here. */
  amountMinor: number | null;
  currency: string | null;
  interval: BillingInterval | null;
  /** Why it can't be bought here, or null when it can. */
  notSold: BillingAddOnNotSold | null;
  active: boolean;
  /** How it runs: bought here, an Academorix grant, the order form, or a trial. */
  source: "purchase" | "operator" | "contract" | "trial" | null;
  /** Running with an end already scheduled (ISO): it runs, and is paid for, until then. */
  endsAt: string | null;
  /** The academy can buy it now (the server's answer). */
  canBuy: boolean;
  /** The academy bought it and can stop it at the end of the paid period. */
  canCancel: boolean;
}

/** The add-ons the academy can buy on top of its plan (`GET /tenancy/billing/add-ons`). */
export interface BillingAddOnsView {
  /** A paid plan runs; false: choose a plan before buying an add-on. */
  subscribed: boolean;
  addOns: readonly BillingAddOn[];
}

export interface BillingAddOnResult {
  addOn: BillingAddOn;
  billing: BillingAddOnsView;
}

/** A top-up pack on sale in the academy's billing currency. */
/** One higher plan that includes some of the academy's paid add-ons (stacking governance, ACA-769). */
export interface AddOnStackingOffer {
  /** The higher plan that includes them. */
  plan: AcademyPlanId;
  /** The academy's add-ons that plan includes (catalogue ids, catalogue order). */
  addOns: readonly string[];
  /** What those add-ons cost a month on the academy's plan, integer minor units. */
  stackedMonthlyMinor: number;
  /** How much more the higher plan costs a month, integer minor units. */
  gapMonthlyMinor: number;
  /** The higher plan's monthly price as quoted to the academy. */
  planMonthlyMinor: number;
  /** True when the add-ons cost at least the step up: upgrading is the better deal. */
  passesGap: boolean;
  currency: string;
}

/** What the academy's add-ons cost against the plan that includes them (`GET /tenancy/add-ons/stacking`). */
export interface AddOnStackingView {
  /** The plan the add-ons are priced on; null when there is nothing to compare. */
  plan: string | null;
  /** The comparison to show, or null. */
  offer: AddOnStackingOffer | null;
  /** Every higher self-serve plan that includes at least one of the add-ons, cheapest first. */
  offers: readonly AddOnStackingOffer[];
}

export interface AiTopUpPackOffer {
  /** An old answer pack (`ai_…`) or, with Sidekick packs on sale, a credit pack (`sidekick_…`). */
  id: AiCreditPackId;
  credits: number;
  price: Money;
}

export interface AiTopUpsView {
  /** Purchased AI credits not yet spent and not expired (used after the plan's allowance). */
  remaining: number;
  /** When the next unspent credits expire; null with none left. */
  nextExpiresAt: string | null;
  packs: readonly AiTopUpPackOffer[];
}

/** A Video Analytics pack on sale in the academy's billing currency. */
export interface VideoTopUpPackOffer {
  id: VideoPackId;
  videos: number;
  price: Money;
}

export interface VideoTopUpsView {
  /** Purchased videos not yet spent and not expired (used after the plan's monthly videos). */
  remaining: number;
  /** When the next unspent videos expire; null with none left. */
  nextExpiresAt: string | null;
  packs: readonly VideoTopUpPackOffer[];
}

export interface BuyVideoTopUpResult {
  /** Open this Stripe Checkout page to pay; the videos arrive once Stripe confirms. */
  checkoutUrl: string;
  /** True when the videos were granted already (local fake provider). */
  granted: boolean;
  videoTopUps: VideoTopUpsView;
}

export interface BuyAiTopUpResult {
  /** Open this Stripe Checkout page to pay; the credits arrive once Stripe confirms. */
  checkoutUrl: string;
  /** True when the credits were granted already (local fake provider). */
  granted: boolean;
  aiTopUps: AiTopUpsView;
}

export interface SubscribeAcademyPlanResult {
  /** Open this Stripe Checkout page to finish; null when the plan changed in place. */
  checkoutUrl: string | null;
  billing: AcademyBillingView;
  plan: AcademyPlanView;
}

export interface CreatedAcademy {
  tenantId: Id<"tenant">;
  slug: string;
  name: string;
  plan: AcademyPlanView;
  /**
   * The dedupe id of the server-side ad conversion, only when `attribution.advertising` was
   * true: fire the sign-up pixel with this id so the ad platform counts it once. Null otherwise.
   */
  conversionEventId: string | null;
}

export interface SignupApi {
  /** `POST /signup/account` (public, rate-limited). */
  registerAccount(input: RegisterAccountInput): Promise<RegisterAccountResult>;
  /**
   * `POST /signup/status` (public, rate-limited): has the address this claim was issued for been
   * verified, on any device? Unknown / expired claim → `{ verified: false }` (same shape).
   */
  signupStatus(input: { claim: string }): Promise<{ verified: boolean }>;
  /** `POST /signup/resend` (public, rate-limited). Same answer for every address. */
  resendVerification(input: {
    email: string;
    callbackURL: string;
  }): Promise<{ status: "verification_sent" }>;
  /**
   * `POST /identity/password/forgot` (public, rate-limited): email a password-reset link that
   * opens the console's `/reset-password`. Same answer for every address (no enumeration).
   */
  requestPasswordReset(input: {
    email: string;
    locale: "en" | "ar" | "ru";
    /** Cloudflare Turnstile token (action `password-reset`), sent while `passwordCaptcha` is true. */
    turnstileToken?: string;
  }): Promise<{ status: "reset_sent" }>;
  /**
   * `POST /identity/password/reset` (public): the emailed link's token + a new password (12–128
   * characters). Signs out the account's other sessions. A spent / expired token answers
   * `invalid_argument`.
   */
  resetPassword(input: {
    token: string;
    newPassword: string;
    /** Cloudflare Turnstile token (action `password-reset-confirm`), sent while `passwordCaptcha` is true. */
    turnstileToken?: string;
  }): Promise<{ status: "password_reset" }>;
  /**
   * The last link sent to `email` — fixture and a LOCAL backend only (`GET /dev/signup-outbox`);
   * null when nothing was sent. Any deployed environment answers `not_found`.
   */
  signupOutbox(email: string): Promise<SignupOutboxEntry | null>;
  /**
   * Completes a fixture verification link and returns the session token. Over http the link is
   * Better Auth's own (it signs the browser in and redirects), so this answers
   * `failed_precondition` there.
   */
  verifyAccount(input: { token: string }): Promise<{ token: string }>;
  /**
   * `GET /signup/availability` (public) — `open: false` while sign-up is invite-only; `captcha` when
   * Turnstile is enforced on sign-up and the sign-in link; `passwordCaptcha` when it is on password
   * sign-in and password reset (ACA-2952 wave 2).
   */
  signupAvailability(): Promise<{ open: boolean; captcha: boolean; passwordCaptcha: boolean }>;
  /** `GET /signup/slug-availability` (public, rate-limited). */
  workspaceSlugAvailability(slug: string): Promise<WorkspaceSlugAvailability>;
  /** `GET /signup/data-regions` — the cell's data region and whether the choice is shown. */
  signupDataRegions(): Promise<SignupDataRegions>;
  /** `POST /signup/academy` — a verified, signed-in account without an academy of this slug. */
  createAcademy(input: CreateAcademyInput): Promise<CreatedAcademy>;
  /** `GET /tenancy/plan` — the active academy's plan, trial state, limits and usage. */
  academyPlan(): Promise<AcademyPlanView>;
  /**
   * `GET /tenancy/suspension` — why the active academy is suspended and whether the caller can pay
   * the overdue invoice (ACA-3186). Answers while the academy is suspended.
   */
  academySuspension(): Promise<AcademySuspension>;
  /** `GET /tenancy/readiness` — setup steps (state, reason, deep link) and whether Go live is allowed. */
  readiness(): Promise<ReadinessView>;
  /** `POST /tenancy/go-live` — leave setup mode; refused with the reason while required steps are open. */
  goLive(input: { idempotencyKey: string }): Promise<ReadinessView>;
  /**
   * `POST /tenancy/plan/choose` — choose Starter, Pro or Business (`settings.billing.manage`).
   * Makes the plan active at once and lifts read-only; Enterprise answers
   * `failed_precondition` (arranged with sales). Works while the academy is read-only.
   */
  chooseAcademyPlan(input: {
    idempotencyKey: string;
    plan: AcademyPlanId;
  }): Promise<AcademyPlanView>;
  /** `GET /tenancy/billing` — the Academorix subscription and its invoices. */
  academyBilling(): Promise<AcademyBillingView>;
  /**
   * `POST /tenancy/billing/subscribe` — the first time a Stripe Checkout link (the rest of the
   * trial carries over); afterwards the plan changes in place (upgrades invoiced now with
   * proration, downgrades credited). `settings.billing.manage`; works while read-only.
   */
  subscribeAcademyPlan(input: {
    idempotencyKey: string;
    plan: AcademyPlanId;
    interval: BillingInterval;
    successUrl: string;
    cancelUrl: string;
  }): Promise<SubscribeAcademyPlanResult>;
  /**
   * `GET /tenancy/add-ons/stacking` — what the academy's running add-ons (plus `adding`, the ones
   * about to be bought) cost a month against the self-serve plan that includes them: "These
   * add-ons cost X a month; Business includes them for Y more." `settings.billing.manage`.
   */
  academyAddOnStacking(input?: { adding?: readonly string[] }): Promise<AddOnStackingView>;
  /**
   * `GET /tenancy/billing/usage` — the month's metered usage (managed SMS / WhatsApp, Sidekick
   * credits, Video Analytics videos, storage) against the plan's allowances, each meter's alert
   * level and what use past them comes to (R1-73). `settings.billing.manage`; `ledger` is null
   * outside an active self-serve plan.
   */
  academyUsageLedger(): Promise<{ ledger: AcademyUsageLedger | null }>;
  /**
   * `GET /tenancy/billing/add-ons` — every catalogue add-on with its price on the academy's plan,
   * interval and currency (or why it isn't sold here) and whether it runs (ACA-750).
   * `settings.billing.manage`.
   */
  billingAddOns(): Promise<BillingAddOnsView>;
  /**
   * `POST /tenancy/billing/add-ons/:addOn/buy` — buy an add-on on top of the plan, charged now with
   * the plan's card (its own Stripe subscription). A paid plan and `settings.billing.manage`.
   */
  buyAddOn(input: { idempotencyKey: string; addOn: string }): Promise<BillingAddOnResult>;
  /** `POST /tenancy/billing/add-ons/:addOn/cancel` — stop a bought add-on at the end of its paid period. */
  cancelAddOn(input: { idempotencyKey: string; addOn: string }): Promise<BillingAddOnResult>;
  /** `POST /tenancy/billing/portal` — Stripe's hosted portal (card, invoices, cancel). */
  academyBillingPortal(input: { returnUrl: string }): Promise<{ url: string }>;
  /**
   * `POST /tenancy/billing/ai-top-up` — buy an AI top-up pack (one-time Stripe Checkout in the
   * academy's billing currency). `settings.billing.manage` and a paid plan.
   */
  buyAiTopUp(input: {
    idempotencyKey: string;
    pack: AiCreditPackId;
    successUrl: string;
    cancelUrl: string;
  }): Promise<BuyAiTopUpResult>;
  /**
   * `POST /tenancy/billing/video-top-up` — buy a Video Analytics pack (one-time Stripe Checkout
   * in the academy's billing currency). `settings.billing.manage`, a paid plan, packs on sale.
   */
  buyVideoTopUp(input: {
    idempotencyKey: string;
    pack: VideoPackId;
    successUrl: string;
    cancelUrl: string;
  }): Promise<BuyVideoTopUpResult>;
}

/** A write refused because the academy is read-only (trial ended, no plan chosen yet). */
export function isReadOnlyError(e: unknown): boolean {
  return (
    isApiError(e, "failed_precondition") && e.details.some((d) => d.field === PLAN_STATUS_FIELD)
  );
}

/** A write refused by the academy's plan limit (show an upgrade prompt, not a plain error). */
export function isPlanLimitError(e: unknown): boolean {
  return (
    isApiError(e, "failed_precondition") && e.details.some((d) => d.field === PLAN_LIMIT_FIELD)
  );
}

/** Which limit refused it, when it was one. */
export function planLimitKind(e: unknown): PlanLimitKind | null {
  if (!isPlanLimitError(e)) return null;
  const d = (e as { details: readonly { field: string; message: string }[] }).details.find(
    (x) => x.field === PLAN_LIMIT_FIELD,
  );
  const k = d?.message;
  return k === "athletes" || k === "branches" || k === "staffLogins" ? k : null;
}
