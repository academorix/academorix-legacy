/**
 * The website asks and the platform pieces behind the Website editor (sites revamp, 15 Nov 2026):
 *
 *   - "Ask more staff" (board CoachConsent): the editor asks staff who haven't answered whether
 *     they may be shown; the staff member answers in the app (My profile, Website profile).
 *   - "Ask a guardian" (board QuotePermission): the editor asks a guardian whether their words
 *     may be quoted; the guardian answers in the app, chooses how to be named, and can take a yes
 *     back (Settings, Your words on the website).
 *   - The add-ons an academy has ("Own domain add-on: active since 2 Nov 2026", EditorDomain).
 *   - An organisation hub on its own domain (SiteOrgHub "An own domain works here too").
 *
 * Served by `marketing` (`/marketing/site/v2/…`, `/marketing/me/…`) and `tenancy`
 * (`/tenancy/add-ons`, `/organizations/:id/website-hub/domains`). Tenant and scope always come
 * from the session; a member only ever reaches their own answers. Every write carries an
 * idempotency key.
 */
import type {
  Iso,
  SiteLocale,
  StaffDeclarationConfirmed,
  StaffDeclarationStatus,
} from "@academorix/domain";

import type { Idempotent } from "../core/idempotency";
import type { CustomDomainView } from "../platform/academy-admin";

type SiteTextView = Partial<Record<SiteLocale, string>>;

// ───────────────────────────── staff ─────────────────────────────

/** When a staff member (`stf_…`) was last asked ("Asked, waiting" on the Coaches chips). */
export interface SiteCoachAskView {
  ref: string;
  askedAt: Iso;
}

/** A staff member's own Website profile (the app's My profile, Website profile). */
export interface WebsiteProfileView {
  ref: string;
  firstName: string;
  surname: string;
  /** The role title on their staff record ("Head football coach"). */
  title: string;
  /** Their own answer: true shown, false said no, null never answered. */
  shows: boolean | null;
  since: Iso | null;
  askedAt: Iso | null;
  showSurname: boolean;
  /** At most 160 characters, their own words. */
  bio: string;
  hasOfficialPhoto: boolean;
  /** The website's address families see; null when the academy has none. */
  host: string | null;
}

export interface WebsiteProfileInput {
  shows: boolean;
  showSurname?: boolean;
  bio?: string;
}

// ───────────────────────────── guardians ─────────────────────────────

export type QuoteAskStatus = "asked" | "yes" | "no" | "withdrawn";
export type QuoteNameAs = "full" | "short" | "role";

export interface QuoteAskEventView {
  event: "asked" | "yes" | "no" | "withdrawn";
  at: Iso;
  nameAs?: QuoteNameAs;
}

/** The permission record a yes gives a quote: the editor copies it onto the quote. */
export interface QuotePermissionView {
  recordedBy: string;
  recordedAt: Iso;
}

/** The editor's view of an ask (never the guardian's name unless they chose to be named). */
export interface SiteQuoteAskView {
  id: string;
  quote: string;
  source: string | null;
  status: QuoteAskStatus;
  askedAt: Iso;
  answeredAt: Iso | null;
  withdrawnAt: Iso | null;
  /** How the guardian chose to be named, per language; null until a yes. */
  attribution: SiteTextView | null;
  permission: QuotePermissionView | null;
}

/** The guardian's own view of an ask. */
export interface MyQuoteAskView {
  id: string;
  quote: string;
  source: string | null;
  status: QuoteAskStatus;
  nameAs: QuoteNameAs | null;
  /** What the three naming choices are built from (the app words them per language). */
  names: { firstName: string; surname: string; team: string | null };
  askedAt: Iso;
  answeredAt: Iso | null;
  withdrawnAt: Iso | null;
  /** The first yes, while it stands. */
  since: Iso | null;
  history: readonly QuoteAskEventView[];
  host: string | null;
}

export interface AskSiteQuoteInput {
  /** The guardian (`usr_…`), a guardian of this academy. */
  guardianId: string;
  /** Their own words, at most 400 characters; never a child's name. */
  quote: string;
  /** Where the words came from ("From your feedback after the autumn term"), ≤ 120. */
  source?: string;
  /** One of their children (`ath_…`): names the team in the role-only attribution. */
  athleteId?: string;
}

// ───────────────────────────── add-ons and hub domains ─────────────────────────────

export interface AcademyAddOnView {
  /** The catalogue id (`own_domain`, `branded_app`, …). */
  id: string;
  active: boolean;
  /** Start of the running stretch; null when not running. */
  since: Iso | null;
  source: "purchase" | "operator" | "contract" | "trial" | null;
}

export interface HubDomainListView {
  domains: readonly CustomDomainView[];
  siteTarget: string;
  certificatesConfigured: boolean;
  canManage: boolean;
  addOn: { active: boolean; since: Iso | null };
}

export interface WebsiteAsksApi {
  // Ask more staff (editor)
  askSiteCoaches(
    input: Idempotent & { refs?: readonly string[] },
  ): Promise<{ asked: number; waiting: number }>;
  siteCoachAsks(): Promise<{ asks: readonly SiteCoachAskView[] }>;
  /**
   * The person in charge confirms that only adult staff (18+) appear on the public page. Who and
   * when are recorded by the server (audit event); the client sends nothing but the key.
   */
  confirmStaffDeclaration(input: Idempotent): Promise<StaffDeclarationConfirmed>;
  /** Whether the academy confirmed, when, and by whom (the name now; null once erased). */
  staffDeclarationStatus(): Promise<StaffDeclarationStatus>;

  // the staff member's own Website profile (app)
  myWebsiteProfile(): Promise<WebsiteProfileView>;
  saveMyWebsiteProfile(input: Idempotent & WebsiteProfileInput): Promise<WebsiteProfileView>;

  // Ask a guardian (editor)
  siteQuoteAsks(): Promise<{ asks: readonly SiteQuoteAskView[] }>;
  askSiteQuote(input: Idempotent & AskSiteQuoteInput): Promise<SiteQuoteAskView>;

  // the guardian's own answers (app)
  myQuoteAsks(): Promise<{ asks: readonly MyQuoteAskView[] }>;
  myQuoteAsk(id: string): Promise<MyQuoteAskView>;
  answerQuoteAsk(
    input: Idempotent & { id: string; answer: "yes" | "no"; nameAs?: QuoteNameAs },
  ): Promise<MyQuoteAskView>;
  withdrawQuoteAsk(input: Idempotent & { id: string }): Promise<MyQuoteAskView>;

  // the add-ons the academy has (EditorDomain "active since")
  academyAddOns(): Promise<{ addOns: readonly AcademyAddOnView[] }>;

  // an organisation hub on its own domain
  orgHubDomains(organizationId: string): Promise<HubDomainListView>;
  addOrgHubDomain(
    input: Idempotent & {
      organizationId: string;
      hostname: string;
      /** Make it the main address (default: yes). */
      main?: boolean;
    },
  ): Promise<CustomDomainView>;
  /** Make a hub domain the main address (the free address forwards to it once live), or not. */
  setOrgHubDomainMain(
    input: Idempotent & { organizationId: string; domainId: string; main: boolean },
  ): Promise<CustomDomainView>;
  /** "Send these steps by email" for a hub domain. */
  emailOrgHubDomainSteps(
    input: Idempotent & { organizationId: string; domainId: string; to?: string },
  ): Promise<{ sentTo: string }>;
  verifyOrgHubDomain(
    input: Idempotent & { organizationId: string; domainId: string },
  ): Promise<CustomDomainView>;
  removeOrgHubDomain(
    input: Idempotent & { organizationId: string; domainId: string },
  ): Promise<{ removed: boolean }>;
}
