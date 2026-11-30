import type { BadgePlace, AcademyViewerRole } from "../../contracts/academy-side";
import type { AcademyKey } from "./base";

/*
 * ACADEMY SIDE sample data (boards AcRequirements, AcWhatWeShare, AcInspectionVisit, AcFinding,
 * AcRequest, AcBadge, AcLinkAccept). The academy the demo is signed in as is the first sample
 * academy unless the demo menu says otherwise. Nothing here names a place or a jurisdiction's
 * word: bodies and their words are in ./authorities.ts, people are the sample world's.
 */

/** What the demo remembers of the academy's side (inside the fixture's persisted state). */
export interface AcademySideState {
  /** Who is signed in as the academy's owner or admin. */
  viewer: { academy: AcademyKey; role: AcademyViewerRole };
  /** Requirements sent from here, by requirement id. */
  sent: Record<string, { at: string; fileName: string; reused: boolean; fileId?: string }>;
  /** A link's answer, by `<academy>:<link>`. */
  links: Record<string, { state: "linked" | "stopped" | "declined"; on: string; by: string }>;
  visitsConfirmed: Record<string, string>;
  visitsMoved: Record<string, { on: string; date: string | null }>;
  /** Tasks added to a visit (and the sample tasks' done marks), by visit id. */
  visitTasks: Record<string, { id: string; text: string; assignee: number }[]>;
  taskDone: Record<string, boolean>;
  /** The academy's answer to a named record request, by request serial. */
  requestAnswers: Record<
    string,
    {
      kind: "shared" | "refused" | "withdrawn" | "question";
      by: AcademyKey;
      at: string;
      text?: string;
    }[]
  >;
  /** The NYSA-style badge's choices, by academy. */
  badge: Record<string, { show: boolean; places: BadgePlace[] }>;
}

export const freshAcademySideState = (): AcademySideState => ({
  viewer: { academy: "elite", role: "owner" },
  sent: {},
  links: {},
  visitsConfirmed: {},
  visitsMoved: {},
  visitTasks: {},
  taskDone: {},
  requestAnswers: {},
  badge: {},
});

/** The academies that run on Academorix: the ones that have their own side. */
export const ACADEMY_SIDE_KEYS: readonly AcademyKey[] = [
  "elite",
  "ace_tennis",
  "swim_new",
  "falcons",
  "gymnastics",
  "karate",
  "padel",
  "dunes",
];

/** The staff index of the first academy's admin (the person with no money permission). */
export const ELITE_ADMIN_STAFF = 1;
/** Staff indexes the sample tasks and meetings name for the first academy. */
export const ELITE_STAFF = { admin: 1, expiredFirstAid: 2, headCoach: 3, receptionist: 9 } as const;

/** The first academy's requirements as board AcRequirements draws them. */
export const ELITE_REQUIREMENTS = {
  hiddenAuthority: 24,
  federation: { total: 9, version: "1" },
  payments: { total: 3, hidden: 2 },
  safety: { total: 2, hidden: 2 },
  law: { total: 2 },
  sentOn: { insurance: "2026-09-02", payments: "2026-11-02", privacy: "2026-11-02" },
  insuranceEnds: "2026-12-04",
  insuranceCopyEnds: "2027-12-03",
  expiredOn: "2026-11-09",
  premisesSentOn: "2026-11-10",
  packV4: { version: "4", publishedOn: "2026-11-14", from: "2027-02-01", graceTo: "2027-04-02" },
  staffToRenew: { count: 9, of: 14 },
} as const;

/** Figures the first academy shares each night, as board AcWhatWeShare draws them. */
export const ELITE_SHARE = {
  figures: 31,
  documents: 9,
  openings: 27,
  linkedOn: "2026-09-02",
  federationLinkedOn: "2026-09-15",
  ratio: { pct: 99.1, sessions: 642 },
  athletes: { total: 412, cells: 32, hidden: 3 },
  incidents: { injury: 9 },
  sessionsNow: { sessions: 4, athletes: 31 },
  expiring: 2,
} as const;

/** The days an official's openings of the first academy's records, before the demo began. */
export const ELITE_OPENINGS = [
  {
    official: "licensing",
    at: "2026-11-14T16:40:00",
    what: "request_view",
    reason: "named_request",
  },
  {
    official: "inspector_b",
    at: "2026-11-11T09:12:00",
    what: "insurance",
    reason: "inspection_prep",
  },
  {
    official: "inspector_b",
    at: "2026-11-11T09:05:00",
    what: "credentials_sample",
    reason: "sample_check",
  },
  {
    official: "licensing",
    at: "2026-11-10T14:30:00",
    what: "premises",
    reason: "evidence_review",
  },
] as const;

export const FEDERATION_ASKED_ON = "2026-11-12";
export const BADGE_SITE_SAVED = "16:38";
export const BADGE_CAME_OFF_ON = "2026-10-21";

/** Days the academy has to reply to a finding of each severity, as the checklist's rules say. */
export const FINDING_REPLY_MAX = 1000;
export const REQUEST_ANSWER_MAX = 500;
export const REQUEST_ANSWER_MIN = 20;
