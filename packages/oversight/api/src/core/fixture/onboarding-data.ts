import type { HostingChoice, PackStart, PilotLink, PilotStepKey } from "../../contracts/onboarding";
import type { AcademyKey, OfficialKey } from "./base";

/*
 * ONBOARDING sample data (boards CcBetaAccess, CcBetaRequest, CcPilotSetup, CcPilotInvite,
 * CcPricing). The pilot is the sample world's twelve academies: eight were invited already, four
 * (the ones of the third office) are the "more" the board mentions. Nothing here names a place
 * or a jurisdiction's word: they are in ./authorities.ts.
 */

/** What the demo remembers of onboarding (inside the fixture's persisted state). */
export interface OnboardingState {
  /** The invitation code was given: the gate stays open until the demo is reset. */
  betaUnlocked: boolean;
  /** Requests made on the form. Kept on the device and sent nowhere. */
  betaRequests: { reference: string; name: string; email: string; at: string }[];
  invitation: "pending" | "accepted" | "declined";
  /** Addresses that asked an administrator for access, by address: when. */
  accessAsks: Record<string, string>;
  hosting: HostingChoice;
  quoteAccepted: { at: string; by: string } | null;
  briefing: { at: string; by: string } | null;
  pilot: {
    current: PilotStepKey;
    done: PilotStepKey[];
    savedAt: string | null;
    finished: boolean;
    packStart: PackStart;
    /** Pillar weights the person changed, by pillar key. `null` while the pack's own stand. */
    weights: Record<string, number> | null;
    /** Academies invited in the demo, beside the eight of the sample world. */
    invited: string[];
  };
}

export const freshOnboardingState = (): OnboardingState => ({
  betaUnlocked: false,
  betaRequests: [],
  invitation: "pending",
  accessAsks: {},
  hosting: "shared",
  quoteAccepted: null,
  briefing: null,
  pilot: {
    current: "hosting",
    done: ["authority"],
    savedAt: null,
    finished: false,
    packStart: "establishment",
    weights: null,
    invited: [],
  },
});

/** The first request's number is the board's; each one after it takes the next. */
export const BETA_REQUEST_FIRST = 19;
export const BETA_REQUEST_YEAR = 2026;

/** The order the board lists the officials the demo can be opened as. */
export const BETA_SEE_AS: readonly OfficialKey[] = [
  "licensing",
  "inspector_b",
  "safeguarding",
  "chair",
];

/** The demo resets every night at this local time (board CcBetaAccess). */
export const DEMO_RESETS_AT = "03:00";

export const BETA_INVITATION = {
  sentAt: "2026-11-14T10:12:00",
  endsOn: "2026-11-21",
  invitedBy: "chair" as OfficialKey,
  invitee: "licensing" as OfficialKey,
};

/** The sample reference the expired-answer state gives (board CcSignIn). */
export const EXPIRED_SIGN_IN_REFERENCE = "SSO-2611-7Q4K-C2";
/** An address whose local part is this one meets the expired state in the demo. */
export const EXPIRED_SIGN_IN_LOCAL = "expired";

/** Academies of the pilot: the eight invited, then the four of the other office. */
export interface PilotSeed {
  academy: AcademyKey;
  link: PilotLink;
  /** Accepted, invited, opened or key accepted on. */
  on: string | null;
  /** The reminder day, or the first report day. */
  next: string | null;
}

export const PILOT_SEEDS: readonly PilotSeed[] = [
  { academy: "elite", link: "accepted", on: "2026-09-02", next: null },
  { academy: "ace_tennis", link: "accepted", on: "2026-11-12", next: null },
  { academy: "gymnastics", link: "accepted", on: "2026-11-12", next: null },
  { academy: "swim_new", link: "waiting", on: "2026-11-12", next: "2026-11-16" },
  { academy: "padel", link: "waiting", on: "2026-11-12", next: null },
  { academy: "trail", link: "portal_set_up", on: "2026-11-10", next: "2026-12-01" },
  { academy: "football_portal", link: "portal_invited", on: "2026-11-13", next: null },
  { academy: "volleyball", link: "api_key", on: "2026-03-02", next: null },
];
/** The academies of the pilot that are not invited yet. */
export const PILOT_NOT_INVITED: readonly AcademyKey[] = ["falcons", "karate", "dunes", "handball"];

export const PILOT_OFFICIALS = { total: 9, approved: 7 } as const;
export const PILOT_FIRST_REPORT_DUE = "2026-12-01";
export const PILOT_PACK_APPLIES_FROM = "2026-12-01";
export const PILOT_NOTICE_DAYS = 30;

/** The pilot report's measures (board CcPilotInvite, step 6): worked out every two weeks. */
export const PILOT_MEASURES = {
  period: { from: "2026-11-02", to: "2026-11-14" },
  nextOn: "2026-11-28",
  evidence: { reviewed: 31, of: 34, target: 90 },
  inspections: { done: 6, target: 10 },
  officials: { signedIn: 9, of: 9 },
  questions: { answered: 14, of: 17, target: 90 },
  linkedTarget: 12,
} as const;

/** The three starting points of the pack (board CcPilotSetup, step 4). */
export const PACK_OPTIONS = {
  establishment: { standards: 28, pillars: 7, gates: 6, fromRecords: 18 },
  specialist: { standards: 14 },
} as const;

/** The quote's own numbers (board CcPricing). */
export const QUOTE = {
  reference: "Q-2026-0042",
  validTo: "2026-12-14",
  academies: 214,
  termMonths: 12,
} as const;
