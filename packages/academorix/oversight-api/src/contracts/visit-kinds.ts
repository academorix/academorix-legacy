import type { SportKey } from "./common";

/*
 * INSPECTIONS domain, the spine of the inspection logic (OVERSIGHT-INSPECTION-IMPACT.md wave 1):
 * the kinds of visit, the kinds of checklist, the facts of an academy a pack is assembled from, and
 * the answers the design lane recommended to the ten owner questions.
 *
 * Everything here is data the fixture and the server read, so an answer that the owner changes is
 * one value below (or one rule of the fixture that reads it), never a change of shape.
 */

/**
 * The nine kinds of visit (owner question 7, assumed): a renewal and a first licence are two kinds,
 * `thematic` stays. Whether a visit is announced is a rule of its kind (`VISIT_KIND_RULES`), not a
 * kind of its own: `InspectionKind` (`planned`, `unannounced`, ...) is the older vocabulary, kept
 * for what already uses it and mapped by `visitKindOf` / `legacyKindOf` (`@academorix/oversight-api/checklist`).
 */
export const VISIT_KINDS = [
  "routine",
  "first_licence",
  "renewal",
  "follow_up",
  "complaint",
  "measure_in_force",
  "closure_day",
  "thematic",
  "mystery",
] as const;
export type VisitKind = (typeof VISIT_KINDS)[number];

/**
 * The kinds of checklist the engine holds (ask A2). Only `checklist`, `module` and `mystery` are
 * served in wave 1; the others are named so the union does not change when they join.
 */
export type ChecklistKind = "checklist" | "module" | "mystery" | "self_assessment" | "workforce";

/** Whether the academy is told before a visit of a kind. */
export type NoticeRule = "announced" | "unannounced" | "either";

export interface VisitKindRule {
  kind: VisitKind;
  notice: NoticeRule;
  /** Working days of notice an announced visit gives; `null` when the kind sets none. */
  noticeWorkingDays: number | null;
  /** Only an official with `can.planMysteryVisits` knows of a visit of this kind. */
  restricted: boolean;
  /** The checklist kind its pack is. */
  checklistKind: ChecklistKind;
  /** The modules of the base pack, by `ChecklistModule.key` ("*" stands for every sport or facility one). */
  modules: readonly string[];
  /** The kind builds its checklist from the academy's open findings. */
  fromOpenFindings: boolean;
}

/** The rule of each kind: the one place "announced or not" is decided (E2E section 3). */
export const VISIT_KIND_RULES: Readonly<Record<VisitKind, VisitKindRule>> = {
  routine: {
    kind: "routine",
    notice: "announced",
    noticeWorkingDays: 5,
    restricted: false,
    checklistKind: "checklist",
    modules: ["core", "sport:*", "facility:*"],
    fromOpenFindings: false,
  },
  first_licence: {
    kind: "first_licence",
    notice: "announced",
    noticeWorkingDays: 5,
    restricted: false,
    checklistKind: "checklist",
    modules: ["core", "kind:first_licence", "sport:*", "facility:*"],
    fromOpenFindings: false,
  },
  renewal: {
    kind: "renewal",
    notice: "announced",
    noticeWorkingDays: 5,
    restricted: false,
    checklistKind: "checklist",
    modules: ["core", "kind:renewal", "sport:*", "facility:*"],
    fromOpenFindings: false,
  },
  follow_up: {
    kind: "follow_up",
    notice: "announced",
    noticeWorkingDays: 2,
    restricted: false,
    checklistKind: "checklist",
    modules: ["kind:follow_up"],
    fromOpenFindings: true,
  },
  complaint: {
    kind: "complaint",
    notice: "unannounced",
    noticeWorkingDays: 0,
    restricted: false,
    checklistKind: "checklist",
    modules: ["kind:complaint"],
    fromOpenFindings: false,
  },
  measure_in_force: {
    kind: "measure_in_force",
    notice: "either",
    noticeWorkingDays: 1,
    restricted: false,
    checklistKind: "checklist",
    modules: ["kind:measure_in_force"],
    fromOpenFindings: false,
  },
  closure_day: {
    kind: "closure_day",
    notice: "unannounced",
    noticeWorkingDays: 0,
    restricted: false,
    checklistKind: "checklist",
    modules: ["kind:closure_day"],
    fromOpenFindings: false,
  },
  thematic: {
    kind: "thematic",
    notice: "announced",
    noticeWorkingDays: null,
    restricted: false,
    checklistKind: "checklist",
    modules: ["kind:thematic", "facility:*"],
    fromOpenFindings: false,
  },
  mystery: {
    kind: "mystery",
    notice: "unannounced",
    noticeWorkingDays: 0,
    restricted: true,
    checklistKind: "mystery",
    modules: [],
    fromOpenFindings: false,
  },
};

/** A facility a module can depend on. Only the ones the academy's own records show are present. */
export type PackFacilityKey = "pool" | "gym" | "transport";

/** What the pack is assembled from: the academy's sports, facilities and licence. Facts of a place, never of a child. */
export interface AcademyFacts {
  sports: readonly SportKey[];
  facilities: readonly PackFacilityKey[];
  licence: "licensed" | "conditions" | "expiring" | "other";
}

/** A condition on an item or a module, over the academy's facts or the kind of visit. */
export type ItemCondition =
  | { fact: "facility"; facility: PackFacilityKey; present: boolean }
  | { fact: "sport"; sport: SportKey }
  | { fact: "visit_kind"; kind: VisitKind };

/**
 * The ten owner questions of OVERSIGHT-INSPECTION-IMPACT.md section 8 with the design lane's
 * recommended answer, each assumed and **to be confirmed by the owner**. The fixture and the pure
 * rules read these values; flipping an answer is changing one of them.
 */
export const INSPECTION_ASSUMPTIONS = {
  /** 1. Web `/inspector` follows the presence lock with `web_passkey` assurance, behind a flag: the flag's default. */
  webInspectorFollowsLock: true,
  /** 1. The presence lock itself (the flag): off until the owner turns it on, per authority in `VisitRules`. */
  presenceLockDefault: false,
  /** 2. Offline start: a batch of single-use challenges travels with the pack (`VisitPack.challenges`). */
  offlineStart: "pre_issued_challenges",
  /** 2. How many single-use challenges a pack carries, per purpose (CTO 26 Nov: at most five of each). */
  preIssuedChallenges: { start: 5, evidence: 5, close: 2 },
  /** 3. Severity comes from the pack; the inspector may only raise it. */
  severity: "raise_only",
  /** 4. An immediate measure from an incident: taken by the duty officer, for a fixed time, with a second person within 24 hours (the defaults of the settings `immediateMeasureHours` and `immediateMeasureSecondPersonHours`). */
  immediateMeasure: { fixedHours: 4, secondPersonWithinHours: 24 },
  /** 5. A licensing officer decides "appears permanently closed": the capability that carries it. */
  closureDecidedBy: "decideClosures",
  /** 6. The licence code on site may change on the academy's own screen (a rotating display). */
  licenceCode: "rotating",
  /** 7. The kinds of visit (nine; a renewal and a first licence are separate, `thematic` stays). */
  visitKinds: VISIT_KINDS,
  /** 8. Review sampling of clean visits (a share in a hundred) and how often one inspector may go to one academy in a row. */
  reviewSamplePct: 10,
  maxVisitsPerInspectorInARow: 2,
  /** 8. The limit only warns the planner until this is turned on; then `planInspection` refuses (`too_many_in_a_row`). */
  inARowEnforced: false,
  /** 9. Hand-the-phone signing is the weakest form, flagged (assurance `hand_phone`). */
  handPhone: "weakest_flagged",
  /** 10. Time accounting kept this many months in detail; the inspector is told in words. */
  timeAccountingMonths: 12,
} as const;
