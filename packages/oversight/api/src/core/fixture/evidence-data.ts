import type { StandardKey, StandardSource } from "../../contracts/academies";
import type { EvidenceStatus } from "../../contracts/evidence";
import type { RequirementSeed } from "./academies-data";
import {
  BASE_ACADEMIES,
  LEAF_OFFICE,
  LEAVES,
  OFFICES,
  type AcademyKey,
  type LeafSlot,
  type OfficeSlot,
  type OfficialKey,
} from "./base";
import { figuresOf } from "./figures";

/*
 * What the EVIDENCE domain adds to the sample world, for no jurisdiction in particular: the
 * items the named academies sent (board CcEvidenceQueue's eight rows, then one for each
 * requirement the academies domain shows "in review"), the sample openings of the head of
 * licensing, and this week's figures. The count of items waiting is the figure of the rail's
 * badge (37 for the whole jurisdiction); the rest of them belong to academies the sample world
 * does not name. An item is about an academy and its adults: none names a child.
 */

export interface EvidenceSeed {
  id: string;
  academy: AcademyKey;
  standard: StandardKey;
  /** The kind of evidence, when it is not the standard's usual one. */
  source?: StandardSource;
  context?: { key: string; params?: Record<string, string | number> };
  /** The branch it is about (an index into the academy's branches). */
  branch?: number;
  /** Part of the academy's licence renewal, or of its application. */
  for?: "licence_renewal" | "application";
  document: string;
  file: { name: string; pages: number; sizeKb: number } | null;
  /** Local time of the sample world. */
  sentAt: string;
  reviewer: OfficialKey | null;
  safety?: boolean;
  selfDeclared?: boolean;
  /** It is one of the academy's requirements "in review" (./academies-data.ts). */
  linked: boolean;
  /** Where the item stands in the sample world when it is not waiting. */
  seedStatus?: { status: Exclude<EvidenceStatus, "waiting">; at: string; by: OfficialKey | null };
}

const pdf = (name: string, pages: number, sizeKb: number) => ({
  name: `${name}.pdf`,
  pages,
  sizeKb,
});

/** Oldest first. The first eight are the board's rows. */
export const EVIDENCE_SEEDS: readonly EvidenceSeed[] = [
  {
    id: "ev_01",
    academy: "elite",
    standard: "facilities.premises_approved",
    branch: 2,
    context: { key: "branch" },
    document: "premises_approval",
    file: pdf("premises-approval-2026", 4, 688),
    sentAt: "2026-11-10T16:10:00",
    reviewer: "licensing",
    linked: true,
  },
  {
    id: "ev_02",
    academy: "ace_tennis",
    standard: "safeguarding.lead_named",
    source: "document",
    document: "lead_certificate",
    file: pdf("safeguarding-lead-certificate", 1, 204),
    sentAt: "2026-11-11T15:25:00",
    reviewer: "inspector_b",
    safety: true,
    linked: false,
  },
  {
    id: "ev_03",
    academy: "gymnastics",
    standard: "people.background_check",
    source: "registry",
    context: { key: "staff_by_hand", params: { count: 2 } },
    document: "background_checks",
    file: null,
    sentAt: "2026-11-12T10:40:00",
    reviewer: "inspector_b",
    safety: true,
    linked: true,
  },
  {
    id: "ev_04",
    academy: "falcons",
    standard: "health_safety.emergency_plan",
    document: "emergency_plan",
    file: pdf("emergency-plan-and-drill", 6, 934),
    sentAt: "2026-11-12T12:40:00",
    reviewer: "inspector_c",
    safety: true,
    linked: true,
  },
  {
    id: "ev_05",
    academy: "handball",
    standard: "licensing.trade_licence",
    source: "document",
    for: "application",
    context: { key: "application" },
    document: "trade_licence",
    file: pdf("trade-licence", 2, 356),
    sentAt: "2026-11-12T15:40:00",
    reviewer: null,
    linked: true,
  },
  {
    id: "ev_06",
    academy: "trail",
    standard: "licensing.insurance",
    for: "licence_renewal",
    context: { key: "licence_renewal" },
    document: "insurance_certificate",
    file: pdf("insurance-certificate-2026", 3, 412),
    sentAt: "2026-11-13T11:32:00",
    reviewer: "licensing",
    linked: false,
  },
  {
    id: "ev_07",
    academy: "football_portal",
    standard: "licensing.policies_published",
    source: "declaration",
    document: "policies_declaration",
    file: pdf("policies-declaration", 1, 96),
    sentAt: "2026-11-13T14:40:00",
    reviewer: null,
    selfDeclared: true,
    linked: false,
  },
  {
    id: "ev_08",
    academy: "dunes",
    standard: "health_safety.equipment_checks",
    source: "document",
    context: { key: "pools_only" },
    document: "pool_check_log",
    file: pdf("pool-checks-october", 5, 1240),
    sentAt: "2026-11-14T10:40:00",
    reviewer: "inspector_c",
    safety: true,
    linked: false,
  },
  {
    id: "ev_09",
    academy: "football_portal",
    standard: "licensing.insurance",
    document: "insurance_certificate",
    file: pdf("insurance-certificate", 3, 398),
    sentAt: "2026-11-13T16:05:00",
    reviewer: "licensing",
    linked: true,
  },
  {
    id: "ev_10",
    academy: "swim_new",
    standard: "financial.fees_policy_published",
    document: "fees_policy",
    file: pdf("fees-and-refunds-policy", 2, 188),
    sentAt: "2026-11-13T17:20:00",
    reviewer: null,
    linked: true,
  },
  {
    id: "ev_11",
    academy: "swim_new",
    standard: "licensing.policies_published",
    document: "policies",
    file: pdf("policies-for-families", 7, 742),
    sentAt: "2026-11-13T17:22:00",
    reviewer: null,
    linked: true,
  },
  {
    id: "ev_12",
    academy: "gymnastics",
    standard: "facilities.findings_closed_in_time",
    source: "document",
    document: "corrective_proof",
    file: pdf("corrective-action-proof", 2, 512),
    sentAt: "2026-11-14T08:15:00",
    reviewer: "inspector_b",
    linked: true,
  },
  {
    id: "ev_13",
    academy: "trail",
    standard: "licensing.sports_permit",
    source: "document",
    for: "licence_renewal",
    context: { key: "licence_renewal" },
    document: "renewal_form",
    file: pdf("renewal-form-signed", 2, 164),
    sentAt: "2026-11-14T09:10:00",
    reviewer: null,
    linked: true,
  },
  {
    id: "ev_14",
    academy: "padel",
    standard: "financial.fees_policy_published",
    document: "fees_policy",
    file: pdf("fees-policy", 1, 120),
    sentAt: "2026-11-14T12:30:00",
    reviewer: null,
    linked: true,
  },
  // Escalated to the head of licensing: the academy's case about this gate is under appeal.
  {
    id: "ev_15",
    academy: "karate",
    standard: "people.background_check",
    source: "document",
    context: { key: "staff_by_hand", params: { count: 2 } },
    document: "background_checks",
    file: pdf("background-check-letters", 2, 310),
    sentAt: "2026-11-07T09:30:00",
    reviewer: "licensing",
    safety: true,
    linked: true,
    seedStatus: { status: "escalated", at: "2026-11-10T10:00:00", by: null },
  },
  // Decided this week.
  {
    id: "ev_16",
    academy: "football_portal",
    standard: "health_safety.emergency_plan",
    document: "emergency_drill_record",
    file: pdf("emergency-drill-record", 2, 280),
    sentAt: "2026-11-13T18:10:00",
    reviewer: "licensing",
    safety: true,
    linked: false,
    seedStatus: { status: "returned_unread", at: "2026-11-14T11:05:00", by: "licensing" },
  },
  {
    id: "ev_17",
    academy: "ace_tennis",
    standard: "licensing.insurance",
    document: "insurance_certificate",
    file: pdf("insurance-certificate", 3, 420),
    sentAt: "2026-11-12T09:00:00",
    reviewer: "licensing",
    linked: false,
    seedStatus: { status: "approved", at: "2026-11-13T10:20:00", by: "licensing" },
  },
  {
    id: "ev_18",
    academy: "elite",
    standard: "health_safety.emergency_plan",
    document: "emergency_plan",
    file: pdf("emergency-plan-2026", 5, 870),
    sentAt: "2026-11-10T08:45:00",
    reviewer: "inspector_b",
    safety: true,
    linked: false,
    seedStatus: { status: "approved", at: "2026-11-11T14:05:00", by: "inspector_b" },
  },
  {
    id: "ev_19",
    academy: "dunes",
    standard: "licensing.insurance",
    document: "insurance_certificate",
    file: pdf("insurance-certificate", 2, 366),
    sentAt: "2026-11-09T13:30:00",
    reviewer: "inspector_c",
    linked: false,
    seedStatus: { status: "approved", at: "2026-11-10T09:15:00", by: "inspector_c" },
  },
];

/** The target for a decision, in days (the board's "2-day target"). */
export const TARGET_DAYS = 2;
/** A signed link lasts this long. */
export const LINK_SECONDS = 300;

type PerOffice = Record<OfficeSlot, number>;
/** Items over the target, decided this week and decided on time, office by office. */
export const OVER_TARGET: PerOffice = { a: 0, b: 3, c: 2 };
export const WEEK_DECIDED: PerOffice = { a: 19, b: 27, c: 18 };
export const WEEK_ON_TIME: PerOffice = { a: 17, b: 25, c: 16 };
export const WEEK_REVIEWERS = 4;

/** The sample openings of today (board CcEvidenceQueue, "Your openings today"). */
export const OPENING_SEEDS: readonly {
  id: string;
  item: string;
  by: OfficialKey;
  at: string;
  note: string;
  live?: true;
}[] = [
  {
    id: "op_1",
    item: "ev_06",
    by: "licensing",
    at: "2026-11-14T16:39:00",
    note: "signed_link",
    live: true,
  },
  { id: "op_2", item: "ev_03", by: "licensing", at: "2026-11-14T14:12:00", note: "masked_refs" },
  {
    id: "op_3",
    item: "ev_16",
    by: "licensing",
    at: "2026-11-14T11:05:00",
    note: "returned_unread",
  },
];

// ---------------------------------------------------------------------------------------------
// What the demo keeps (FixtureState), and what follows from it
// ---------------------------------------------------------------------------------------------

export interface StoredEvidenceDecision {
  status: Exclude<EvidenceStatus, "waiting">;
  /** The official's id. */
  by: string;
  at: string;
  reason?: string;
  note?: string;
}

export interface StoredEvidenceOpening {
  id: string;
  itemId: string;
  by: string;
  at: string;
}

type Stored = { evidenceDecisions: Record<string, StoredEvidenceDecision[]> };

/** The last decision made in the demo on an item, if any. */
export const demoDecision = (state: Stored, id: string): StoredEvidenceDecision | undefined =>
  state.evidenceDecisions[id]?.at(-1);

export const evidenceStatus = (state: Stored, seed: EvidenceSeed): EvidenceStatus =>
  demoDecision(state, seed.id)?.status ?? seed.seedStatus?.status ?? "waiting";

export const evidenceLeaf = (seed: EvidenceSeed): LeafSlot => BASE_ACADEMIES[seed.academy].leaf;

export const minutesBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}Z`) - Date.parse(`${from}Z`)) / 60_000);

export const overTarget = (seed: EvidenceSeed, now: string) =>
  minutesBetween(seed.sentAt, now) > TARGET_DAYS * 24 * 60;

/** Offices the areas cover whole (this domain's week figures are by office). */
export const wholeOfficesIn = (leaves: readonly LeafSlot[]): OfficeSlot[] =>
  OFFICES.filter((o) =>
    LEAVES.filter((l) => LEAF_OFFICE[l] === o).every((l) => leaves.includes(l)),
  );

/** Named items that were waiting in the sample world and no longer are, inside the areas. */
const left = (state: Stored, leaves: readonly LeafSlot[]) =>
  EVIDENCE_SEEDS.filter(
    (s) =>
      !s.seedStatus && leaves.includes(evidenceLeaf(s)) && evidenceStatus(state, s) !== "waiting",
  );

/** Items waiting inside the areas: the sample figure, less what the demo took out of the queue. */
export function evidenceWaiting(state: Stored, leaves: readonly LeafSlot[]): number {
  return Math.max(0, figuresOf(leaves).evidenceWaiting - left(state, leaves).length);
}

export function evidenceOverTarget(
  state: Stored,
  leaves: readonly LeafSlot[],
  now: string,
): number {
  const base = wholeOfficesIn(leaves).reduce((n, o) => n + OVER_TARGET[o], 0);
  return Math.max(0, base - left(state, leaves).filter((s) => overTarget(s, now)).length);
}

/**
 * An academy's requirements after the decisions made in the demo: an approval moves the
 * requirement to approved, anything sent back moves it to the academy's to-do. A decision of
 * the sample world itself is already in the seed.
 */
export function requirementsWithEvidence(
  state: Stored,
  academy: AcademyKey,
  seed: RequirementSeed,
): RequirementSeed {
  let { approved, needsAcademy, inReview } = seed;
  let open = [...seed.open];
  for (const item of EVIDENCE_SEEDS) {
    if (item.academy !== academy) continue;
    const decision = demoDecision(state, item.id);
    if (!decision || decision.status === "escalated") continue;
    const entry = open.find((o) => o.standard === item.standard);
    if (decision.status === "approved") {
      if (entry) {
        open = open.filter((o) => o !== entry);
        if (entry.status === "in_review") inReview -= 1;
        else needsAcademy -= 1;
        approved += 1;
      } else if (item.linked) {
        inReview -= 1;
        approved += 1;
      }
      continue;
    }
    // Asked again, rejected or returned unread: it is the academy's to do.
    if (entry) {
      if (entry.status !== "in_review") continue;
      open = open.map((o) =>
        o === entry ? { standard: o.standard, status: "needs_academy", branch: o.branch } : o,
      );
      inReview -= 1;
      needsAcademy += 1;
    } else {
      if (item.linked) inReview -= 1;
      else approved -= 1;
      needsAcademy += 1;
      open = [...open, { standard: item.standard, status: "needs_academy", branch: item.branch }];
    }
  }
  return {
    approved: Math.max(0, approved),
    needsAcademy: Math.max(0, needsAcademy),
    inReview: Math.max(0, inReview),
    open,
  };
}
