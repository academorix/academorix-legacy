import type { DataRegionId } from "@academorix/domain";
import type { DemoApprovalsState } from "./approvals";
import type { PasskeyAssertion, PasskeyAttestation, SessionAuth } from "./auth";
import type {
  AdminArea,
  AdminLevel,
  Idempotent,
  IsoDateTime,
  LngLat,
  LocalizedText,
  Office,
  PersonPicture,
  SportKey,
} from "./common";

/*
 * SESSION domain. The authority, the official, their reach and what they may do come from the
 * session and nowhere else: no request of this contract carries an authority id, a role, or an
 * area as an identity. A record outside the official's reach answers `not_found` (no existence
 * leak), as AGENTS.md rule 10 says for tenants.
 *
 * Oversight runs for any jurisdiction. Nothing here names a country, a kind of area, a national
 * identity scheme, a currency or an emergency number: each authority brings them in its
 * `JurisdictionProfile`, and screens read wording and structure from it (the academy product's
 * sport-agnostic rule, applied to places and law).
 */

export type OfficialRole =
  | "chairman"
  | "head_of_licensing"
  | "inspector"
  | "safeguarding_lead"
  | "analyst"
  | "technical_director"
  | "call_centre"
  | "auditor";

/**
 * Which word the authority's law uses for each idea. The words themselves (with their forms, in
 * every language) are in the catalogue under `oversight.term.<term>.<choice>.*`; a screen reads
 * them through the terms hook and never writes one of these words itself.
 */
export interface JurisdictionTerms {
  licence: "licence" | "registration" | "accreditation";
  inspection: "inspection" | "audit" | "visit";
  case: "case" | "enforcement";
  warning: "warning" | "formal_notice";
  /** The band words: "Meets standards / Improving / Below standard" or the compliance set. */
  bands: "standards" | "compliance";
}

/** An authority's own word for a term, when none of the presets is it. It wins over the preset. */
export interface TermOverride {
  one: LocalizedText;
  many: LocalizedText;
}

export interface SignInMethod {
  /** The provider's key in the authority's configuration. */
  key: string;
  kind: "national_id" | "saml" | "oidc" | "passkey";
  /** The provider's own name, as the authority wants it on the button. */
  label: LocalizedText;
}

export interface JurisdictionProfile {
  /** ISO 3166-1 alpha-2. */
  country: string;
  /** The levels of the jurisdiction's geography, widest first. */
  levels: readonly AdminLevel[];
  /** Every area of the jurisdiction (public facts). Reach decides which ones carry figures. */
  areas: readonly AdminArea[];
  /** The authority's organisation: its word for a unit, and the units with the areas they cover. */
  organisation: {
    unitLabel: LocalizedText;
    unitLabelPlural: LocalizedText;
    offices: readonly Office[];
  };
  terms: JurisdictionTerms;
  termOverrides?: Partial<Record<keyof JurisdictionTerms, TermOverride>>;
  /** A count of children under this is never shown. Never below the product's own floor of 6. */
  minCount: number;
  /** A rate about children is shown only on a base of at least this. */
  rateBase: number;
  emergencyNumbers: readonly { number: string; label: LocalizedText }[];
  signInMethods: readonly SignInMethod[];
  /** Language tags the authority works in, the first being its default. */
  languages: readonly string[];
  /** `gregory` always; a second calendar (for example `islamic-umalqura`) where the authority uses one. */
  calendars: readonly string[];
  /** IANA time zone of the authority's clock. */
  timeZone: string;
  /** ISO 4217 code for fine references. */
  fineCurrency: string;
  /**
   * Days an academy has to appeal a step of a case, counted from the day the step is issued. Read
   * wherever a deadline to appeal is worked out or printed; never a literal in a screen or a
   * message. A fine reference and a warning are contested within `fine` and `warning`, a measure
   * within `measure`.
   */
  appealWindowDays: { warning: number; fine: number; measure: number };
  /** Days the appeal committee has to decide, counted from the day the appeal is filed. */
  appealDecisionDays: number;
  /** The authority's own limits on what a case can impose (its standards pack, in numbers). */
  enforcement: {
    /** The longest a measure may run, in months, by kind. */
    measureMaxMonths: { pause: number; suspension: number; ban: number };
    /** The schedule of the government fines system, `null` when the authority publishes none. */
    fineSchedule: {
      minMinor: number;
      maxMinor: number;
      /** What a repeat of the same breach within `repeatWithinMonths` costs, as a multiple. */
      repeatMultiplier: number;
      repeatWithinMonths: number;
      capMinor: number;
    } | null;
  };
  /**
   * Where the authority's data is kept: a region of the platform's registry (ADR 0046,
   * `DATA_REGION_REGISTRY` in `@academorix/domain`: `uae`, `ksa`, `bhr`), never free text. The
   * label is the registry's own name, in the languages the registry carries. An authority and
   * every academy that reports to it live in one region (spec rule 8).
   */
  dataRegion: { key: DataRegionId; label: LocalizedText };
  map: { centre: LngLat; zoom: number };
  sports: readonly SportKey[] | "all";
  ages: { from: number; to: number };
  /**
   * The Assistant. On only when the authority has agreed in writing to where AI may process its
   * figures; `processedIn` says where, in the authority's own words.
   */
  assistant: { enabled: boolean; processedIn: LocalizedText };
}

/** The authority's own look (white label). Values only; the app turns them into tokens. */
export interface AuthorityBrand {
  /** The brand colour as `#rrggbb`. The theming package derives every token from it. */
  colour: string;
  /** Initials for the authority's tile: the mark wherever no crest is, or its brand is not published. */
  markInitials: string;
  /**
   * The authority's crest as public paths, one for light pages and one for dark. Absent while the
   * authority has none; the initials then stand in. It shows only once the brand is published.
   * An invented sample mark, never a real body's seal.
   */
  crest?: { light: string; dark: string };
  /**
   * Whether the authority has published its brand. Until it has, officials, academies and the
   * public see the Academorix look: the colour and the heading face here are a draft and are
   * not applied anywhere.
   */
  published: boolean;
  /** The heading typeface, from the allowed list (each has a Latin and an Arabic face). */
  headingFont: "academorix-display" | "geist" | "barlow";
}

export interface Authority {
  id: string;
  shortName: string;
  name: LocalizedText;
  brand: AuthorityBrand;
  hosts: { officials: string; register: string; portal: string };
}

/** What the signed-in official may see: all of the jurisdiction, or chosen areas or sports. */
export interface Reach {
  /** True when the official sees the whole jurisdiction. */
  all: boolean;
  /** Offices the official works for (each brings its areas). Empty when `all`. */
  officeIds: readonly string[];
  /** Areas granted directly, at any level (an area includes everything under it). */
  areaIds: readonly string[];
  sports: readonly SportKey[] | "all";
}

/**
 * An authority member's reach as the sign-in session carries it (the authority principal of
 * `AuthData`, the invitation and the group mapping): `allReach`, or offices, or areas, each with
 * everything under it, and optionally only some sports (`null`: every sport). Never an id of the
 * authority and never a request's: it is what `resolveReach` (`@academorix/oversight-api/privacy`) takes,
 * through `reachGrantOf`.
 */
export interface AuthorityReach {
  allReach: boolean;
  officeIds: readonly string[];
  areaIds: readonly string[];
  sports: readonly SportKey[] | null;
}

export type OversightSection =
  | "wall"
  | "overview"
  /** The authority above its offices (NATIONAL): for an official whose reach is everything. */
  | "national"
  | "academies"
  | "map"
  | "alerts"
  | "standards"
  | "evidence"
  | "inspections"
  | "cases"
  | "requests"
  /**
   * The approvals engine's inbox (`contracts/approvals.ts`): for an official who asks for a governed
   * action, decides a step of its chain or reads every approval. The server grants it; a screen never
   * works it out from a role.
   */
  | "approvals"
  | "safeguarding"
  | "participation"
  | "reports"
  | "assistant"
  | "settings"
  /** The call centre's caller lookup and complaint log (CALLS domain). */
  | "calls"
  /** The internal auditor's workspace (AUDIT domain). */
  | "audit";

/** The server's answers. A screen hides what is false and never works one out from the role. */
export interface Capabilities {
  /** Sections of the rail this official may open. */
  sections: readonly OversightSection[];
  viewSafeguardingByAcademy: boolean;
  planInspections: boolean;
  /** Carry out a visit: start it, answer its checklist, record findings and close it. */
  conductInspections: boolean;
  /** Accept an academy's reply to a finding, ask again or reopen it. */
  reviewCorrectiveActions: boolean;
  /** Choose the places the authority wants new licences in (coverage analysis). */
  planLicences: boolean;
  issueCaseSteps: boolean;
  /** Second approval of fines and measures (four eyes). */
  approveMeasures: boolean;
  requestRecords: boolean;
  approveRequests: boolean;
  exportReports: boolean;
  /** False when the authority has not agreed in writing to AI processing. */
  useAssistant: boolean;
  manageAlerts: boolean;
  /** Read who signs in, the roles and the approval chains (ACCESS domain). */
  viewAccess: boolean;
  /** Invite officials, remind them and send a removal for approval. */
  manageAccess: boolean;
  /**
   * An administrator of the authority's sign-in and members: changes a member's role, reach and
   * administration, suspends and lifts a suspension and makes another administrator. The identity
   * service's own answer for the caller (`getAuthorityPrincipal().authority.admin`), carried here so a
   * screen reads it from the session. Single sign-on, SCIM and a sync never give it.
   */
  administrator: boolean;
  /** Hand some of one's own approvals to another approver for a time. */
  delegateApprovals: boolean;
  /** Read the authority's audit log (AUDIT domain). */
  viewAudit: boolean;
  /** Change sign-in, the brand, connections and the map's boundaries (SETTINGS domain). */
  manageSettings: boolean;
  /** Draft a change to the standards pack or to a rule of the rulebook. */
  draftStandards: boolean;
  /** Give the second approval that publishes a pack version (never to one's own request). */
  approveStandards: boolean;
  /** Decide on the evidence academies sent (the reviewer role). */
  reviewEvidence: boolean;
  /** Decide on evidence a reviewer escalated. */
  resolveEscalatedEvidence: boolean;
  /** Open the pilot set-up: its six steps, the hosting choice, the pack and the invitations. */
  setUpOversight: boolean;
  /** Read the plan and the quote, choose hosting and accept the quote (ONBOARDING domain). */
  managePlan: boolean;
  /** Sit on an appeal committee, when the case allows it (nobody who acted in the case). */
  sitOnAppeals: boolean;
  /** Log a call: a complaint, an unlicensed operator or a safety concern (CALLS domain). */
  logCalls: boolean;
  /**
   * The office's side of visits: the review queue, a visit's timeline, the exceptions inbox (place
   * decisions, start approvals, help requests, an immediate measure's second person), bound devices
   * and rebinds. The supervisor right; `planInspections` does not imply it.
   */
  reviewVisits: boolean;
  /** Plan, extend and reveal mystery visits. Restricted: not implied by `planInspections`. */
  planMysteryVisits: boolean;
  /** Decide that a place that appears permanently closed is closed (a licensing officer; never automatic). */
  decideClosures: boolean;
}

export interface SessionOfficial {
  id: string;
  name: LocalizedText;
  initials: string;
  picture?: PersonPicture;
  role: OfficialRole;
}

export interface OversightSession {
  authority: Authority;
  profile: JurisdictionProfile;
  official: SessionOfficial;
  reach: Reach;
  can: Capabilities;
  /** `beta` shows the permanent "Beta preview · sample data" strip. */
  environment: "beta" | "staging" | "production";
  /**
   * The authority's set-up, while it is not finished (its first days): how many of the guide's
   * steps are done and when the first figures are worked out. `null` once set-up is over. While
   * it is set, the overview and the queues show their first-day state (SETUP domain) and no
   * figure about children exists yet.
   */
  setup: { done: number; of: number; firstFiguresAt: IsoDateTime } | null;
  /** The server's clock, so "updated 2 min ago" never depends on the device. */
  now: IsoDateTime;
  /** How this session was made and when it ends (`./auth.ts`). */
  auth: SessionAuth;
  /** Open counts for the rail's badges. `null` where the official may not see the queue. */
  counts: {
    alerts: { open: number; serious: number } | null;
    evidence: number | null;
    cases: number | null;
    requests: number | null;
    /** Approvals waiting for this official's decision now (`listApprovals` scope `mine`). */
    approvals: number | null;
  };
}

export interface SessionApi {
  /**
   * The signed-in official, with their authority, its full jurisdiction profile, reach and
   * capabilities. The profile is behind the session (the public sign-in context carries none of
   * it). `unauthenticated` when nobody is signed in.
   */
  getSession(): Promise<OversightSession>;
  /**
   * The demo's stand-in for starting a sign-in with one of the profile's methods (provider-side:
   * the real conversation is the identity provider's, and the page redirects with
   * `buildSignInRedirect`). The demo adapter signs the sample official in and answers with none.
   */
  startSignIn(input: { method: string } & Idempotent): Promise<{ redirectUrl: string | null }>;
  signOut(input: Idempotent): Promise<void>;
}

/*
 * Demo extension. Present only on the fixture adapter (`api.demo`); the HTTP adapter has none, so
 * production carries no way to pick an official or an authority from the client.
 */

export interface DemoOfficial extends SessionOfficial {
  /** Reach in words for the picker. */
  reachLabel: LocalizedText;
}

export interface DemoAuthority {
  id: string;
  shortName: string;
  name: LocalizedText;
  brand: AuthorityBrand;
  /** True for the authority the demo is showing now. */
  current: boolean;
}

/**
 * States of the product the demo can show on the sample world (design canvas, version 11). Each
 * is off until the demo menu switches it on; "Reset demo data" switches all of them off.
 */
export type DemoShow =
  /** The authority's first day: set-up not finished, no figures yet. */
  | "firstRun"
  /** Safeguarding where triage times are not part of the authority's links. */
  | "safeguardingWithoutTriage"
  /** The public register before the first full cycle of reviews and appeals. */
  | "registerBeforeFirstCycle"
  /** The authority has not published its brand yet: the Academorix look everywhere. */
  | "brandNotPublished"
  /** The demo asks for the invitation code before it opens (board CcBetaAccess). */
  | "betaGate"
  /** The wall's live counters could not be refreshed: the figures say from when (CcStates). */
  | "connectionLost";

export type DemoShows = Record<DemoShow, boolean>;

/** A person the academy's side can be signed in as (the demo's: a real server has a real sign-in). */
export interface DemoAcademyViewer {
  academyId: string;
  academyName: LocalizedText;
  role: "owner" | "admin";
  name: LocalizedText;
  initials: string;
  picture?: PersonPicture;
  current: boolean;
}

export interface OversightDemoApi {
  listDemoAuthorities(): Promise<readonly DemoAuthority[]>;
  listDemoOfficials(): Promise<readonly DemoOfficial[]>;
  /** Signs in as another sample official (the role switcher). */
  signInAs(input: { officialId: string } & Idempotent): Promise<void>;
  /** Shows the sample world as another invented authority: its brand, wording, areas and rules. */
  switchAuthority(input: { authorityId: string } & Idempotent): Promise<void>;
  /** Which states the demo is showing now. */
  getDemoShows(): Promise<DemoShows>;
  /** Switches one state of the demo on or off. It is kept until the demo is reset. */
  setDemoShow(input: { show: DemoShow; on: boolean } & Idempotent): Promise<void>;
  /** The sample owners (and one admin) the academy's side can be signed in as. */
  listAcademyViewers(): Promise<readonly DemoAcademyViewer[]>;
  /** Signs in the academy's side as one of them. */
  signInAsAcademy(
    input: { academyId: string; role: "owner" | "admin" } & Idempotent,
  ): Promise<void>;
  /**
   * Moves the signed-in session through its lifetimes, for the states a test or a demo wants to
   * see: how long it has left (`idleSecondsLeft`, `absoluteSecondsLeft`), whether the last
   * step-up still counts (`stale` ages it so a write that needs one answers `reauth_required`;
   * `fresh` goes back to the demo's default, where every sign-in counts as just verified), and
   * `revokeCurrentSession` (as if ended from another device: the next call answers
   * `session_revoked`).
   */
  setDemoAuth(
    input: {
      stepUp?: "fresh" | "stale";
      /**
       * `missing`: the authority requires a second factor and this session has none yet, so every
       * call but the personal ones answers `failed_precondition` reason `second_factor_required`
       * until a step-up (`completeStepUp`); `present` goes back.
       */
      secondFactor?: "missing" | "present";
      idleSecondsLeft?: number;
      absoluteSecondsLeft?: number;
      revokeCurrentSession?: boolean;
    } & Idempotent,
  ): Promise<void>;
  /**
   * The demo's identity provider (and the academy's own sign-in for the portal's hand-off): what
   * a real one answers in the browser's redirect. Takes the `state` a `redirect` or `handoff` step
   * gave and answers the pair `completeSignIn` takes: `ok` signs the sample official in (the
   * default one, or `officialId`; for the portal the sample academy owner, or `academyId` and
   * `role`), `second_factor` signs in but asks for the second factor, `no_role` is an account
   * no official or academy owner has, `failed` comes back with an error.
   */
  answerAsIdentityProvider(
    input: {
      state: string;
      outcome?: "ok" | "second_factor" | "no_role" | "failed";
      officialId?: string;
      academyId?: string;
      role?: "owner" | "admin";
    } & Idempotent,
  ): Promise<{ state: string; code?: string; error?: string }>;
  /**
   * The demo's authenticator: the assertion a browser would make for a `passkey` step (the sample
   * official's own passkey, or one named by `credentialId`: an unknown id is refused by the sign-in).
   */
  simulateAuthenticator(
    input: { state: string; officialId?: string; credentialId?: string } & Idempotent,
  ): Promise<PasskeyAssertion>;
  /** The demo's authenticator making a new passkey for a registration `state`. */
  simulateNewPasskey(input: { state: string } & Idempotent): Promise<PasskeyAttestation>;
  /**
   * The sample codes and tokens the demo's identity provider, mailbox and invitations use: no
   * secret, shown so a person trying the demo can type them. A real server has none of this.
   */
  getDemoAuthSamples(): Promise<{
    secondFactorCode: string;
    emailedCode: string;
    invitations: { open: string; outside: string; expired: string; used: string };
  }>;
  /**
   * Whether the approvals engine is holding governed actions (`contracts/approvals.ts`). Off in
   * the demo's default, so every existing flow applies at once; on, a governed write answers
   * `pending_approval`. A production authority has it on and no such call.
   */
  getDemoApprovals(): Promise<DemoApprovalsState>;
  setDemoApprovals(input: DemoApprovalsState & Idempotent): Promise<void>;
  /**
   * The telephony provider's health on the call desk (`up`, `degraded`, `down`). A provider that is
   * down delivers no new calls and refuses `answerCall` (`provider_down`). A production authority has
   * no such call: the server sees the provider.
   */
  setCallProvider(input: { status: "up" | "degraded" | "down" } & Idempotent): Promise<void>;
  /**
   * What a vendor's request with an API key meets: the import API's own answer (`accepted` marks the
   * key used; `key_revoked`, `key_expired`, `unknown_key`, `wrong_scope`). The secret is the one
   * `createApiKey` answered. Demo only: the real import API is a separate door.
   */
  simulateApiKeyRequest(
    input: { secret: string; scope: "import_reports" | "map_exchange" } & Idempotent,
  ): Promise<{
    outcome: "accepted" | "key_revoked" | "key_expired" | "unknown_key" | "wrong_scope";
  }>;
  /** Forgets every demo write (approvals, plans, steps) and signs out. */
  resetDemoData(input: Idempotent): Promise<void>;
}
