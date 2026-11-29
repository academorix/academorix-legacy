import type { PendingAction } from "./approvals";
import type { VisitPack } from "./checklist-packs";
import type {
  AcademyRef,
  ClockTime,
  Idempotent,
  IsoDate,
  IsoDateTime,
  Page,
  PageQuery,
} from "./common";
import type { RouteStop } from "./field";
import type { InspectionRow } from "./inspections";

/*
 * THE PHONE (Oversight mobile, M1 data layer; REMAINING-TASKS 21.6, ACA-1327). What the app on the
 * phone needs beyond the web app's calls: a delta of the records it keeps for working without a
 * signal, its push device, the official's day in one read and the approvals waiting for them,
 * soonest to expire first.
 *
 * - **Sync is a delta of records the caller already reads elsewhere.** `syncPull` answers the
 *   caller's visits (today's stops and the next ones), the packs of today's visits whose checklist
 *   the caller may open, and the approvals waiting for the caller's decision: the same shapes as
 *   `getInspectorHome`, `getVisitPack` and `listApprovals` (scope `mine`), cut the same way. Nothing
 *   another call would not answer to this caller is in it, and no record holds a child.
 * - **A cursor is opaque and the caller's own.** Absent: everything (the first pull, and after
 *   `reset`). A cursor the server no longer holds, or another official's, answers `reset: true` with
 *   everything: the phone forgets what it kept of these kinds and stores the answer. A cursor that
 *   is not a cursor at all is `invalid_argument` (field `sinceCursor`).
 * - **A push device is a token the server keeps and never answers.** The token travels in a body,
 *   never in a URL or a log, and no read carries it back; a push says what kind of thing changed and
 *   which reads it makes stale (the change feed's shape, `Change`), never a record or a name.
 * - Reads (no idempotency key) do not move the session's idle lifetime; the two device calls are
 *   writes and replay on their key.
 */

/** The kinds of record the phone keeps for working without a signal. */
export const SYNC_RECORD_KINDS = ["visit", "visit_pack", "approval"] as const;
export type SyncRecordKind = (typeof SYNC_RECORD_KINDS)[number];

/**
 * One of the caller's visits: its row, and its stop of the day for a visit of today (`null` for a
 * visit of a later day).
 */
export interface SyncVisit {
  row: InspectionRow;
  stop: RouteStop | null;
}

/**
 * A record to keep, with its `version`: the version changes when anything the record carries does,
 * so the phone can tell a record it holds from a newer one without reading it.
 */
export type SyncUpsert =
  | { kind: "visit"; id: string; version: string; visit: SyncVisit }
  | { kind: "visit_pack"; id: string; version: string; pack: VisitPack }
  | { kind: "approval"; id: string; version: string; approval: PendingAction };

/** A record the phone must forget: gone, closed, given to someone else or out of the window. */
export interface SyncRemoval {
  kind: SyncRecordKind;
  id: string;
}

export interface SyncPullQuery {
  /** The `cursor` of the last answer. Absent: everything (the first pull). */
  sinceCursor?: string;
  /** Records per answer, 1 to 200; the server's default is 100. Removals are not counted. */
  limit?: number;
}

export interface SyncPullAnswer {
  /** Send it back as `sinceCursor`. Opaque: never read or built. */
  cursor: string;
  /** Records new or changed since the cursor, at most `limit`, in a stable order (kind, then id). */
  upserts: readonly SyncUpsert[];
  /** Records to forget since the cursor. Every removal is in the first answer that follows a change. */
  removals: readonly SyncRemoval[];
  /** More upserts wait past `limit`: ask again at once with the new cursor. */
  hasMore: boolean;
  /**
   * The cursor was not one the server holds for this caller: the answer is everything, and the
   * phone forgets what it kept of these kinds before it stores it.
   */
  reset: boolean;
  /** The server's clock, for "kept as of". */
  serverNow: IsoDateTime;
  /** Seconds before asking again when nothing more waits. */
  retryAfterSeconds: number;
}

export const PUSH_PLATFORMS = ["ios", "android"] as const;
export type PushPlatform = (typeof PUSH_PLATFORMS)[number];

export interface RegisterPushDeviceInput extends Idempotent {
  platform: PushPlatform;
  /**
   * The push service's token for this install (APNs or FCM, through Expo's push service): 16 to 4096
   * printable characters, no spaces. Kept by the server as it came, never answered by any read.
   */
  token: string;
  /** The app's version (`1.2.3` or `1.2.3 (45)`), so a push the install cannot show is not sent to it. */
  appVersion: string;
  /** The app's language (`en`, `ar`, ...): the words of a push. */
  locale: string;
}

/**
 * A registered push device as the caller reads it: never the token. Registering the same token again
 * answers the same `deviceId` (the install did not change), with `registeredAt` kept.
 */
export interface PushDevice {
  deviceId: string;
  platform: PushPlatform;
  appVersion: string;
  locale: string;
  registeredAt: IsoDateTime;
  /** When this install last registered (each launch registers again). */
  lastSeenAt: IsoDateTime;
}

export interface UnregisterPushDeviceInput extends Idempotent {
  deviceId: string;
}

/** What the day brief lists, in order of what needs the caller first. */
export const DAY_BRIEF_KINDS = [
  "visits",
  "approvals",
  "alerts",
  "cases",
  "requests",
  "evidence",
] as const;
export type DayBriefKind = (typeof DAY_BRIEF_KINDS)[number];

/** One line of the brief: the app says it in its own words (`oversight.mobile.brief.<kind>`). */
export interface DayBriefLine {
  kind: DayBriefKind;
  count: number;
  /** Something of this kind is serious or about to run out (a serious alert, an approval expiring today). */
  urgent: boolean;
}

export interface DayBrief {
  /** The server's day. */
  date: IsoDate;
  serverNow: IsoDateTime;
  /**
   * The caller's own visits of the day; `null` for an official who does not carry out visits.
   * `next` is the first visit of the day not closed yet.
   */
  visits: {
    total: number;
    closed: number;
    next: { inspectionId: string; academy: AcademyRef; time: ClockTime } | null;
  } | null;
  /** Approvals waiting for the caller's decision now, and when the soonest of them expires. */
  approvals: { waiting: number; soonestExpiresAt: IsoDateTime | null };
  /** Open alerts; `null` where the official may not see the queue. */
  alerts: { open: number; serious: number } | null;
  /** Open cases, requests and evidence to review; `null` where the official may not see the queue. */
  cases: number | null;
  requests: number | null;
  evidence: number | null;
  /** The lines with something in them, urgent first, then in the order of `DAY_BRIEF_KINDS`. */
  lines: readonly DayBriefLine[];
}

/** The phone's approvals inbox: waiting for the caller's decision now, soonest to expire first. */
export type MyApprovalsQuery = PageQuery;

export interface MobileApi {
  /**
   * The records the phone keeps for working without a signal, as a delta since a cursor (see
   * above). Needs a session; an official who carries out no visits receives approvals only.
   * `invalid_argument` for a `limit` outside 1 to 200 and for a `sinceCursor` that is not a cursor.
   */
  syncPull(query?: SyncPullQuery): Promise<SyncPullAnswer>;
  /**
   * Registers this install for pushes (each launch calls it again). The same token answers the
   * same device. `invalid_argument` (field `token`, `platform`, `appVersion` or `locale`) for a
   * value outside its form. A device is the caller's: a token registered by another official moves
   * to the caller (the phone changed hands) and the other official's device is gone. The server
   * keeps the token as it came and no log, answer or audit line carries it.
   */
  registerPushDevice(input: RegisterPushDeviceInput): Promise<PushDevice>;
  /**
   * Stops pushes to this install (sign-out calls it first). `not_found` for a device that is not the
   * caller's; a replay answers nothing again.
   */
  unregisterPushDevice(input: UnregisterPushDeviceInput): Promise<void>;
  /** The caller's day in one read: their visits, approvals waiting and the open queues they may see. */
  getDayBrief(): Promise<DayBrief>;
  /**
   * The approvals waiting for the caller's decision now, soonest to expire first (the order of
   * the phone's inbox; `listApprovals` answers newest first, with the tabs' counts). `invalid_argument`
   * for a `limit` outside 1 to 100 or a cursor that is not ours.
   */
  listMyApprovals(query?: MyApprovalsQuery): Promise<Page<PendingAction>>;
}
