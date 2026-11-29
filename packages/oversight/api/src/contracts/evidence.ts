import type { StandardKey, StandardSource } from "./academies";
import type {
  AcademyRef,
  Idempotent,
  Revisioned,
  IsoDate,
  IsoDateTime,
  LocalizedText,
  OfficialRef,
  Page,
  PageQuery,
  ReportsThrough,
  TextRef,
} from "./common";
import type { PillarScore } from "./entities";

/*
 * EVIDENCE domain (design canvas, boards CcEvidenceQueue and CcEvidenceReview): what academies
 * sent for the authority's standards, waiting for a decision, and the review of one item.
 *
 * Level B. An item is about an academy and its adults, never a child: evidence that names a
 * child is returned unread (`returnEvidenceUnread`) and taken out of the authority's store. A
 * document is never part of a read: it opens only through `openEvidenceDocument`, a signed link
 * that lasts a few minutes, and every opening is recorded in the academy's log and the
 * official's. Download is off.
 *
 * Reviews need `can.reviewEvidence`; an item outside the caller's reach is `not_found`. An
 * escalated item is decided by an official with `can.resolveEscalatedEvidence`.
 */

type PillarKey = PillarScore["key"];

export type EvidenceTab = "waiting" | "escalated" | "decided";

export type EvidenceDecision = "approve" | "ask_again" | "reject" | "escalate";

export type EvidenceStatus =
  | "waiting"
  | "escalated"
  | "approved"
  | "asked_again"
  | "rejected"
  | "returned_unread";

export interface EvidenceRow {
  id: string;
  academy: AcademyRef;
  initials: string;
  officeId: string;
  standardKey: StandardKey;
  pillar: PillarKey;
  gate: boolean;
  /** What the item is, under the standard: a branch, an application, a renewal. */
  context?: TextRef;
  /** The branch the item is about, when it is about one. */
  branch?: LocalizedText;
  source: StandardSource;
  /** A safety standard: it goes first among items that wait the same time. */
  safety: boolean;
  /** The academy's own word: it counts half until verified. */
  selfDeclared: boolean;
  sentAt: IsoDateTime;
  /** Minutes it has waited, by the server's clock. */
  waitingMinutes: number;
  overTarget: boolean;
  /** `null` when anyone with the role may take it. */
  reviewer: OfficialRef | null;
  status: EvidenceStatus;
  decidedAt?: IsoDateTime;
  decidedBy?: OfficialRef;
  /** The caller may record a decision on it. */
  canReview: boolean;
}

export interface EvidenceQuery extends PageQuery {
  tab?: EvidenceTab;
  /** Words of an academy's name or a standard's key. */
  q?: string;
  /** An office id inside the caller's reach. */
  scope?: string;
  pillar?: PillarKey;
  source?: StandardSource;
  /** An official's id, or `unassigned`. */
  reviewer?: string;
}

/** One opening of a document by the caller. */
export interface EvidenceOpening {
  id: string;
  itemId: string;
  at: IsoDateTime;
  academy: AcademyRef;
  /** The document, as a catalogue key (`oversight.evidence.document.*`). */
  document: TextRef;
  note: TextRef;
  /** The signed link still works. */
  live: boolean;
}

export interface EvidenceList extends Page<EvidenceRow> {
  /**
   * The tabs' counts. They follow `q`, `scope`, `pillar`, `source` and `reviewer` (never `tab` or
   * the page): narrowed by any of them each count is the number of rows its tab lists; unnarrowed
   * the waiting count is the queue's own, which also counts items of academies the list cannot name.
   */
  counts: { waiting: number; escalated: number; decided: number };
  summary: {
    /** Items waiting inside reach: the figure of the rail's badge. */
    waiting: number;
    overTarget: number;
    /** The target for a decision, in days. */
    targetDays: number;
    escalated: number;
  };
  /** This week, inside reach. `reviewers` only for an official who sees the whole jurisdiction. */
  week: { decided: number; reviewers: number | null; onTimePct: number };
  /** The caller's own openings today, newest first. */
  openingsToday: readonly EvidenceOpening[];
  /** Officials who review evidence inside reach, for the filter. */
  reviewers: readonly OfficialRef[];
  /** The oldest waiting item the caller may review. */
  oldestId: string | null;
}

export type EvidenceValue =
  | { kind: "text"; text: TextRef }
  | { kind: "name"; name: LocalizedText }
  | { kind: "masked"; last4: string }
  | { kind: "reference"; ref: string }
  | { kind: "date"; date: IsoDate }
  | { kind: "instant"; at: IsoDateTime }
  | { kind: "period"; from: IsoDate; to: IsoDate }
  /** Integer minor units and the ISO 4217 code of the authority's profile. */
  | { kind: "money"; minor: number; currency: string };

/** A labelled line: what the academy entered, or a line of the document. */
export interface EvidenceField {
  /** `oversight.evidence.field.<key>`. */
  key: string;
  value: EvidenceValue;
}

export interface EvidenceItem extends EvidenceRow {
  /** Changes on every decision or return on this item. Send it back with `decideEvidence`. */
  revision: string;
  /** The document's name, as a catalogue key. */
  document: TextRef;
  file: { name: string; pages: number; sizeKb: number } | null;
  areaId: string;
  place?: LocalizedText;
  reportsThrough: ReportsThrough;
  weight: number;
  pillarWeight: number;
  /** The licence the item is for, when it is part of a renewal. */
  licence?: { number: string; validTo: IsoDate };
  entered: readonly EvidenceField[];
  /** What a reviewer checks the document against (`oversight.evidence.check.<key>`). */
  checks: readonly { key: string; detail?: EvidenceValue }[];
  /** Decisions the caller may record now. Empty when decided or not theirs. */
  decisions: readonly EvidenceDecision[];
  /** The decision on record, with the reason the academy sees. */
  decision?: {
    status: EvidenceStatus;
    at: IsoDateTime;
    by: OfficialRef;
    reason?: string;
  };
  /** The neighbours in the queue's order, for "skip to the next". */
  previous: { id: string; academy: AcademyRef } | null;
  next: { id: string; academy: AcademyRef } | null;
  can: { open: boolean; returnUnread: boolean };
}

/** An opened document: a signed link that stops working after `lastsSeconds`. */
export interface EvidenceDocumentView {
  openingId: string;
  openedAt: IsoDateTime;
  expiresAt: IsoDateTime;
  lastsSeconds: number;
  download: false;
  file: { name: string; pages: number; sizeKb: number };
  /**
   * The stored file behind the opening, for the opener only. The app asks `createDownload` for a
   * signed link with it (never cached, opened in a new tab, a new link per press) and shows
   * `page` meanwhile. Absent when the server keeps no file for the item.
   */
  fileId?: string;
  /** The first page as the document states it. The fixture has no file: a sample page. */
  page: {
    title: TextRef;
    issuer?: LocalizedText;
    fields: readonly EvidenceField[];
    note?: TextRef;
  };
}

export interface DecideEvidenceInput extends Idempotent, Revisioned {
  itemId: string;
  decision: EvidenceDecision;
  /** What the academy sees. Required to ask again or reject: 10 to 500 characters. */
  reason?: string;
  /** For reviewers only; the academy never sees it. Up to 500 characters. */
  note?: string;
}

/** Who reviews evidence, for an official who does not. */
export interface EvidenceAccess {
  canReview: boolean;
  reviewers: readonly OfficialRef[];
  /** Who gives the role. */
  grantedBy: readonly OfficialRef[];
}

export interface EvidenceApi {
  /** Any signed-in official: whether evidence reviews are theirs, and whose they are. */
  getEvidenceAccess(): Promise<EvidenceAccess>;
  listEvidence(query?: EvidenceQuery): Promise<EvidenceList>;
  getEvidenceItem(query: { itemId: string }): Promise<EvidenceItem>;
  /** Opens the document through a signed link and records the opening. */
  openEvidenceDocument(input: { itemId: string } & Idempotent): Promise<EvidenceDocumentView>;
  /**
   * Records a decision. It changes the academy's requirement and the queue. `invalid_argument`
   * without a reason where one is needed; `failed_precondition` (`already_decided`) once decided.
   */
  decideEvidence(input: DecideEvidenceInput): Promise<EvidenceItem>;
  /** The document names a child: closed at once, returned, taken out of the authority's store. */
  returnEvidenceUnread(input: { itemId: string } & Idempotent): Promise<EvidenceItem>;
}
