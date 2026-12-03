/*
 * Wire types of the Support Service (spec 046). Ids are public prefixed ids; times ISO 8601.
 */

import type { OperatorUsageCountersWire } from "../actions/operator-academy-usage";

export type { OperatorUsageCountersWire } from "../actions/operator-academy-usage";

export interface PersonRefWire {
  userId: string;
  name: string;
}

export interface SupportGrantWire {
  /** `sag_…` */
  id: string;
  scope: "account" | "academy";
  status: "active" | "revoked" | "expired";
  reason: string;
  /** Special Allowance: medical, safeguarding and clinical messages opened. */
  special: boolean;
  hours: number;
  grantor: PersonRefWire;
  impersonated: PersonRefWire;
  /** The academy (`academy` scope); null for `account`. */
  tenantId: string | null;
  createdAt: string;
  expiresAt: string;
  endedAt: string | null;
  /** The caller created this grant (may revoke and see its activity). */
  mine: boolean;
  /** The caller may revoke it (grantor, or an Academy Owner for an academy grant). */
  canRevoke: boolean;
  /** Operator activity: sessions entered and the latest action (criterion 2.2). */
  activity: { sessions: number; lastEnteredAt: string | null; lastActionAt: string | null };
}

export interface SupportActivityEntryWire {
  at: string;
  operatorName: string;
  method: string;
  /** The route; special-category routes show only the service unless the caller may reveal. */
  route: string;
  service: string;
  outcome: string | null;
  /** True when route details were hidden (criterion 4.3). */
  redacted: boolean;
}

/** One request support served in an academy (the Ops workbench's request log, ACA-2445). */
export interface OperatorRequestLogEntryWire {
  id: string;
  at: string;
  /** Null while the request is still running (or it never finished). */
  endedAt: string | null;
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

export interface OperatorRequestLogWire {
  /** Newest first. */
  entries: OperatorRequestLogEntryWire[];
  nextCursor: string | null;
}

export interface SupportActivityWire {
  grant: SupportGrantWire;
  sessions: {
    id: string;
    operatorName: string;
    startedAt: string;
    endedAt: string | null;
    endReason: string | null;
  }[];
  entries: SupportActivityEntryWire[];
}

export interface ActingForWire {
  operatorUserId: string;
  operatorName: string;
  grantId: string;
  grantScope: string;
  sessionId: string;
  special: boolean;
  expiresAt: string;
  /** The Impersonated Member's display name for the banner. */
  memberName: string;
}

export interface SupportSessionWire {
  /** The caller carries the Operator Flag (outside a session). */
  operator: boolean;
  /**
   * This sign-in completed a second factor, so the Operator Console opens (criterion 5.3).
   * False whenever `operator` is false.
   */
  operatorFactor: boolean;
  capabilities: string[];
  /**
   * The operator's own name and sign-in email (they see only themselves); null outside the
   * Operator Console's session (not an operator, or acting for a member).
   */
  self: { name: string; email: string | null } | null;
  /** Present inside an Impersonation Session: drives the Impersonation Banner. */
  actingFor: ActingForWire | null;
  /**
   * The operator session policy for this session (null when not an operator): `idle` = locked
   * until a second factor is proved again (the Ops app shows its lock screen), `expired` = past
   * the operator maximum age (it signs out), `enrol` = the operator has one second factor or no
   * unused backup codes (ACA-2764: Ops opens with two factors plus codes; the app asks for what is
   * missing). The server refuses every operator route in these states; this only tells the app
   * which screen to show and when to lock itself.
   */
  operatorSession: {
    state: "active" | "idle" | "expired" | "enrol";
    /** When the session passes the operator maximum age, ISO 8601. */
    expiresAt: string;
    /** The idle timeout in minutes (the app's own lock timer). */
    idleMinutes: number;
    /** A second factor was proved in the last few minutes (a sensitive write would pass now). */
    freshFactor: boolean;
  } | null;
}

export interface OperatorTenantWire {
  id: string;
  name: string;
  slug: string;
  status: string;
  plan: string | null;
  planStatus: string | null;
  trialEndsAt: string | null;
  country: string | null;
  /** The academy's home data region (ADR 0046): a registry id, e.g. `uae`. */
  dataRegion: string;
  createdAt: string;
  /**
   * Whether the academy is live (out of setup mode); null when tenancy could not say. A
   * sandbox and an academy Academorix provisioned are live from the start.
   */
  live: boolean | null;
  /** When the academy went live; null in setup, for a sandbox, or when tenancy could not say. */
  liveAt: string | null;
  /** Usage counts only — never a name (criterion 5.5). Null = not reported yet. */
  usage: { branches: number | null; athletes: number | null; staffLogins: number | null };
  /** The plan's limits (null = unlimited, or no plan record). */
  limits: { branches: number | null; athletes: number | null; staffLogins: number | null };
  /**
   * Open safeguarding cases and nobody on the safeguarding lead rota (a yes or no, never a case);
   * null when the care service could not say.
   */
  noSafeguardingLead: boolean | null;
  /**
   * ACA-2633 (board OpsAcademies "Monthly"): what the academy pays a month for its plan, integer
   * minor units (a yearly plan spread over 12, as the MRR tile counts it); `amountMinor` 0 while
   * it is not billed (trial, cancelled). Null when billing could not be read.
   */
  monthly: { amountMinor: number; currency: string } | null;
  /** When anyone in the academy was last active (a time only, never who); null when unknown. */
  lastActiveAt: string | null;
  /**
   * The organization's owner (founding owner first) as a name only, the person an operator
   * contacts; null when none is recorded or identity could not say.
   */
  owner: { userId: string; name: string } | null;
  /** The founding offer key the academy holds (L13), or null without one. */
  foundingOffer: string | null;
}

export interface OperatorGrantWire {
  id: string;
  scope: "account" | "academy";
  tenantId: string | null;
  tenantName: string | null;
  grantorName: string;
  impersonatedName: string;
  reason: string;
  special: boolean;
  expiresAt: string;
}

/** One academy's plan + Stripe Billing state for the ops console (ADR-0015). No person, no Stripe id. */
export interface OperatorSubscriptionWire {
  tenantId: string;
  name: string;
  slug: string;
  plan: string | null;
  planStatus: string | null;
  trialEndsAt: string | null;
  interval: string | null;
  billingStatus: string | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  lastPaymentFailedAt: string | null;
  /** `country_mismatch` while ops must review the billing country (row 20.17). */
  reviewFlag?: string | null;
  reviewNote?: string | null;
  /** The billing currency once quoted; null before the first checkout. */
  currency?: string | null;
  /** When the billing record was opened (checkout started); null before checkout. */
  billingStartedAt?: string | null;
}

/** Customer academies only (demo academies excluded). Money in minor units of `currency`. */
export interface OperatorRevenueSummaryWire {
  currency: string;
  /** Base plan price only (extra athletes and Enterprise contracts are not in it). */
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

/** One month of the growth series (UTC month, `YYYY-MM`). Counts only: no academy, no person. */
export interface OperatorGrowthMonthWire {
  month: string;
  /** Customer academies created in the month. */
  signups: number;
  /** Customer academies created up to the end of the month (running total). */
  academies: number;
  /** Academies now billed whose billing record was opened in the month. */
  billingStarted: number;
  /** Running total of `billingStarted` (academies now billed, by when billing began). */
  billedTotal: number;
}

export interface OperatorGrowthWire {
  /** Oldest first, ending with the current month. */
  months: OperatorGrowthMonthWire[];
  /** Customer academies created before the first month shown. */
  earlierSignups: number;
}

/** One academy's Academorix Pay state for the ops console's Payments module (ADR-0015). No person. */
export interface OperatorPaymentsWire {
  tenantId: string;
  name: string;
  slug: string;
  /** not_started · onboarding · restricted · active (Stripe Connect). */
  connectState: "not_started" | "onboarding" | "restricted" | "active";
  /** `acct_…` masked to its last 4. */
  accountRef: string | null;
  country: string | null;
  chargesEnabled: boolean;
  payoutsEnabled: boolean;
  /** Stripe requirements still due (count only). */
  currentlyDueCount: number;
  /** Stripe's requirement keys still due (names such as `external_account`, never a value). */
  currentlyDue: string[];
  /** When the connected account last changed (the due list is as of then); null when not connected. */
  connectUpdatedAt: string | null;
  /** Last 30 days of succeeded direct charges, per currency; fees gross of refunds. */
  fees30d: OperatorFeeTotalWire[];
  openDisputes: number;
  nextEvidenceDueBy: string | null;
  /** False when the academy's payments could not be read; the other fields are then empty. */
  available: boolean;
}

export interface OperatorFeeTotalWire {
  currency: string;
  charges: number;
  chargedMinor: number;
  feeMinor: number;
}

/** Payments tiles over customer academies; fees per currency (never summed across currencies). */
export interface OperatorPaymentsSummaryWire {
  academies: number;
  active: number;
  /** Onboarding or restricted: started, not yet taking charges and paying out. */
  pending: number;
  notStarted: number;
  openDisputes: number;
  /** Academies with an open dispute whose evidence is due within 3 days. */
  evidenceDueSoon: number;
  fees30d: OperatorFeeTotalWire[];
}

/** One currency of an academy's Stripe balance, as Stripe reports it now. */
export interface OperatorBalanceLineWire {
  currency: string;
  /** Ready to pay out. */
  availableMinor: number;
  /** Charged, not yet settled. */
  pendingMinor: number;
}

/** One payout of an academy's connected account to its bank: amount, status and dates only. */
export interface OperatorPayoutWire {
  /** `po_…` masked to its last 4. */
  ref: string;
  amountMinor: number;
  currency: string;
  /** Stripe's payout status: paid · pending · in_transit · canceled · failed. */
  status: string;
  /** The day the bank should have it (YYYY-MM-DD). */
  arrivalDate: string;
  createdAt: string;
}

/**
 * One academy's live Stripe balance and recent payouts for the ops console (row 20.19). Amounts
 * and statuses only: no bank account, no destination, no person.
 */
export interface OperatorTenantPaymentsWire {
  tenantId: string;
  connectState: "not_started" | "onboarding" | "restricted" | "active";
  /** `acct_…` masked to its last 4. */
  accountRef: string | null;
  payoutsEnabled: boolean;
  /** False when the academy has no connected account or Stripe could not be read just now. */
  live: boolean;
  balances: OperatorBalanceLineWire[];
  /** Newest first, at most 25. */
  payouts: OperatorPayoutWire[];
  /** When Stripe was read. */
  fetchedAt: string;
}

/**
 * One catalogue add-on on an academy's Ops page (ACA-2501): whether it runs, since when, who
 * started it (a purchase, an Ops grant, a contract, a trial) and until when, how the academy's
 * plan has it, and what Ops may do with it. The server decides `grantable` and `endable`.
 */
export interface OperatorAddOnWire {
  /** The catalogue id (`own_domain`, …). */
  id: string;
  /** The catalogue name in English (the Ops page shows its own words where it has them). */
  name: string;
  active: boolean;
  /** Start of the running stretch (ISO); null when not running. */
  since: string | null;
  source: "purchase" | "operator" | "contract" | "trial" | null;
  /** Not running: when its last stretch ended (ISO), or null. */
  endedAt: string | null;
  /** Running with an end already set (ISO): it runs until then. */
  endsAt: string | null;
  /** How the academy's plan has it; null when the academy has no known plan. */
  onPlan: "included" | "price" | "contract" | "not_sold" | null;
  /** Ops may grant it now (roster `billing`). */
  grantable: boolean;
  /** Ops may end it now: it runs as an Ops grant or a contract. */
  endable: boolean;
}

export interface OperatorTenantAddOnsWire {
  tenantId: string;
  /** The academy's plan id, or null when it has none on record. */
  plan: string | null;
  /** Every catalogue add-on, catalogue order. */
  addOns: OperatorAddOnWire[];
}

export interface EnteredSessionWire {
  sessionId: string;
  /**
   * A bearer session token for the Impersonated Member, carrying the impersonation marker. It is
   * a credential: never logged; the operator console keeps it in memory / sessionStorage only.
   */
  token: string;
  expiresAt: string;
  grantId: string;
  memberName: string;
}

export interface HelpArticleWire {
  id: string;
  title: string;
  /** One line shown under the title (the topic's Studio summary); null for built-in entries. */
  summary: string | null;
  url: string;
}

export interface HelpWire {
  route: string;
  articles: HelpArticleWire[];
  /** The Help Centre; "" while `support.helpCentre.url` is unset (ACA-2124): show no link. */
  helpCentreUrl: string;
  /** Help Centre search, shown when `articles` is empty (criterion 6.6); "" = none, as above. */
  searchUrl: string;
}

/** Which sign-in screen a slide is for (Studio `signInSlide.context`, ACA-757). */
export type SignInSlideContextWire = "signin" | "signup";

/** The scenes the console can draw (its `SIGN_IN_SCENES`); a slide naming another is never sent. */
export type SignInSlideSceneWire =
  | "coach"
  | "family"
  | "front_desk"
  | "owner"
  | "trial"
  | "founding";

/** One slide of the console's sign-in panel (Studio `signInSlide`, ACA-757). */
export interface SignInSlideWire {
  /** The document's slug (also the analytics `slide_id`). */
  id: string;
  scene: SignInSlideSceneWire;
  title: string;
  /** "" when the document has no body. */
  body: string;
  /** `YYYY-MM-DD`: shown from this day; null = at once. */
  from: string | null;
  /** `YYYY-MM-DD`: shown until the end of this day; null = no end. */
  until: string | null;
}

/**
 * `GET /public/console-content`: the published slides of one sign-in screen. EMPTY while the
 * `console.content.sanity` flag is off, nothing is published or the CDN can't be read: the
 * console then shows its built-in slides, so sign-in never depends on Sanity.
 */
export interface SignInSlidesWire {
  context: SignInSlideContextWire;
  slides: SignInSlideWire[];
}

/** One "What's new" note (Studio `whatsNewNote`, ACA-757). */
export interface WhatsNewNoteWire {
  /** The document's slug. */
  id: string;
  title: string;
  summary: string;
  /** `YYYY-MM-DD`. */
  publishedAt: string;
  /** An https link to the full note; null = none. */
  href: string | null;
}

/** `GET /support/whats-new`: the newest notes for the caller's personas; empty = the built-ins. */
export interface WhatsNewNotesWire {
  notes: WhatsNewNoteWire[];
}

export interface SupportTicketWire {
  /** `stk_…` */
  id: string;
  createdAt: string;
  status: string;
}

/** A ticket in a list ("My requests" / the operator queue). */
export interface SupportTicketSummaryWire {
  /** `stk_…` */
  id: string;
  /** open | waiting_on_member | resolved | closed */
  status: string;
  category: string;
  surface: string;
  route: string;
  /** First 120 characters of the opening message. */
  preview: string;
  createdAt: string;
  updatedAt: string;
  closedAt: string | null;
  /** Whether the caller filed it (owners / admins also see the academy's other tickets). */
  mine: boolean;
  /** What the caller may do now (server's answer; the client never recomputes it). */
  can: { reply: boolean; close: boolean };
}

export interface SupportTicketMessageWire {
  /** `stm_…`, or the ticket id for the opening message. */
  id: string;
  authorKind: "member" | "operator";
  authorName: string;
  body: string;
  /** `fil_…` platform/files ids, never URLs. */
  fileRefs: string[];
  createdAt: string;
}

export interface SupportTicketDetailWire {
  ticket: SupportTicketSummaryWire;
  /** Oldest first; the opening message is the first entry. */
  messages: SupportTicketMessageWire[];
  /** Files support asked for in this thread (ACA-949), oldest first. */
  fileRequests: SupportFileRequestWire[];
}

/**
 * A file an operator asked for inside a support case (ACA-949). The ask itself is the operator's
 * message `messageId` in the thread; this carries ids only.
 */
export interface SupportFileRequestWire {
  /** sfq_… */
  id: string;
  /** The operator's message (stm_…) that asks for it. */
  messageId: string;
  /** `open` until the member sends a file, then `sent`. */
  status: "open" | "sent";
  /** The sent file (fil_…, a private `support_file` upload); null while open. */
  fileId: string | null;
  createdAt: string;
  sentAt: string | null;
}

/** The operator queue's row: the summary plus the academy it belongs to. */
export interface OperatorTicketWire extends SupportTicketSummaryWire {
  tenantId: string;
  userId: string;
  appVersion: string;
  locale: string;
}

/**
 * The support chat answer for the apps (`GET /support/chat/identity`): which provider the platform
 * runs (`support.chat.provider`). "none", the only choice: the apps load no chat (in-app support).
 */
export interface SupportChatIdentityWire {
  provider: "none";
}

/** An academy owner on the ops console's detail page: name and a MASKED address only. */
export interface OperatorOwnerWire {
  userId: string;
  name: string;
  /** "o•••@gmail.com" — the full address never leaves the server. */
  emailMasked: string;
  emailVerified: boolean;
}

/** An academy's admin or finance member on the ops console's detail page: masked address only. */
export interface OperatorStaffWire extends OperatorOwnerWire {
  role: "admin" | "finance";
}

/** One entry of an academy's operator trail: a note, or an operator action with its reason. */
export interface OperatorLogEntryWire {
  id: string;
  kind: "note" | "action";
  action: string | null;
  body: string;
  operatorName: string;
  at: string;
  /** ACA-2446: "assistant" = confirmed on an Ops assistant card ("AI suggested"); null = typed. */
  origin: "assistant" | null;
}

/** The ops console's academy page (feedback #62). Counts, plan, billing state; no member data. */
export interface OperatorTenantDetailWire {
  tenant: OperatorTenantWire;
  subscription: OperatorSubscriptionWire | null;
  payments: OperatorPaymentsWire | null;
  owners: OperatorOwnerWire[];
  /** Admin and finance members (a person holding both appears twice). */
  staff: OperatorStaffWire[];
  /** Feature flags overridden for this academy. */
  flags: { key: string; value: boolean | number | string | null; updatedAt: string }[];
  /** Support access the academy has granted and that is still open. */
  grants: OperatorGrantWire[];
  log: OperatorLogEntryWire[];
  /**
   * The operator who marked the academy live from the ops console (the newest `academy.went_live`
   * trail entry); null when the academy is not live, went live from its own Go live, or was
   * provisioned live.
   */
  liveMarkedBy: { operatorName: string; at: string } | null;
  /** The founding offer the academy holds (L13), or null without one. */
  offer: OperatorFoundingOfferWire | null;
  /** The data processing agreement the academy accepted (read-only), or null when none is recorded. */
  dpa: OperatorDpaAcceptanceWire | null;
  /** The academy's business type and the modules added to it (ACA-2583); null when tenancy could not say. */
  typeModules: OperatorTypeModulesWire | null;
  /** ACA-2634: AI credits and text messages used this month (each null when its service could not say). */
  usageCounters: OperatorUsageCountersWire;
  /** ACA-2634: the subscription's price, held price and card, and its invoices; null when billing could not say. */
  billing: OperatorBillingCardWire | null;
  /**
   * Stacking governance for this academy (ACA-2492): its add-ons against every higher plan that
   * includes them, and the Ops exception in force. Null when tenancy did not answer.
   */
  stacking: OperatorStackingWire | null;
}

/**
 * ACA-2634 (board OpsAcademy Subscription card and Recent payments): the academy's Academorix
 * subscription as billing answered it. Money in integer minor units; a card is its brand, last four
 * and expiry only; an invoice is its number, status, amounts, date and Stripe's hosted page.
 */
export interface OperatorBillingCardWire {
  /** Whether this environment can take subscription payments. */
  configured: boolean;
  price: {
    amountMinor: number;
    currency: string;
    interval: "month" | "year";
    /** The list price in force when the academy's own price is held below it; null otherwise. */
    heldListMinor: number | null;
    /** When a held price ends (YYYY-MM-DD); null when not held or no end is set. */
    heldUntil: string | null;
  } | null;
  card: { brand: string; last4: string; expMonth: number; expYear: number } | null;
  /** Newest first, drafts left out; null when Stripe could not be read. */
  invoices: OperatorInvoiceWire[] | null;
}

/** One of the academy's own Academorix subscription invoices. */
export interface OperatorInvoiceWire {
  id: string;
  number: string | null;
  status: string;
  amountDue: { amountMinor: number; currency: string };
  amountPaid: { amountMinor: number; currency: string };
  createdAt: string;
  hostedUrl: string | null;
}

/**
 * "Modules added to this type" (ACA-2583, CTO ruling 2): the academy's business type, and each
 * module the type leaves out with whether an operator added it for this academy. Module keys and
 * catalogue labels only.
 */
export interface OperatorTypeModulesWire {
  businessType: string;
  /** The type's label, e.g. "Sports academy". */
  businessTypeLabel: string;
  /** Every module the type leaves out, in catalogue order; `added` = an operator added it back. */
  modules: { key: string; label: string; added: boolean }[];
}

/**
 * One higher plan that includes some of the academy's paid add-ons (ACA-769 / ACA-2492): what
 * those add-ons cost a month on the academy's plan against how much more the plan costs. Integer
 * minor units of `currency`, the academy's own quote.
 */
export interface OperatorStackingOfferWire {
  plan: string;
  /** Catalogue add-on ids, catalogue order. */
  addOns: string[];
  stackedMonthlyMinor: number;
  gapMonthlyMinor: number;
  /** The higher plan's monthly price as quoted to the academy (Enterprise: its "from" price). */
  planMonthlyMinor: number;
  /** The add-ons cost at least the step up: upgrading is the better deal. */
  passesGap: boolean;
  currency: string;
}

/** An Ops stacking exception in force (ACA-2492): the academy is shown no comparison until `endsAt`. */
export interface OperatorStackingExceptionWire {
  reason: string;
  endsAt: string;
  setAt: string;
  /** The operator who set it; null when the account is gone or the name lookup failed. */
  setByName: string | null;
}

/** An academy's stacking governance as Ops sees it (ACA-2492). */
export interface OperatorStackingWire {
  /** The plan the add-ons are priced on; null when there is nothing to compare. */
  plan: string | null;
  /**
   * The comparison the academy itself sees now on Settings > Plan and at checkout (its own read:
   * self-serve plans only). Null when it sees none: an exception runs, or only a plan it can't
   * choose itself (Enterprise) includes the add-ons.
   */
  shown: OperatorStackingOfferWire | null;
  /** Every higher plan that includes at least one of the add-ons, cheapest first, Enterprise included. */
  offers: OperatorStackingOfferWire[];
  exception: OperatorStackingExceptionWire | null;
}

/**
 * The data processing agreement an academy accepted, as Ops shows it (read-only; tenancy migration 65).
 * `version` is "v1.0", or "v1.0 (pre-record)" for an academy founded before acceptance was recorded
 * (`preRecord`; then `acceptedAt` and `acceptedByName` are null). `acceptedByName` is the member's
 * name, the same detail the page already shows for owners; null when the account no longer exists.
 */
export interface OperatorDpaAcceptanceWire {
  version: string;
  preRecord: boolean;
  acceptedAt: string | null;
  acceptedByName: string | null;
}

/**
 * An academy's founding offer as the operator sees it (L13 review, finding 5; ACA-2135). `monthly`
 * is the price during the offer in integer minor units (0 while it is free). `notApplicable`
 * `lock_ended`: the free months are over (`no_price_for_market` is kept for older answers).
 */
export interface OperatorFoundingOfferWire {
  key: string;
  applies: boolean;
  notApplicable: "no_price_for_market" | "lock_ended" | null;
  /** ISO time the free months end; null without a grant time. */
  lockedUntil: string | null;
  monthly: { amountMinor: number; currency: string } | null;
  /** ISO time the first charge at list price falls; null without a grant time. */
  firstChargeAt: string | null;
  /** Checkout finished once: the offer can no longer be set or cleared from the ops console. */
  firstCheckoutDone: boolean;
}

/** An academy that signed up and has not become a paying customer (the ops console's Leads). */
export interface OperatorLeadWire {
  tenantId: string;
  name: string;
  slug: string;
  country: string | null;
  createdAt: string;
  /** setup (sign-up not finished) · exploring (trial, no athletes) · activated (trial with athletes) · lapsed (trial ended). */
  stage: "setup" | "exploring" | "activated" | "lapsed";
  planStatus: string | null;
  trialEndsAt: string | null;
  athletes: number | null;
  staffLogins: number | null;
}

/** One flag of the catalogue with the global override (ops console, Feature flags). */
export interface OperatorFlagWire {
  key: string;
  kind: string;
  type: string;
  label: string;
  /** The catalogue default in this environment. */
  default: boolean | number | string;
  /** The global override, or null. */
  override: boolean | number | string | null;
  tenantOverridable: boolean;
  /** Plans that include it; null = every plan. */
  plans: string[] | null;
  /** An attestation flag's statement, status and newest record (ACA-2587); null for the rest. */
  attestation: OperatorAttestationWire | null;
}

/**
 * An attestation flag (ACA-2587): what switching it on confirms, and who confirmed which version
 * when. Ids, versions and times only: the operator's reason stays in config's override history.
 */
export interface OperatorAttestationWire {
  /** The document it is about (repository path). */
  document: string;
  /** The version in force: what switching it on now confirms (send it as `attestedVersion`). */
  version: string;
  /** The statement confirmed, in English, exactly as shown (never translated). */
  statement: string;
  /**
   * current: on, attested at the version in force · legacy: on before versioning, nobody named ·
   * stale: on, but the statement changed (reads off until confirmed again) · off.
   */
  status: "current" | "legacy" | "stale" | "off";
  /** The newest record; null when there is none (never attested, or legacy). */
  record: {
    id: string;
    state: "attested" | "withdrawn";
    version: string;
    /** The operator (`usr_…`). */
    actorUserId: string;
    at: string;
  } | null;
}

export interface OperatorHealthWire {
  environment: string;
  /** Encore deploy id and the git revision built. */
  deployId: string;
  revision: string;
  checkedAt: string;
  deliveries: {
    failed24h: { channel: string; count: number }[];
    overdueQueued: number;
    failedJobs24h: { kind: string; count: number }[];
  } | null;
  platform: { state: string; message: string | null; until: string | null } | null;
  openTickets: number | null;
  /** The latest App Store review academy run (POST /ops/seed-demo, mode review); null = none. */
  reviewSeed: {
    runId: string;
    status: string;
    requestedAt: string;
    finishedAt: string | null;
    currentStep: string | null;
    stepsDone: number;
    stepsTotal: number | null;
    error: string | null;
    steps: { name: string; ok: boolean; detail: string }[];
  } | null;
  /**
   * ACA-721: the SMS Verify code length identity last read (start-up + hourly), what the phone
   * sign-in expects (six) and what the code fields are told; null when identity did not answer.
   */
  smsCode: {
    codeLength: number | null;
    expected: number;
    matches: boolean | null;
    announced: number;
    checkedAt: string | null;
  } | null;
}

/** One platform's app release policy (ACA-505; config owns it). */
export interface OperatorReleaseWire {
  platform: "ios" | "android" | "web";
  /** Below this, a dismissible "update available" notice. */
  minimumVersion: string;
  /** Below this, the app must update before use. */
  forceUpdateBelow: string;
  updateUrl: string | null;
}

/** Where a "Live now" block on Ops → Releases reads from (ACA-2433). */
export type OperatorLiveReleaseSource = "app_store" | "play" | "web" | "eas";

/**
 * One live line (ACA-2433), as the provider says it: the App Store's version on sale or in review,
 * a Play track release, a Worker's active deployment, or an EAS channel's newest update.
 */
export interface OperatorLiveReleaseEntryWire {
  kind: "store_live" | "store_review" | "play_track" | "web_worker" | "eas_channel";
  /** The Play track, the Worker ("console" / "landing") or the EAS channel; null for the App Store. */
  name: string | null;
  /** Marketing version / version name / Worker tag / EAS runtime version. */
  version: string | null;
  /** Build number / version codes / Worker version id / EAS update group (short). */
  build: string | null;
  /** The provider's own state word (WAITING_FOR_REVIEW, completed, deployment, the EAS branch). */
  status: string | null;
  /** Provider free text cut to one line (a release message), or a Play staged-rollout share. */
  detail: string | null;
  platforms: string[];
  /** When it was created or deployed (ISO), when the provider says. */
  at: string | null;
}

/** One source of the "Live now" blocks (ACA-2433); credentials stay on the server. */
export interface OperatorLiveReleaseSourceWire {
  source: OperatorLiveReleaseSource;
  platform: "ios" | "android" | "web" | null;
  /** `not_connected`: its credential isn't set; `unavailable`: the provider didn't answer. */
  state: "ok" | "not_connected" | "unavailable";
  /** The dotted version on sale (iOS, Android production) for "Set minimum to the live version". */
  liveVersion: string | null;
  entries: OperatorLiveReleaseEntryWire[];
  checkedAt: string;
}

/** One operator on the roster with their capabilities (least privilege, ACA-505). */
export interface OperatorRosterEntryWire {
  userId: string;
  name: string;
  capabilities: string[];
  addedAt: string;
  /** The caller's own entry (they cannot take `roster` from themselves). */
  you: boolean;
  /** "Invited, not yet enrolled" until this time; null = established (or the invite lapsed). */
  invitedUntil: string | null;
}

/** One operator-trail line: an operator action (academy or platform-wide) or a roster change. */
export interface OperatorTrailEntryWire {
  id: string;
  source: "action" | "roster";
  action: string;
  tenantId: string | null;
  tenantName: string | null;
  operatorName: string;
  /** The reason / summary; operator free text — never member data. */
  body: string;
  at: string;
  /** ACA-2446: "assistant" = an action confirmed on an Ops assistant card; null otherwise. */
  origin: "assistant" | null;
}

/** Which record a Change history line comes from. */
export type OperatorChangeSource = "flags" | "settings" | "platform" | "trail";

/**
 * One Change history line: a flag override change (config `override_history`), a platform-scope
 * setting change (settings `global_history`), a release-policy or platform-status change (config
 * `platform_change_history`), or an operator-trail line (operator actions and roster changes).
 * Values are JSON text, masked by the owning service where the key is sensitive.
 */
export interface OperatorChangeWire {
  id: string;
  source: OperatorChangeSource;
  /** The trail's action (`plan.changed`, `roster.changed` …); null for the other sources. */
  action: string | null;
  /** The flag / setting key, `release.<platform>`, `platform.status`; null when the line has none. */
  key: string | null;
  /** A flag change's layer (global | tenant | user); null otherwise. */
  layer: string | null;
  tenantId: string | null;
  tenantName: string | null;
  /** The account a user-layer flag change was for (`usr_…`); null otherwise. */
  subjectUserId: string | null;
  actorId: string | null;
  actorName: string;
  before: string | null;
  after: string | null;
  /** The typed reason (or the trail line's text). Operator free text — never member data. */
  reason: string;
  at: string;
}

/** One Encore CronJob (ACA-505 Technical ops): schedule is `every 5m` or a UTC cron expression. */
export interface OperatorCronWire {
  name: string;
  title: string;
  schedule: string;
  service: string;
}

/** A dead-lettered delivery: retries exhausted. No recipient, title or body. */
export interface OperatorDeadLetterWire {
  id: string;
  tenantId: string;
  tenantName: string | null;
  channel: string;
  kind: string;
  category: string;
  attempts: number;
  error: string | null;
  failedAt: string;
}

/** A background job (import, export…) running or finished in the last 24 h. No label. */
export interface OperatorBackgroundJobWire {
  id: string;
  tenantId: string;
  tenantName: string | null;
  kind: string;
  status: string;
  done: number;
  total: number | null;
  step: string | null;
  error: string | null;
  startedAt: string;
  updatedAt: string;
}

/**
 * The answer of an operator's kit put-back retry (ACA-1912 follow-up): how many of the
 * registration's dead-lettered put-backs went back on people's queue (0 when asked again) and how
 * many of its put-backs are queued or retrying now. Ids and counts only.
 */
export interface OperatorKitPutBackRetryWire {
  registrationId: string;
  requeued: number;
  open: number;
}

export interface OperatorJobsWire {
  /** null when notifications could not be read (the crons still show). */
  deadLetters: OperatorDeadLetterWire[] | null;
  jobs: OperatorBackgroundJobWire[] | null;
  crons: OperatorCronWire[];
  /** Roster `support`: may retry a dead letter. */
  canRetry: boolean;
}

/*
 * Platform incidents (R1-108d, ACA-1054; incidents.ts). The literal lists mirror
 * `PLATFORM_INCIDENT_*` in @academorix/api (the contract); incident-rule.ts checks values against
 * those lists at run time.
 */
export type PlatformIncidentSeverityWire = "minor" | "major" | "critical";
export type PlatformIncidentStatusWire = "investigating" | "identified" | "monitoring" | "resolved";
export type PlatformIncidentAreaWire =
  | "api"
  | "console"
  | "mobile"
  | "websites"
  | "payments"
  | "notifications"
  | "video"
  | "ops";

export interface PlatformIncidentWire {
  /** inc_… */
  id: string;
  title: string;
  severity: PlatformIncidentSeverityWire;
  status: PlatformIncidentStatusWire;
  areas: PlatformIncidentAreaWire[];
  declaredByName: string;
  declaredAt: string;
  updatedAt: string;
  resolvedAt: string | null;
  updateCount: number;
}

export interface PlatformIncidentUpdateWire {
  /** evt_… */
  id: string;
  status: PlatformIncidentStatusWire;
  severity: PlatformIncidentSeverityWire;
  body: string;
  postedByName: string;
  postedAt: string;
}

export interface PlatformIncidentDetailWire {
  incident: PlatformIncidentWire;
  /** Oldest first; the first one is the declaration. */
  updates: PlatformIncidentUpdateWire[];
}

/*
 * Ops proposals (R1-32c, ACA-1015; proposals.ts). The literal lists mirror `OPS_PROPOSAL_*` in
 * @academorix/api (the contract) and the catalogue's plan ids and currencies in
 * @academorix/domain; proposal-rule.ts checks values against those lists at run time.
 */
export type OpsProposalStatusWire = "draft" | "sent" | "accepted" | "declined" | "withdrawn";
export type OpsProposalCadenceWire = "period" | "monthly" | "yearly" | "once";
export type OpsProposalPeriodWire = "month" | "year";
export type OpsProposalPlanWire = "starter" | "pro" | "business" | "enterprise";
export type OpsProposalCurrencyWire = "AED" | "SAR" | "USD";

export interface OpsProposalChargeWire {
  key: string;
  cadence: OpsProposalCadenceWire;
  amountMinor: number;
}

export interface OpsProposalAddOnWire {
  id: string;
  units: number;
}

export interface OpsProposalWire {
  /** opr_… */
  id: string;
  /** ten_… */
  tenantId: string;
  academyName: string;
  plan: OpsProposalPlanWire;
  billedPlan: OpsProposalPlanWire;
  period: OpsProposalPeriodWire;
  currency: OpsProposalCurrencyWire;
  athletes: number;
  academies: number;
  branches: number;
  staffLogins: number;
  addOns: OpsProposalAddOnWire[];
  priceBookVersion: string;
  charges: OpsProposalChargeWire[];
  periodMinor: number;
  monthlyMinor: number;
  yearlyMinor: number;
  onceMinor: number;
  perYearMinor: number;
  /** YYYY-MM-DD, the last day the offer stands. */
  validUntil: string;
  note: string | null;
  status: OpsProposalStatusWire;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
  sentAt: string | null;
  closedAt: string | null;
}

export interface OpsProposalEventWire {
  /** evt_… */
  id: string;
  status: OpsProposalStatusWire;
  note: string | null;
  byName: string;
  at: string;
}

export interface OpsProposalDetailWire {
  proposal: OpsProposalWire;
  /** Oldest first; the first one is its writing, as a draft. */
  events: OpsProposalEventWire[];
}

/**
 * One support session in the Ops sessions list (ACA-2638, board OpsSupport). Names as the grants
 * list shows them; never a record the operator opened (only the count of requests served).
 */
export interface OperatorSessionWire {
  id: string;
  grantId: string;
  scope: "account" | "academy";
  tenantId: string | null;
  tenantName: string | null;
  operatorName: string;
  /** The caller's own session (they may continue or end it). */
  mine: boolean;
  /** The member the operator works as. */
  memberName: string;
  /** The operator's reason (sessions started from Ops); null for console entries. */
  reason: string | null;
  startedFrom: "console" | "ops";
  /** The grant includes medical and safeguarding pages (Special Allowance). */
  special: boolean;
  startedAt: string;
  /** When it ends (active) or was due to end. */
  expiresAt: string;
  endedAt: string | null;
  state: "active" | "ended" | "expired";
  /** Requests served in the session. */
  pages: number;
}

/** The Ops sessions list: the last `days` days, newest first. */
export interface OperatorSessionsWire {
  sessions: OperatorSessionWire[];
  days: number;
  /** `support.opsSessions` is on here and the caller holds `support`: Start a session and Export. */
  canStart: boolean;
}

/** One page opened in a session; medical and safeguarding routes show their service only. */
export interface OperatorSessionPageWire {
  at: string;
  method: string;
  route: string;
  service: string;
  outcome: string | null;
  redacted: boolean;
}

/** "What the academy sees": the session and the pages opened in it (newest first). */
export interface OperatorSessionDetailWire {
  session: OperatorSessionWire;
  pages: OperatorSessionPageWire[];
}

/** A session started from Ops. No token: the console continues it (`resume`). */
export interface StartedSessionWire {
  sessionId: string;
  grantId: string;
  tenantId: string | null;
  memberName: string;
  expiresAt: string;
}

/** The support session log as CSV (recorded in the operator trail with its count). */
export interface SessionLogExportWire {
  csv: string;
  count: number;
  fileName: string;
}
