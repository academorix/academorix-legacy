import type {
  Band,
  FindingSeverity,
  LicenceStatus,
  ReportsThrough,
  SportKey,
} from "../../contracts/common";
import type { Capabilities, OfficialRole, OversightSection } from "../../contracts/session";

/*
 * The part of the sample world that belongs to no jurisdiction: who the sample people and
 * academies are and how they stand. Places, names, wording and rules come from the authority
 * (./authorities.ts), so the same world can be shown as any authority, anywhere.
 *
 * The world is laid out on slots: seven smallest areas (`LEAVES`) grouped under three offices
 * (`OFFICES`). Each authority says which of its real areas and offices fill them.
 */

export const OFFICES = ["a", "b", "c"] as const;
export type OfficeSlot = (typeof OFFICES)[number];

export const LEAVES = ["a1", "b1", "c1", "c2", "c3", "c4", "c5"] as const;
export type LeafSlot = (typeof LEAVES)[number];

export const LEAF_OFFICE: Record<LeafSlot, OfficeSlot> = {
  a1: "a",
  b1: "b",
  c1: "c",
  c2: "c",
  c3: "c",
  c4: "c",
  c5: "c",
};

/** "Now" in the sample world, as the authority's own wall clock reads it (no zone: it is local). */
export const LOCAL_NOW = "2026-11-14T16:40:00";
export const LOCAL_WORKED_OUT_AT = "2026-11-14T02:00:00";
export const LOCAL_LIVE_TICK = "2026-11-14T16:38:00";
/** The sample world's day, and the checklist of its standards pack (version 3). */
export const LOCAL_TODAY = LOCAL_NOW.slice(0, 10);
export const CHECKLIST = { items: 32, onFile: 18 } as const;

export const OFFICIAL_KEYS = [
  "chair",
  "licensing",
  "inspector_b",
  "inspector_c",
  "safeguarding",
  "analyst",
  "call_centre",
  "auditor",
] as const;
export type OfficialKey = (typeof OFFICIAL_KEYS)[number];

export const BASE_OFFICIALS: Record<
  OfficialKey,
  { role: OfficialRole; offices: readonly OfficeSlot[] | "all" }
> = {
  chair: { role: "chairman", offices: "all" },
  licensing: { role: "head_of_licensing", offices: "all" },
  inspector_b: { role: "inspector", offices: ["b"] },
  inspector_c: { role: "inspector", offices: ["c"] },
  safeguarding: { role: "safeguarding_lead", offices: "all" },
  analyst: { role: "analyst", offices: "all" },
  call_centre: { role: "call_centre", offices: "all" },
  auditor: { role: "auditor", offices: "all" },
};

/** The official the sign-in button signs in as. */
export const DEFAULT_OFFICIAL: OfficialKey = "licensing";

const sections = (...s: OversightSection[]): readonly OversightSection[] => s;
const NOTHING = {
  viewSafeguardingByAcademy: false,
  planInspections: false,
  conductInspections: false,
  reviewCorrectiveActions: false,
  planLicences: false,
  issueCaseSteps: false,
  approveMeasures: false,
  requestRecords: false,
  approveRequests: false,
  exportReports: false,
  useAssistant: false,
  manageAlerts: false,
  viewAccess: false,
  manageAccess: false,
  delegateApprovals: false,
  viewAudit: false,
  manageSettings: false,
  administrator: false,
  draftStandards: false,
  approveStandards: false,
  reviewEvidence: false,
  resolveEscalatedEvidence: false,
  setUpOversight: false,
  managePlan: false,
  sitOnAppeals: false,
  logCalls: false,
  reviewVisits: false,
  planMysteryVisits: false,
  decideClosures: false,
};

/** What each role may do. The server's table: a screen reads the answers, never this. */
export const ROLE_CAPABILITIES: Record<OfficialRole, Capabilities> = {
  chairman: {
    ...NOTHING,
    sections: sections(
      "wall",
      "overview",
      "national",
      "academies",
      "map",
      "alerts",
      "standards",
      "cases",
      "requests",
      "approvals",
      "safeguarding",
      "reports",
      "assistant",
      "settings",
    ),
    approveMeasures: true,
    approveRequests: true,
    exportReports: true,
    useAssistant: true,
    // Board CcRoles: the chairman approves changes to officials, reads the audit log and may
    // hand approvals over for a time.
    viewAccess: true,
    delegateApprovals: true,
    viewAudit: true,
    approveStandards: true,
    setUpOversight: true,
    managePlan: true,
  },
  head_of_licensing: {
    sections: sections(
      "wall",
      "overview",
      "national",
      "academies",
      "map",
      "alerts",
      "standards",
      "evidence",
      "inspections",
      "cases",
      "requests",
      "approvals",
      "safeguarding",
      "participation",
      "reports",
      "assistant",
      "settings",
    ),
    viewSafeguardingByAcademy: false,
    planInspections: true,
    conductInspections: false,
    reviewCorrectiveActions: true,
    planLicences: true,
    issueCaseSteps: true,
    approveMeasures: true,
    requestRecords: true,
    approveRequests: true,
    exportReports: true,
    useAssistant: true,
    manageAlerts: true,
    // Board CcRoles: invites officials and changes roles (the chairman approves); holds the
    // approver role, so may delegate; the audit log is the chairman's and the auditor's.
    viewAccess: true,
    manageAccess: true,
    delegateApprovals: true,
    viewAudit: false,
    manageSettings: true,
    administrator: true,
    draftStandards: true,
    approveStandards: false,
    reviewEvidence: true,
    resolveEscalatedEvidence: true,
    setUpOversight: true,
    managePlan: false,
    sitOnAppeals: false,
    logCalls: false,
    // The supervisor right, the restricted mystery right and the licensing officer's closure decision.
    reviewVisits: true,
    planMysteryVisits: true,
    decideClosures: true,
  },
  inspector: {
    ...NOTHING,
    sections: sections(
      "wall",
      "overview",
      "academies",
      "map",
      "alerts",
      "evidence",
      "inspections",
      "cases",
      "approvals",
      "assistant",
    ),
    useAssistant: true,
    reviewEvidence: true,
    planInspections: true,
    conductInspections: true,
    reviewCorrectiveActions: true,
    issueCaseSteps: true,
    manageAlerts: true,
    sitOnAppeals: true,
  },
  safeguarding_lead: {
    ...NOTHING,
    sections: sections(
      "wall",
      "overview",
      "academies",
      "map",
      "alerts",
      "safeguarding",
      "reports",
      "assistant",
    ),
    viewSafeguardingByAcademy: true,
    exportReports: true,
    useAssistant: true,
    manageAlerts: true,
    sitOnAppeals: true,
  },
  analyst: {
    ...NOTHING,
    sections: sections(
      "overview",
      "national",
      "academies",
      "map",
      "standards",
      "approvals",
      "participation",
      "reports",
      "assistant",
    ),
    draftStandards: true,
    planLicences: true,
    exportReports: true,
    useAssistant: true,
    sitOnAppeals: true,
  },
  technical_director: {
    ...NOTHING,
    sections: sections("overview", "academies", "participation", "reports"),
    exportReports: true,
  },
  call_centre: { ...NOTHING, sections: sections("calls", "academies", "alerts"), logCalls: true },
  // Board CcAuditor: read only, for a window of days. Cases, inspections and reports with no
  // capability to change anything; the approval chains and the audit log in Settings.
  auditor: {
    ...NOTHING,
    sections: sections(
      "audit",
      "standards",
      "inspections",
      "cases",
      "approvals",
      "reports",
      "settings",
    ),
    viewAccess: true,
    viewAudit: true,
  },
};

export const ACADEMY_KEYS = [
  "elite",
  "ace_tennis",
  "swim_new",
  "falcons",
  "gymnastics",
  "karate",
  "padel",
  "dunes",
  "football_portal",
  "trail",
  "volleyball",
  "handball",
] as const;
export type AcademyKey = (typeof ACADEMY_KEYS)[number];

export interface BaseAcademy {
  leaf: LeafSlot;
  sports: readonly SportKey[];
  /** Active athletes. `null` for an applicant with none yet. */
  athletes: number | null;
  /** The area slot of each branch, in order (the first is the main one). */
  branches: readonly LeafSlot[];
  reportsThrough: ReportsThrough;
  licence: {
    /** The year and serial of its number; the authority adds its own prefix. */
    serial: string;
    status: LicenceStatus;
    validTo?: string;
    /** For `paused`: until when. For `applicant`: when the application was submitted. */
    date?: string;
  };
  band: Band;
  score: number | null;
  /** Days of data so far, for a provisional academy. */
  daysOfData?: number;
  /** The date its figures are from, when its last report is late. */
  figuresFrom?: string;
  /** Some of its answers are self-declared and count half until verified. */
  selfDeclared?: boolean;
}

export const BASE_ACADEMIES: Record<AcademyKey, BaseAcademy> = {
  elite: {
    leaf: "b1",
    sports: ["football", "swimming", "tennis", "karate"],
    athletes: 412,
    branches: ["b1", "b1", "a1"],
    reportsThrough: "academorix",
    licence: { serial: "2023-0412", status: "licensed", validTo: "2027-06-30" },
    band: "meets",
    score: 86,
  },
  ace_tennis: {
    leaf: "b1",
    sports: ["tennis"],
    athletes: 164,
    branches: ["b1"],
    reportsThrough: "academorix",
    licence: { serial: "2024-0981", status: "licensed", validTo: "2027-03-31" },
    band: "meets",
    score: 78,
  },
  swim_new: {
    leaf: "b1",
    sports: ["swimming"],
    athletes: 38,
    branches: ["b1"],
    reportsThrough: "academorix",
    licence: { serial: "2026-1450", status: "licensed", validTo: "2027-01-15" },
    band: "provisional",
    score: null,
    daysOfData: 41,
  },
  falcons: {
    leaf: "c1",
    sports: ["basketball"],
    athletes: 46,
    branches: ["c1"],
    reportsThrough: "academorix",
    licence: { serial: "2025-0233", status: "conditions", validTo: "2027-02-28" },
    band: "improving",
    score: 54,
  },
  gymnastics: {
    leaf: "b1",
    sports: ["gymnastics"],
    athletes: 188,
    branches: ["b1"],
    reportsThrough: "academorix",
    licence: { serial: "2022-0177", status: "licensed", validTo: "2027-08-31" },
    band: "meets",
    score: 81,
  },
  karate: {
    leaf: "a1",
    sports: ["karate"],
    athletes: 29,
    branches: ["a1"],
    reportsThrough: "academorix",
    licence: { serial: "2024-0618", status: "paused", date: "2027-02-14" },
    band: "below",
    score: 47,
  },
  padel: {
    leaf: "b1",
    sports: ["padel"],
    athletes: 12,
    branches: ["b1"],
    reportsThrough: "academorix",
    licence: { serial: "2026-1502", status: "licensed", validTo: "2027-09-30" },
    band: "provisional",
    score: null,
    daysOfData: 34,
  },
  dunes: {
    leaf: "c4",
    sports: ["swimming"],
    athletes: 64,
    branches: ["c4"],
    reportsThrough: "academorix",
    licence: { serial: "2023-0071", status: "licensed", validTo: "2026-12-31" },
    band: "meets",
    score: 72,
  },
  football_portal: {
    leaf: "a1",
    sports: ["football"],
    athletes: 240,
    branches: ["a1", "a1"],
    reportsThrough: "portal",
    licence: { serial: "2021-0102", status: "licensed", validTo: "2027-05-31" },
    band: "improving",
    score: 69,
    selfDeclared: true,
  },
  trail: {
    leaf: "b1",
    sports: ["athletics"],
    athletes: 31,
    branches: ["b1"],
    reportsThrough: "portal",
    licence: { serial: "2022-0340", status: "expiring", validTo: "2026-11-26" },
    band: "improving",
    score: 63,
    selfDeclared: true,
  },
  volleyball: {
    leaf: "c5",
    sports: ["volleyball"],
    athletes: 58,
    branches: ["c5"],
    reportsThrough: "import",
    licence: { serial: "2024-0045", status: "licensed", validTo: "2027-04-30" },
    band: "improving",
    score: 66,
    figuresFrom: "2026-09-30",
  },
  handball: {
    leaf: "c2",
    sports: ["handball"],
    athletes: null,
    branches: ["c2"],
    reportsThrough: "portal",
    licence: { serial: "2026-0207", status: "applicant", date: "2026-11-03" },
    band: "none",
    score: null,
  },
};

/**
 * How each sample academy stands with the authority's work: its staff, open findings
 * and incidents. Its inspections are in ./inspections-data.ts, its cases in ./cases-data.ts and
 * its pillar points in `PILLAR_POINTS`.
 */
export interface AcademyStanding {
  staff: { total: number; fullyVerified: number } | null;
  /** Open findings, by severity. */
  findings: Partial<Record<FindingSeverity, number>>;
  /** Corrective actions past their date. */
  correctiveOverdue?: number;
  /** Incidents reported in 12 months (shown banded, never as a detail). */
  incidents12Months: number;
}

export const ACADEMY_STANDING: Record<AcademyKey, AcademyStanding> = {
  elite: {
    staff: { total: 14, fullyVerified: 11 },
    findings: {},
    incidents12Months: 9,
  },
  ace_tennis: {
    staff: { total: 7, fullyVerified: 6 },
    findings: { major: 1, minor: 1 },
    incidents12Months: 4,
  },
  swim_new: {
    staff: { total: 4, fullyVerified: 4 },
    findings: {},
    incidents12Months: 0,
  },
  falcons: {
    staff: { total: 5, fullyVerified: 3 },
    findings: { major: 3 },
    correctiveOverdue: 2,
    incidents12Months: 6,
  },
  gymnastics: {
    staff: { total: 9, fullyVerified: 7 },
    findings: { minor: 2 },
    incidents12Months: 7,
  },
  karate: {
    staff: { total: 5, fullyVerified: 3 },
    findings: { critical: 1 },
    incidents12Months: 2,
  },
  padel: { staff: { total: 2, fullyVerified: 2 }, findings: {}, incidents12Months: 0 },
  dunes: {
    staff: { total: 5, fullyVerified: 5 },
    findings: { minor: 1 },
    incidents12Months: 3,
  },
  football_portal: {
    staff: { total: 11, fullyVerified: 8 },
    findings: { minor: 1 },
    incidents12Months: 8,
  },
  trail: { staff: { total: 3, fullyVerified: 3 }, findings: {}, incidents12Months: 1 },
  volleyball: {
    staff: { total: 4, fullyVerified: 3 },
    findings: { major: 2 },
    incidents12Months: 2,
  },
  handball: { staff: null, findings: {}, incidents12Months: 0 },
};

/** The seven pillars and their weights (the sample standards pack, version 3). */
export const PILLARS = [
  { key: "licensing", weight: 15 },
  { key: "people", weight: 20 },
  { key: "safeguarding", weight: 20 },
  { key: "health_safety", weight: 15 },
  { key: "facilities", weight: 10 },
  { key: "financial", weight: 10 },
  { key: "family", weight: 10 },
] as const;

/**
 * Pillar points of each scored academy. The first row is the board's own (86); the others are
 * the fixture's, each adding up to the academy's score. `gate` names the pillar whose gate
 * standard is failed.
 */
export const PILLAR_POINTS: Partial<
  Record<AcademyKey, { points: readonly number[]; gate?: (typeof PILLARS)[number]["key"] }>
> = {
  elite: { points: [14, 17, 19, 13, 8, 8, 7] },
  ace_tennis: { points: [13, 17, 14, 12, 7, 8, 7] },
  gymnastics: { points: [14, 15, 18, 12, 7, 8, 7] },
  dunes: { points: [11, 15, 16, 11, 7, 7, 5] },
  football_portal: { points: [11, 13, 15, 11, 7, 7, 5] },
  volleyball: { points: [10, 13, 15, 10, 6, 7, 5] },
  trail: { points: [8, 13, 15, 10, 6, 6, 5] },
  falcons: { points: [9, 11, 13, 6, 5, 6, 4] },
  // The board's own (scorecard of the academy with a failed gate).
  karate: { points: [11, 9, 10, 8, 3, 4, 2], gate: "people" },
};

/** The articles of an authority's law a case can cite. The authority says what each is called. */
export const ARTICLE_KEYS = [
  "reports",
  "premises",
  "staff",
  "safeguarding",
  "ratios",
  "equipment",
  "measures",
  "appeals",
] as const;
export type ArticleKey = (typeof ARTICLE_KEYS)[number];
