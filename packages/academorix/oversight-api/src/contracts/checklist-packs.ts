import type {
  AcademyRef,
  FindingSeverity,
  Idempotent,
  IsoDate,
  IsoDateTime,
  LngLat,
  LocalizedText,
  OfficialRef,
  SportKey,
  TextRef,
} from "./common";
import type { ChecklistAnswer, ChecklistSectionKey, SeverityRule } from "./field";
import type { StampKind, StampRef } from "./presence";
import type {
  AcademyFacts,
  ChecklistKind,
  ItemCondition,
  NoticeRule,
  PackFacilityKey,
  VisitKind,
} from "./visit-kinds";

/*
 * INSPECTIONS domain, checklist packs and the answers that fill them (OVERSIGHT-INSPECTION-IMPACT.md
 * sections 2, 3.1 to 3.4 and INSPECTION-END-TO-END.md sections 2, 3 and 6).
 *
 * - A **checklist pack** is assembled from **modules** (core, by sport, by facility, by kind of
 *   visit). Publishing freezes a version; a visit pins the assembled snapshot (`ChecklistPackRef`,
 *   a content hash and an id) at plan time and keeps it for ever. Nothing re-scores a past visit.
 *   Not the standards pack (`contracts/standards.ts`): each item names the standard it tests.
 * - The authoring of packs (drafts, four-eyes publication) is the platform forms engine's (asks A1
 *   to A8); this contract only **reads** packs and references the engine's form versions
 *   (`formVersions`). The fixture simulates the engine with the same shapes, so the swap is the
 *   adapter's.
 * - An answer is typed (`ItemAnswer`) and always has a derived **outcome** (`ChecklistAnswer`), so
 *   scoring, findings and the four-valued screens keep working. The server derives the outcome
 *   from the item's own rules; the device runs the same pure rules (`@academorix/oversight-api/checklist`).
 * - Nothing about a child is an answer: a count is of adults or equipment (`CountSubject`), a
 *   sample is of adults' files or equipment checks (`SampleSource`), a picture is of a place.
 */

export const ITEM_ANSWER_TYPES = [
  "outcome",
  "yes_no",
  "choice",
  "multi_choice",
  "number",
  "text",
  "note",
  "date",
  "photo",
  "video",
  "voice",
  "count",
  "stopwatch",
  "sample",
  "on_file",
  "scan",
  "signature",
] as const;
export type ItemAnswerType = (typeof ITEM_ANSWER_TYPES)[number];

/** A file kept as evidence: the uploaded file and the fingerprint the device took of it. */
export interface EvidenceRef {
  fileId: string;
  sha256: string;
}

export type EvidenceType = "photo" | "video" | "voice";

/** When an item needs evidence, and of what kinds. */
export interface EvidenceRule {
  when: "never" | "always" | "when_not_met";
  types: readonly EvidenceType[];
  /** The most files the item holds. */
  max: number;
}

/** What a count counts. Never children: a count of children is a `Count`, suppressed by the server. */
export type CountSubject = "coaches" | "first_aiders" | "equipment" | "exits" | "adults_on_duty";

/** What a sample is drawn from. Adults' files and equipment checks only. */
export type SampleSource = "staff_files" | "equipment_checks" | "session_registers";

export interface ItemOption {
  id: string;
  label: LocalizedText;
  /** The choice counts as "not met" by itself. */
  countsAsNotMet?: boolean;
}

export interface ItemRange {
  min?: number;
  max?: number;
  unit: string;
}

/** The register's reading of a scanned code (the server re-reads it, the device's claim is ignored). */
export type ScanReading = "valid" | "expired" | "revoked" | "unknown";

/**
 * An answer, by type. `outcome` is the classic four; every other type derives its outcome from
 * the item's rules (`@academorix/oversight-api/checklist`). `signature` is the academy's own, on its
 * screen (`signReceived`), never sent by the inspector.
 */
export type ItemAnswer =
  | { kind: "outcome"; answer: ChecklistAnswer; reason?: string }
  | { kind: "yes_no"; yes: boolean }
  | { kind: "choice"; optionId: string }
  | { kind: "multi_choice"; optionIds: readonly string[] }
  | { kind: "number"; n: number; unit: string }
  | { kind: "text"; text: string }
  | { kind: "note"; text: string }
  | { kind: "date"; date: IsoDate }
  | { kind: "photo"; evidence: readonly EvidenceRef[] }
  | { kind: "video"; evidence: readonly EvidenceRef[] }
  | { kind: "voice"; evidence: readonly EvidenceRef[]; anotherAdultAgreed?: boolean }
  | { kind: "count"; n: number }
  | { kind: "stopwatch"; ms: number; laps: readonly number[] }
  | {
      kind: "sample";
      sampleId: string;
      checks: readonly { ref: string; outcome: ChecklistAnswer }[];
    }
  | { kind: "on_file"; state: "confirmed" | "disputed"; reason?: string }
  | { kind: "scan"; code: string }
  | { kind: "signature"; received: boolean };

/** One question of a pack. The wording is data in every language of the authority (ask A10 for the keys). */
export interface ChecklistPackItem {
  /** Stable within a pack; the answer is keyed `(packVersionId, key)`. */
  key: string;
  moduleKey: string;
  section: Exclude<ChecklistSectionKey, "open_findings">;
  /** The wording as data, one entry per language the authority keeps. */
  text?: LocalizedText;
  /** The sample world's wording is a key of the app's catalogue (`oversight.field.item.<key>`). */
  textKey?: string;
  guidance?: LocalizedText;
  /** A key of the standards pack the item tests (`OVERSIGHT_TEXT_KEYS.standard`). */
  standardKey: string;
  clause?: string;
  type: ItemAnswerType;
  options?: readonly ItemOption[];
  /** `yes_no`: the answer that counts as "not met" (`no` unless the question is asked the other way round). */
  notMetWhen?: "yes" | "no";
  range?: ItemRange;
  /** `date`: a date in the past counts as "not met". */
  pastDateIsNotMet?: boolean;
  countOf?: CountSubject;
  /** `stopwatch`: a time over this many milliseconds counts as "not met". */
  maxMs?: number;
  sample?: { source: SampleSource; size: number };
  evidence: EvidenceRule;
  /** What a "not met" gives: the severity and the academy's time to reply, from the pack. */
  severity: FindingSeverity;
  replyDays?: number;
  replyHours?: number;
  /** A gate of the scorecard. */
  gate: boolean;
  /** The pillar of the standards pack (the first part of `standardKey`). */
  pillar: string;
  /** Its weight inside the pillar. */
  weight: number;
  /** Answered from records on file before the visit: the inspector confirms or disputes it. */
  onFile: boolean;
  /** The data key the fact is read from, for an item that is on file. */
  onFileKey?: string;
  /** The item is asked only when the condition holds. */
  condition?: ItemCondition;
}

export type ModuleSource = "core" | "sport" | "facility" | "kind";

/** A module: items written once, put into every pack that needs them. */
export interface ChecklistModule {
  /** `core`, `sport:football`, `facility:pool`, `kind:follow_up`. */
  key: string;
  version: number;
  source: ModuleSource;
  title: LocalizedText;
  sport?: SportKey;
  facility?: PackFacilityKey;
  visitKind?: VisitKind;
  /** The module is in a pack only when this holds of the academy and the visit. */
  appliesWhen?: ItemCondition;
  publishedOn: IsoDate;
  /** The key the module is held under in the platform's forms engine. */
  formKey: string;
  items: readonly ChecklistPackItem[];
}

export interface ChecklistModuleRef {
  moduleKey: string;
  version: number;
  /** An official's id: who added the module to this visit's pack (a supervisor's change). */
  addedBy?: string;
  removedBy?: string;
  /** The supervisor's reason for the change. */
  reason?: string;
}

export interface ChecklistFormVersion {
  formKey: string;
  version: number;
}

/**
 * What a visit pins: the assembled snapshot. `packVersionId` and `contentHash` come from the
 * modules' versions and the supervisor's changes, so the same pack always has the same ones.
 */
export interface ChecklistPackRef {
  packId: string;
  packVersionId: string;
  contentHash: string;
  modules: readonly ChecklistModuleRef[];
  formVersions: readonly ChecklistFormVersion[];
  /** The version of the base pack of the visit's kind that the snapshot was assembled from (what a screen calls "pack version 3"). */
  version?: number;
}

/** A module of a base pack, and when it applies. */
export interface PackModuleSlot extends ChecklistModuleRef {
  source: ModuleSource;
  appliesWhen?: ItemCondition;
  /** A supervisor may take it out of a visit's pack (with a reason). */
  removable: boolean;
}

export interface ChecklistPackSummary {
  packId: string;
  kind: ChecklistKind;
  /** The kind of visit whose pack this is; `null` for a mystery scenario. */
  visitKind: VisitKind | null;
  title: LocalizedText;
  version: number;
  status: "published" | "superseded";
  publishedOn: IsoDate;
  supersededOn?: IsoDate;
  /** Items when every module applies. */
  counts: { items: number; onFile: number; onSite: number };
  modules: readonly PackModuleSlot[];
  /** The version of the standards pack the items test. */
  standardsPackVersion: string;
}

export interface ChecklistPack extends ChecklistPackSummary {
  /** Every version of the pack, newest first. */
  versions: readonly {
    version: number;
    status: "published" | "superseded";
    publishedOn: IsoDate;
  }[];
  items: readonly ChecklistPackItem[];
  severityRules: readonly SeverityRule[];
  contentHash: string;
}

export interface ListChecklistPacksQuery {
  kind?: ChecklistKind;
}

export interface GetChecklistPackQuery {
  packId: string;
  /** Absent: the version in force. */
  version?: number;
}

export interface ListChecklistModulesQuery {
  /** A source of modules: `core`, `sport`, `facility` or `kind`. */
  source?: ModuleSource;
}

export interface ChecklistDiffItem {
  key: string;
  moduleKey: string;
}

export type ChecklistDiffField =
  | "text"
  | "type"
  | "standard"
  | "severity"
  | "reply"
  | "evidence"
  | "gate"
  | "weight"
  | "condition";

export interface ChecklistDiff {
  packId: string;
  from: number;
  to: number;
  added: readonly ChecklistDiffItem[];
  removed: readonly ChecklistDiffItem[];
  changed: readonly { key: string; moduleKey: string; fields: readonly ChecklistDiffField[] }[];
  modules: readonly { moduleKey: string; from: number | null; to: number | null }[];
  /** A visit keeps the version it started with: a past visit is never re-scored. */
  pastVisitsRescored: false;
}

export interface GetChecklistDiffQuery {
  packId: string;
  from: number;
  to: number;
}

/** A supervisor's change to a visit's pack: a module added or removed, with the reason. */
export interface ModuleChange {
  moduleKey: string;
  /** 10 to 500 characters; never a person. */
  reason: string;
}

export interface ModuleChanges {
  add?: readonly ModuleChange[];
  remove?: readonly ModuleChange[];
}

export interface ProposedModule {
  key: string;
  version: number;
  source: ModuleSource;
  title: LocalizedText;
  /** Why the system proposes it (`OVERSIGHT_TEXT_KEYS.packModuleWhy`). */
  why: TextRef;
  /** A supervisor may remove it (with a reason). */
  removable: boolean;
  items: number;
}

export interface VisitPackProposalQuery {
  academyId: string;
  branchId: string;
  kind: VisitKind;
  /**
   * The day of the visit. The version of the kind's pack in force on that day is the one proposed, and
   * the visit keeps it for ever (a later version never changes it). Absent: today.
   */
  date?: IsoDate;
  /** Modules to preview adding or removing (no reason needed for a preview). */
  addModules?: readonly string[];
  removeModules?: readonly string[];
}

/** The version of the kind's base pack a proposal was made from, and what decides it: the day of the visit. */
export interface ProposedPackVersion {
  packId: string;
  title: LocalizedText;
  version: number;
  publishedOn: IsoDate;
  /** The day the version was chosen for (the query's `date`, or today). */
  inForceOn: IsoDate;
  /** A newer version the day is before: it exists, the visit does not take it. */
  newer?: { version: number; publishedOn: IsoDate };
}

export interface VisitPackProposal {
  academy: AcademyRef;
  kind: VisitKind;
  /** The version of the kind's pack the proposal rests on. */
  packVersion: ProposedPackVersion;
  /** Announced or not, as the kind's rule says. */
  notice: NoticeRule;
  packRef: ChecklistPackRef;
  /** The facts the proposal rests on. */
  facts: AcademyFacts;
  modules: readonly ProposedModule[];
  /** Modules the supervisor could still add. */
  addable: readonly { key: string; title: LocalizedText; source: ModuleSource }[];
  items: readonly ChecklistPackItem[];
  onFile: number;
  onSite: number;
  /** A follow-up re-checks this many open findings besides the items above. */
  rechecks: number;
  /** How long the pack takes, in minutes, from the usual time of its items. */
  estMinutes: number;
}

/** What the device needs to check a place offline: the outline, the margin, and what the place is. */
export type PlaceKind = "fixed" | "session" | "appointment";

export interface VisitPlace {
  kind: PlaceKind;
  at: LngLat;
  /** The branch's outline, a ring of positions. */
  outline: readonly LngLat[];
  /** Metres beyond the outline that still count as at the place. */
  marginM: number;
  label: LocalizedText;
}

/**
 * A single-use challenge issued with the pack, for a stamp with no signal (owner question 2, assumed): one batch per
 * purpose, so a start, a piece of evidence and the close can each be stamped offline (CTO 26 Nov: at most five per
 * purpose). A challenge of one purpose never signs another purpose's stamp.
 */
export interface PreIssuedChallenge {
  challengeId: string;
  challenge: string;
  /** The kind of stamp it may sign. */
  purpose: StampKind;
  expiresAt: IsoDateTime;
}

export interface VisitPackItem extends ChecklistPackItem {
  /** A follow-up's item that re-checks an open finding. */
  recheckOf?: { correctiveActionId: string; severity: FindingSeverity; raisedOn: IsoDate };
}

/** What a fact on file stands at, for the item that rests on it. Adults and documents only. */
export interface OnFileFact {
  itemKey: string;
  checkedOn: IsoDate;
  state: "in_date" | "expiring" | "missing";
}

/** The visit's frozen pack as the phone downloads it, so the whole visit works with no signal. */
export interface VisitPack {
  inspectionId: string;
  kind: VisitKind;
  packRef: ChecklistPackRef;
  items: readonly VisitPackItem[];
  onFile: readonly OnFileFact[];
  place: VisitPlace;
  challenges: readonly PreIssuedChallenge[];
  /** Changes when the pack or the facts do; the phone sends it back to ask only for a change. */
  etag: string;
  pinnedAt: IsoDateTime;
}

export interface DrawSampleInput extends Idempotent {
  inspectionId: string;
  itemKey: string;
}

/** The sample the server picked, so it cannot be chosen to look good. A ref is a masked reference of an adult's file. */
export interface SampleDraw {
  sampleId: string;
  itemKey: string;
  source: SampleSource;
  refs: readonly string[];
  drawnAt: IsoDateTime;
}

export interface SubmitItemAnswerInput extends Idempotent {
  inspectionId: string;
  itemKey: string;
  /** The pack snapshot the visit pinned; another is `failed_precondition` `pack_version_mismatch`. */
  packVersionId: string;
  value: ItemAnswer;
  /** The inspector's own note, 1 to 2000 characters; never a child's name. */
  note?: string;
  /** Uploaded evidence (purpose `visit_photo`) for an answer that is not itself a picture. */
  evidenceFileIds?: readonly string[];
  /** The device's own sequence number: a repeat of one already applied answers `duplicate`. */
  seq: number;
  capturedAt: IsoDateTime;
}

export interface FindingProposal {
  itemKey: string;
  /** From the pack; the inspector may only raise it. */
  severity: FindingSeverity;
  replyDays?: number;
  replyHours?: number;
  standardKey: string;
}

export interface AnswerResult {
  status: "accepted" | "duplicate" | "rejected";
  /** Why a `rejected` answer was not applied: a newer answer of the item was already stored. */
  reason?: "older_than_stored";
  itemKey: string;
  seq: number;
  /** The derived outcome; `null` for a note or a text that has none. */
  outcome: ChecklistAnswer | null;
  /** The pack asks for evidence this answer does not have yet. Closing is blocked until it arrives. */
  evidenceMissing?: boolean;
  /** A "not met" proposes a finding with the pack's severity and reply time. */
  findingProposed?: FindingProposal;
  /** For a `scan`: what the register says about the code. */
  register?: ScanReading;
  /** How many times this item's answer has changed (each change is kept). */
  changes: number;
}

export interface AttachEvidenceInput extends Idempotent {
  inspectionId: string;
  itemKey?: string;
  fileId: string;
  sha256: string;
  capturedAt: IsoDateTime;
  /** The stamp taken with the picture (`stampVisit` kind `evidence`). */
  stamp?: StampRef;
  /** The picture came from the gallery, not the camera: flagged for review. */
  fromGallery?: boolean;
}

export interface EvidenceRecord {
  evidenceId: string;
  inspectionId: string;
  itemKey?: string;
  fileId: string;
  sha256: string;
  capturedAt: IsoDateTime;
  serverReceivedAt: IsoDateTime;
  stampId?: string;
  fromGallery: boolean;
}

export type CloseMissingKind =
  | "unanswered"
  | "evidence_missing"
  | "reason_missing"
  | "finding_missing";

export interface CloseMissing {
  itemKey: string;
  kind: CloseMissingKind;
}

/** What blocks the close and what the academy will be shown. */
export interface VisitClosePreview {
  inspectionId: string;
  canClose: boolean;
  missing: readonly CloseMissing[];
  totals: { items: number; answered: number };
  outcomes: Record<ChecklistAnswer, number>;
  findings: number;
  /** The close asks for the inspector's integrity line. */
  integrityRequired: boolean;
  handshake: "not_started" | "confirmed" | "skipped" | "refused";
}

export interface AmendVisitInput extends Idempotent {
  inspectionId: string;
  itemKey: string;
  newValue: ItemAnswer;
  /** 10 to 500 characters; never a person. */
  reason: string;
}

export interface VisitAmendment {
  id: string;
  inspectionId: string;
  itemKey: string;
  by: OfficialRef;
  at: IsoDateTime;
  reason: string;
  from: ChecklistAnswer | null;
  to: ChecklistAnswer | null;
}

export interface ChecklistPacksApi {
  /** Packs in force and their history. */
  listChecklistPacks(query?: ListChecklistPacksQuery): Promise<readonly ChecklistPackSummary[]>;
  /** A pack with its items, answer types, evidence rules and standard links. `not_found` for an unknown pack or version. */
  getChecklistPack(query: GetChecklistPackQuery): Promise<ChecklistPack>;
  /** The modules packs are assembled from. */
  listChecklistModules(query?: ListChecklistModulesQuery): Promise<readonly ChecklistModule[]>;
  /** What changes between two versions of a pack. A past visit is never re-scored. */
  getChecklistDiff(query: GetChecklistDiffQuery): Promise<ChecklistDiff>;
  /**
   * The pack the system proposes for an academy's branch and a kind of visit, from the academy's own
   * facts. Needs `can.planInspections`. `invalid_argument` for a kind a supervisor cannot plan here
   * (`mystery`: use `planMysteryVisit`).
   */
  getVisitPackProposal(query: VisitPackProposalQuery): Promise<VisitPackProposal>;
  /** The visit's frozen pack, as the phone downloads it. The visit's own inspector or a reviewer. */
  getVisitPack(query: { inspectionId: string }): Promise<VisitPack>;
  /** The server picks the sample of an item (adults' files only); asking again answers the same draw. */
  drawSample(input: DrawSampleInput): Promise<SampleDraw>;
  /**
   * Answers an item by its type. The outcome is derived from the item's rules and every change is
   * kept. `failed_precondition` with reason `not_started`, `visit_closed`, `visit_paused`,
   * `pack_version_mismatch` or `evidence_required`; `invalid_argument` at `value` for an answer the
   * item's type does not take.
   */
  submitItemAnswer(input: SubmitItemAnswerInput): Promise<AnswerResult>;
  /** Puts a file on the visit's record as evidence, with the time and the stamp taken with it. */
  attachEvidence(input: AttachEvidenceInput): Promise<EvidenceRecord>;
  /** What is missing before the visit can close. */
  getVisitClosePreview(query: { inspectionId: string }): Promise<VisitClosePreview>;
  /**
   * After the close nothing is edited: a correction is an amendment with its reason and author.
   * `failed_precondition` `not_closed`. Asks for a step-up (`approval`).
   */
  amendVisit(input: AmendVisitInput): Promise<VisitAmendment>;
}
