import type { AgeBand, IsoDateTime } from "../../contracts/common";
import type {
  ChecklistModuleRef,
  ChecklistPackRef,
  EvidenceRecord,
  ItemAnswer,
  SampleDraw,
  VisitAmendment,
} from "../../contracts/checklist-packs";
import type { ChecklistAnswer } from "../../contracts/field";
import type { Representative } from "../../contracts/handshake";
import type {
  AcademyPersonRole,
  BoundDevice,
  ChallengePurpose,
  DevicePlace,
  PlaceProposalState,
  ProofStamp,
  RebindRequest,
  VisitExceptionDecision,
  VisitExceptionKind,
} from "../../contracts/presence";
import type { MysteryState } from "../../contracts/mystery";
import type {
  ImmediateMeasure,
  IncidentAction,
  IncidentKind,
  IncidentPlace,
  InvolvedRole,
  PauseReason,
  VisitEventKind,
  VisitReviewDecision,
  VisitRules,
} from "../../contracts/visit-mode";
import {
  INSPECTION_ASSUMPTIONS,
  type AcademyFacts,
  type VisitKind,
} from "../../contracts/visit-kinds";
import { PACK } from "./academies-data";
import type { OfficialKey } from "./base";

/*
 * What the demo remembers of the inspection spine (OVERSIGHT-INSPECTION-IMPACT.md wave 1), as ONE field
 * of the fixture's state (`spine`): the packs visits pinned, typed answers and their history, the proof
 * of presence (challenges, stamps, bound devices), visit mode (events, pauses), the exceptions inbox,
 * handshakes, incidents, mystery visits, reviews and the authority's rules for visits. Like `ops`, it
 * is whole in the fresh state and "Reset demo data" clears all of it.
 *
 * Nothing here is a secret that matters (a demo seed and a code are made to be shown), a name or a
 * child: a refused entry keeps a role and an optional name as given (an adult's), an incident keeps
 * kinds, roles and an age band, a bound device a key id and a name.
 */

/** The pack a visit pinned: the snapshot's ref and the item keys it holds, in order. */
export interface StoredPackPin {
  kind: VisitKind;
  ref: ChecklistPackRef;
  /** The ref the system proposed, before a supervisor's changes. */
  proposedRef: ChecklistPackRef;
  itemKeys: string[];
  facts: AcademyFacts;
  /** The supervisor's changes with who and why. */
  changes: ChecklistModuleRef[];
  pinnedAt: IsoDateTime;
}

export interface StoredAnswerChange {
  at: IsoDateTime;
  seq: number;
  value: ItemAnswer;
  outcome: ChecklistAnswer | null;
  note?: string;
  evidenceFileIds: string[];
}

export interface StoredEvent {
  seq: number;
  at: IsoDateTime;
  receivedAt: IsoDateTime;
  kind: VisitEventKind;
  ref?: string;
  device: string;
}

export interface StoredHandshakeSummary {
  start: "not_started" | "confirmed" | "skipped" | "refused";
  close: "not_started" | "confirmed" | "skipped" | "refused";
  startAt?: IsoDateTime;
  endAt?: IsoDateTime;
}

export interface StoredSpineVisit {
  /** The visit was answered through the typed call: it closes against its whole pinned pack. */
  typed?: boolean;
  /** Answers by item key, each with the changes made to it (the last one stands). */
  answers: Record<string, { changes: StoredAnswerChange[] }>;
  evidence: EvidenceRecord[];
  samples: Record<string, SampleDraw>;
  events: StoredEvent[];
  stamps: ProofStamp[];
  pauses: {
    from: IsoDateTime;
    to?: IsoDateTime;
    reason: PauseReason;
    fromMs: number;
    toMs?: number;
  }[];
  /** A code of the academy's rotating display was confirmed for this visit. */
  placeCodeAt?: IsoDateTime;
  codeAttempts: number;
  /**
   * The supervisor's code for the START of this visit only: kept as a hash, five wrong tries lock it,
   * and the first start stamp it passes consumes it (it never works for evidence or close stamps).
   */
  supervisorCode?: {
    hash: string;
    expiresAtMs: number;
    used: boolean;
    attempts: number;
    exceptionId: string;
  };
  startStampId?: string;
  closeStampId?: string;
  amendments: VisitAmendment[];
  reassignedAt?: IsoDateTime;
  handshake: StoredHandshakeSummary;
  /** The academy's receipt, from its own screen. */
  receipt?: {
    state: "received" | "declined" | "refused";
    at: IsoDateTime;
    representative?: Representative;
    assurance: "native_attested" | "web_passkey" | "passcode" | "hand_phone";
  };
  /** The visit is stopped (a request for help, an unsafe place). */
  stoppedReason?: string;
  /** What the close said beyond the older record: the receipt, who stood for the academy, the integrity line. */
  closure?: {
    receipt: "received" | "declined" | "refused";
    representative?: Representative;
    assurance: "native_attested" | "web_passkey" | "passcode" | "hand_phone";
    integrity?: { offered: "none" | "declared"; declaration?: string };
    closeStampId?: string;
    closedAtIso: IsoDateTime;
  };
}

export interface StoredChallenge {
  id: string;
  official: OfficialKey;
  purpose: ChallengePurpose;
  inspectionId: string;
  /** The string the device signs. */
  challenge: string;
  expiresAtMs: number;
  usedAt?: IsoDateTime;
}

export interface StoredDevice {
  id: string;
  official: OfficialKey;
  name: string;
  kind: BoundDevice["kind"];
  platform: BoundDevice["platform"];
  state: BoundDevice["state"];
  boundAt: IsoDateTime;
  lastUsedAt?: IsoDateTime;
  attestation: BoundDevice["attestation"];
  /** The id of the key; the key itself is never in the demo. */
  publicKeyId: string;
}

export interface StoredBinding {
  id: string;
  official: OfficialKey;
  name: string;
  kind: BoundDevice["kind"];
  platform: BoundDevice["platform"];
  challenge: string;
  expiresAtMs: number;
  done?: boolean;
}

export interface StoredRebind {
  id: string;
  deviceId: string;
  official: OfficialKey;
  reason: RebindRequest["reason"];
  state: RebindRequest["state"];
  requestedAt: IsoDateTime;
  decidedBy?: OfficialKey;
  decidedAt?: IsoDateTime;
}

export interface StoredException {
  id: string;
  kind: VisitExceptionKind;
  inspectionId: string;
  inspector: OfficialKey;
  at: IsoDateTime;
  state: "open" | "decided";
  decision?: VisitExceptionDecision | "accept" | "reject" | "approve";
  decidedBy?: OfficialKey;
  decidedAt?: IsoDateTime;
  /** The reason the decider gave, kept with the decision. */
  decisionReason?: string;
  /** Who raised it, when that matters (the one who starts a measure is not the one who confirms it). */
  raisedBy?: OfficialKey;
  detail?: {
    distanceM?: number;
    refusedByRole?: AcademyPersonRole;
    attempts?: number;
    measureEndsAt?: IsoDateTime;
    secondPersonDueBy?: IsoDateTime;
    /** `start_approval`: why the inspector asks. */
    reason?: string;
    /** `help_requested`: where the inspector was, when they shared it. */
    place?: DevicePlace;
  };
  /** An immediate measure's own steps. */
  measure?: ImmediateMeasure & { startedBy?: OfficialKey; confirmedBy?: OfficialKey };
  proposalId?: string;
}

export interface StoredProposal {
  id: string;
  inspectionId: string;
  state: PlaceProposalState;
  place: DevicePlace;
  distanceM: number;
  signFileId: string;
  proposedAt: IsoDateTime;
  decidedBy?: OfficialKey;
  decidedAt?: IsoDateTime;
  exceptionId: string;
}

export interface StoredHandshake {
  id: string;
  inspectionId: string;
  phase: "start" | "close" | "reveal";
  seed: string;
  publicToken: string;
  official: OfficialKey;
  createdMs: number;
  expiresMs: number;
  state: "open" | "confirmed" | "refused";
  representative?: Representative;
  decidedAt?: IsoDateTime;
  /** The public page's one-time code was asked for: the attempts made with it. */
  otp?: { asked: number; attempts: number; lastMs?: number };
}

export interface StoredIncident {
  id: string;
  inspectionId: string;
  kind: IncidentKind;
  official: OfficialKey;
  /** The device's time, never later than `receivedAt`. */
  at: IsoDateTime;
  /** The server's time when the report arrived. */
  receivedAt: IsoDateTime;
  actionTaken: IncidentAction[];
  involved: InvolvedRole[];
  ageBand?: AgeBand;
  groupKey?: string;
  /** Absent for a worry about a child: the fact and the time are all that is kept. */
  where?: IncidentPlace;
  note?: string;
  statutoryReport?: { by: OfficialKey; at: IsoDateTime };
  exceptionId?: string;
}

export interface StoredMystery {
  id: string;
  academy: string;
  branch: number;
  scenarioKey: string;
  window: { from: IsoDateTime; to: IsoDateTime };
  inspector: OfficialKey;
  plannedBy: OfficialKey;
  plannedAt: IsoDateTime;
  stampedAt?: IsoDateTime;
  leftAt?: IsoDateTime;
  extraMinutes: number;
  /** Each grant of more time, with the reason given and who gave it. */
  extensions?: { minutes: number; reason: string; by: OfficialKey; at: IsoDateTime }[];
  submittedAt?: IsoDateTime;
  answers: Record<string, ItemAnswer>;
  findings: number;
  revealedAt?: IsoDateTime;
  /** The window closed before the checklist was answered. */
  state?: MysteryState;
  stamps: ProofStamp[];
}

export interface StoredReviewDecision {
  decision: VisitReviewDecision;
  by: OfficialKey;
  at: IsoDateTime;
  reason?: string;
}

/** The authority's rules for visits, as saved; what is not here is the recommendation (`DEFAULT_RULES`). */
export type StoredRules = Pick<
  VisitRules,
  | "presenceLock"
  | "placeMarginMeters"
  | "attemptsBeforeNotice"
  | "reviewSamplePct"
  | "mysteryRevealDays"
  | "maxVisitsPerInspectorInARow"
  | "reportDays"
  | "licenceCodeValidMinutes"
  | "mysteryExtensionMaxMinutes"
  | "foreignUnsentMaxDays"
  | "immediateMeasureHours"
  | "immediateMeasureSecondPersonHours"
  | "supervisorCodeMinutes"
  | "codeAttempts"
  | "pressWindowHours"
  | "presenceChallengeMinutes"
  | "deviceBindingMinutes"
>;

/** The design lane's recommended values (assumed, to be confirmed by the owner). */
export const DEFAULT_RULES: StoredRules & { mysteryChecklistMinutes: number } = {
  presenceLock: INSPECTION_ASSUMPTIONS.presenceLockDefault ? "on" : "off",
  placeMarginMeters: 150,
  attemptsBeforeNotice: 3,
  reviewSamplePct: INSPECTION_ASSUMPTIONS.reviewSamplePct,
  mysteryRevealDays: 14,
  maxVisitsPerInspectorInARow: INSPECTION_ASSUMPTIONS.maxVisitsPerInspectorInARow,
  reportDays: 5,
  licenceCodeValidMinutes: 30,
  mysteryExtensionMaxMinutes: 120,
  foreignUnsentMaxDays: 14,
  immediateMeasureHours: INSPECTION_ASSUMPTIONS.immediateMeasure.fixedHours,
  immediateMeasureSecondPersonHours:
    INSPECTION_ASSUMPTIONS.immediateMeasure.secondPersonWithinHours,
  supervisorCodeMinutes: 15,
  codeAttempts: 5,
  pressWindowHours: 24,
  presenceChallengeMinutes: 5,
  deviceBindingMinutes: 10,
  mysteryChecklistMinutes: 30,
};

export interface SpineState {
  rules: Partial<StoredRules>;
  packs: Record<string, StoredPackPin>;
  visits: Record<string, StoredSpineVisit>;
  devices: StoredDevice[];
  bindings: Record<string, StoredBinding>;
  rebinds: StoredRebind[];
  challenges: Record<string, StoredChallenge>;
  exceptions: StoredException[];
  proposals: Record<string, StoredProposal>;
  /** Attempted visits counted for each academy (by academy key). */
  attempts: Record<string, number>;
  handshakes: Record<string, StoredHandshake>;
  incidents: StoredIncident[];
  mystery: StoredMystery[];
  reviews: Record<string, StoredReviewDecision>;
  /** Visits moved to another day or time, by visit id. */
  rescheduled: Record<string, { date: string; time: string }>;
  /** Counters of the ids this state has made. */
  counters: Record<string, number>;
}

/** A phone and a browser bound to each sample inspector, as if they had been bound on their first day. */
const seedDevices = (): StoredDevice[] =>
  (["inspector_b", "inspector_c"] as const).flatMap((official) => [
    {
      id: `dev_${official}_phone`,
      official,
      name: "iPhone",
      kind: "native" as const,
      platform: "ios" as const,
      state: "active" as const,
      boundAt: "2026-10-02T09:00:00+04:00",
      attestation: "ok" as const,
      publicKeyId: `key_${official}_phone`,
    },
    {
      id: `dev_${official}_browser`,
      official,
      name: "This browser",
      kind: "web" as const,
      platform: "web" as const,
      state: "active" as const,
      boundAt: "2026-10-02T09:05:00+04:00",
      attestation: "not_applicable" as const,
      publicKeyId: `key_${official}_browser`,
    },
  ]);

export const freshSpineState = (): SpineState => ({
  rules: {},
  packs: {},
  visits: {},
  devices: seedDevices(),
  bindings: {},
  rebinds: [],
  challenges: {},
  exceptions: [],
  proposals: {},
  attempts: {},
  handshakes: {},
  incidents: [],
  mystery: [],
  reviews: {},
  rescheduled: {},
  counters: {},
});

/** The standards pack version the packs test (shown beside a pack). */
export const STANDARDS_PACK_VERSION = PACK.version;

/** The next number of a counter, kept in the state so ids are the same in every run. */
export function nextCount(spine: SpineState, name: string): number {
  const n = (spine.counters[name] ?? 0) + 1;
  spine.counters = { ...spine.counters, [name]: n };
  return n;
}

/** The spine's record of a visit, made when first needed. */
export function spineVisit(spine: SpineState, inspectionId: string): StoredSpineVisit {
  return (spine.visits[inspectionId] ??= {
    answers: {},
    evidence: [],
    samples: {},
    events: [],
    stamps: [],
    pauses: [],
    codeAttempts: 0,
    amendments: [],
    handshake: { start: "not_started", close: "not_started" },
  });
}
