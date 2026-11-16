import type {
  AcademyRef,
  Count,
  Idempotent,
  IsoDate,
  IsoDateTime,
  LocalizedText,
  OfficialRef,
  PersonPicture,
  ReportsThrough,
} from "./common";
import type { OfficialRole } from "./session";

/*
 * ONBOARDING domain: how an authority comes in (design canvas, boards CcSignIn, CcBetaAccess,
 * CcBetaRequest, CcPilotSetup, CcPilotInvite and CcPricing).
 *
 * - The beta gate: a demo flag that asks for an invitation code before the demo opens, the
 *   request form that ends in a reference (nothing is sent), and accepting an invitation.
 * - Signing in with an e-mail address: which way an address goes, and the states of the page.
 * - The pilot set-up: six steps, saved as you go.
 * - The plan and quote: priced by the number of academies overseen, in integer minor units.
 *
 * Nothing here is about a child. Academies are named (level A and B) and their athletes are a
 * `Count`, decided by the server. Money is integer minor units in the profile's currency. A
 * sentence a jurisdiction words itself (the national identity scheme, the hosting cell) is a
 * `LocalizedText` the authority brings; the app holds every other word.
 */

/* ------------------------------------------------------------------------------ beta gate */

/** `off`: the demo opens as it always did. `locked`: a code is needed. `open`: it was given. */
export type BetaGate = "off" | "locked" | "open";

export interface BetaSeeAs {
  id: string;
  name: LocalizedText;
  initials: string;
  picture?: PersonPicture;
  role: OfficialRole;
}

export interface BetaAccess {
  gate: BetaGate;
  authority: { shortName: string; name: LocalizedText };
  /** The two addresses the board names: the beta host and the demo host. */
  hosts: { beta: string; demo: string };
  demo: {
    /** The code of the invitation, with its middle hidden (`NYSA-DEMO-•••• 41K`). */
    codeMask: string;
    validTo: IsoDate;
    /** The sample academies the demo holds. */
    academies: number;
    /** Local time the demo resets every night. */
    resetsAt: string;
  };
  /** The officials the demo can be opened as, in the order the board lists them. */
  officials: readonly BetaSeeAs[];
  /** Where the beta's data is held, and what owners and officials sign in with. */
  dataRegion: LocalizedText;
  idScheme: LocalizedText;
}

export interface RedeemBetaCodeInput extends Idempotent {
  code: string;
  /** The official to open the demo as. `invalid_argument` for one that is not listed. */
  officialId: string;
}

export type BetaAuthorityBand = "250" | "1000" | "5000" | "20000";
export const BETA_INTERESTS = [
  "licences",
  "inspections",
  "safeguarding",
  "register",
  "participation",
] as const;
export type BetaInterest = (typeof BETA_INTERESTS)[number];

export interface RequestBetaAccessInput extends Idempotent {
  name: string;
  role: string;
  email: string;
  authority: string;
  academies: BetaAuthorityBand;
  interests: readonly BetaInterest[];
}

export interface BetaRequestReceipt {
  reference: string;
  firstName: string;
  email: string;
  /** The day by which Academorix replies (2 working days). */
  replyBy: IsoDate;
  /** Nothing was sent anywhere: the demo keeps it on the device and says so. */
  sent: false;
}

export interface BetaInvitation {
  status: "pending" | "accepted" | "declined" | "ended";
  authority: { shortName: string; name: LocalizedText };
  invitedBy: OfficialRef & { role: OfficialRole };
  /** The invited address, the role and the reach (all of the authority). */
  to: { email: string; role: OfficialRole; allOfAuthority: boolean };
  sentAt: IsoDateTime;
  endsOn: IsoDate;
  idScheme: LocalizedText;
}

export interface AnswerBetaInvitationInput extends Idempotent {
  accept: boolean;
}

/* ------------------------------------------------------------------------ signing in by e-mail */

export interface SignInHelp {
  authority: { shortName: string };
  /** The addresses of the authority's own directory (sign in with the authority's account). */
  domains: readonly string[];
  /** The scheme academy owners sign in with on the portal. */
  ownerIdScheme: LocalizedText;
  /** Whether the authority lets invited reviewers sign in with a passkey. */
  passkeys: boolean;
}

export type EmailSignInMethod = "directory" | "passkey";

export interface EmailSignInInput extends Idempotent {
  email: string;
  method: EmailSignInMethod;
}

export type EmailSignInResult =
  /** Signed in: the session exists now. */
  | { outcome: "signed_in" }
  /** The directory knows the account but no Oversight group holds it: nothing can open. */
  | {
      outcome: "no_role";
      account: string;
      /** Who can add the account to a group. */
      administrators: readonly (OfficialRef & { role: OfficialRole })[];
    }
  /** The directory's answer arrived too late. `reference` is the code to give the help desk. */
  | { outcome: "expired"; reference: string };

export interface AskForAccessInput extends Idempotent {
  email: string;
}

/* ------------------------------------------------------------------------------ pilot set-up */

export const PILOT_STEPS = [
  "authority",
  "hosting",
  "officials",
  "pack",
  "academies",
  "report",
] as const;
export type PilotStepKey = (typeof PILOT_STEPS)[number];
/** The four states of a step: done, the one open, passed but not finished, not reached. */
export type PilotStepState = "done" | "current" | "to_finish" | "upcoming";

export type HostingChoice = "shared" | "dedicated";

export interface HostingOption {
  id: HostingChoice | "own";
  /** `own` is never offered: Oversight runs only in Academorix's cells. */
  offered: boolean;
  /** A yearly fee in minor units for a dedicated cell; `null` when it is included or not offered. */
  feeMinor: number | null;
}

export interface HostingView {
  choice: HostingChoice;
  options: readonly HostingOption[];
  /** The cell and the region, in the authority's own words (the cell's name, the region's name). */
  cell: LocalizedText;
  region: LocalizedText;
  /** The cloud provider's region key. */
  providerRegion: string;
  currency: string;
}

export type PackStart = "establishment" | "specialist" | "empty";

export interface PackStartOption {
  id: PackStart;
  /** `null` for an empty pack. */
  standards: number | null;
  pillars: number | null;
  gates: number | null;
  /** The sport the pack is for, or `null` for every sport. */
  sport: "swimming" | null;
  /** Standards academies already answer from their records (the establishment pack). */
  fromRecords: number | null;
}

export interface PilotPillar {
  key: string;
  weight: number;
}

export interface PilotPack {
  version: string;
  start: PackStart;
  options: readonly PackStartOption[];
  /** What the establishment pack is modelled on, in the authority's words. */
  modelledOn: LocalizedText;
  pillars: readonly PilotPillar[];
  checks: {
    legalReference: "done" | "to_check";
    secondApprover: { official: OfficialRef; set: boolean };
    appliesFrom: IsoDate;
    appliesFromState: "done" | "to_check";
    noticeDays: number;
  };
}

export type PilotLink = "waiting" | "accepted" | "portal_invited" | "portal_set_up" | "api_key";

export interface PilotAcademyRow {
  academy: AcademyRef;
  places: readonly LocalizedText[];
  /** A count of children: suppressed under the floor. */
  athletes: Count | null;
  reportsThrough: ReportsThrough;
  link: PilotLink;
  /** The owner who accepted, when the link is accepted. */
  owner: { name: LocalizedText; initials: string; picture?: PersonPicture } | null;
  /** The day the link was accepted, invited, opened or the key was accepted. */
  on: IsoDate | null;
  /** The next reminder or first report day, when there is one. */
  next: IsoDate | null;
}

export interface PilotAcademies {
  /** Accepted first, then waiting, portal set up, portal invited and import: the server orders them. */
  rows: readonly PilotAcademyRow[];
  counts: {
    accepted: number;
    waiting: number;
    portal: number;
    portalSetUp: number;
    portalInvited: number;
    importApi: number;
  };
  /** Academies invited so far, and in the pilot as a whole. */
  invited: number;
  inPilot: number;
  /** The academies of the pilot that are not invited yet. */
  notInvited: number;
  /** The academies that could still be invited. */
  invitable: readonly AcademyRef[];
}

export interface PilotMeasure {
  key:
    | "linked"
    | "evidence_reviewed"
    | "inspections_on_tablet"
    | "officials_signed_in"
    | "questions_answered";
  value: number;
  of: number | null;
  target: number;
  /** A percentage when the measure is a share. */
  pct: number | null;
  met: boolean;
}

export interface PilotReport {
  weeks: number;
  period: { from: IsoDate; to: IsoDate };
  nextOn: IsoDate;
  measures: readonly PilotMeasure[];
  recipients: readonly (OfficialRef & { role: OfficialRole })[];
  floor: number;
}

export interface PilotSetup {
  authority: { shortName: string; name: LocalizedText };
  pilotOffice: { id: string; name: LocalizedText };
  offices: number;
  academiesInPilot: number;
  steps: readonly {
    step: PilotStepKey;
    state: PilotStepState;
    /** `true` once the person has finished it. */
    done: boolean;
  }[];
  current: PilotStepKey;
  savedAt: IsoDateTime | null;
  /** `true` once "Finish set-up" was pressed. */
  finished: boolean;
  hosting: HostingView;
  officials: { total: number; approved: number; idScheme: LocalizedText };
  pack: PilotPack;
  academies: PilotAcademies;
  report: PilotReport;
  can: { edit: boolean };
}

export interface SavePilotStepInput extends Idempotent {
  /** The step the person leaves, and whether it is finished. */
  step: PilotStepKey;
  done: boolean;
  /** The step to open next. */
  next?: PilotStepKey;
  hosting?: HostingChoice;
  pack?: { start?: PackStart; weights?: Record<string, number> };
}

export interface InvitePilotAcademiesInput extends Idempotent {
  academyIds: readonly string[];
}

/* ------------------------------------------------------------------------------ plan and quote */

export type PlanBandId = "b250" | "b1000" | "b5000" | "b20000";

export interface PlanBand {
  id: PlanBandId;
  upTo: number;
  /** The yearly fee, integer minor units of `currency`. */
  feeMinor: number;
  /** Who the band is for, in the authority's own words. */
  who: LocalizedText;
}

export interface PlanQuote {
  reference: string;
  validTo: IsoDate;
  preparedFor: OfficialRef;
  annualMinor: number;
  setupMinor: number;
  /** `null` while hosting is included. */
  hostingMinor: number | null;
  vatPercent: number;
  vatMinor: number;
  firstYearMinor: number;
  accepted: { at: IsoDateTime; by: OfficialRef } | null;
}

export interface PlanView {
  authority: { shortName: string; name: LocalizedText };
  currency: string;
  /** Academies the authority oversees now, and the band that holds them. */
  academies: number;
  band: PlanBandId;
  bands: readonly PlanBand[];
  hosting: HostingView;
  /** What the plan's support covers, in the authority's words (languages, hours, days). */
  supportLine: LocalizedText;
  quote: PlanQuote;
  contract: {
    termMonths: number;
    officials: number;
    offices: number;
  };
  briefingRequested: { at: IsoDateTime; by: OfficialRef } | null;
  can: { accept: boolean; chooseHosting: boolean };
}

export interface ChooseHostingInput extends Idempotent {
  choice: HostingChoice;
}

/* ---------------------------------------------------------------------------------- the calls */

export interface OnboardingApi {
  /** Public. What the beta host and the demo host show, and whether the gate asks for a code. */
  getBetaAccess(): Promise<BetaAccess>;
  /**
   * Opens the demo with the invitation code. A wrong or expired code is `permission_denied`
   * with reason `code_invalid`. The code is the only thing the gate checks.
   */
  redeemBetaCode(input: RedeemBetaCodeInput): Promise<void>;
  /**
   * The request form. Every field is checked: `invalid_argument` with one detail per field
   * (`name`, `role`, `email`, `authority`, `academies`). Nothing is sent anywhere; the receipt
   * says so.
   */
  requestBetaAccess(input: RequestBetaAccessInput): Promise<BetaRequestReceipt>;
  getBetaInvitation(): Promise<BetaInvitation>;
  /** Accepting signs in the invited official; declining keeps the invitation as declined. */
  answerBetaInvitation(input: AnswerBetaInvitationInput): Promise<BetaInvitation>;

  /** Public: how the e-mail field of the sign-in page treats an address. */
  getSignInHelp(): Promise<SignInHelp>;
  startEmailSignIn(input: EmailSignInInput): Promise<EmailSignInResult>;
  askForAccess(input: AskForAccessInput): Promise<void>;

  /** The pilot set-up. `permission_denied` without the capability `setUpOversight`. */
  getPilotSetup(): Promise<PilotSetup>;
  savePilotStep(input: SavePilotStepInput): Promise<PilotSetup>;
  invitePilotAcademies(input: InvitePilotAcademiesInput): Promise<PilotSetup>;
  /** `permission_denied` without the capability `managePlan`. */
  getPlan(): Promise<PlanView>;
  chooseHosting(input: ChooseHostingInput): Promise<PlanView>;
  acceptQuote(input: Idempotent): Promise<PlanView>;
  requestBriefing(input: Idempotent): Promise<PlanView>;
}
