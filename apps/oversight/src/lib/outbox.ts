import type {
  AgeBand,
  ChecklistAnswer,
  DevicePlace,
  FindingSeverity,
  IncidentAction,
  IncidentKind,
  IncidentPlace,
  IntegrityLine,
  InvolvedRole,
  ItemAnswer,
  LocalizedText,
  PauseReason,
  ReportIncidentInput,
  Representative,
  StampFlag,
  StampKind,
  StampPlaceState,
  StampSignals,
  VisitEventKind,
} from "@academorix/oversight-api";

/*
 * The inspector app's outbox: the state machine, with no React and no storage (the node test runs this
 * file as it is). Everything an inspector does in a visit is written here first, on the phone, and
 * sent by the engine (`outbox-engine.ts`) in order when there is a connection. The server never knows
 * what waits on the phone: it only sees the writes arrive, each with the item's own idempotency key,
 * so a send that was repeated after a lost answer is done once.
 *
 *   state    queued    waiting for its turn, or for its next try (`nextAttemptAt`)
 *            sending   on its way (at most one item at a time)
 *            sent      the server has it; kept a day for the list, then forgotten
 *            failed    the server refused it for good, or it ran out of tries: kept, with the reason,
 *                      until the person retries it or discards it. NEVER dropped by itself
 *            blocked   not tried, because of something else (an earlier item of the visit failed, the
 *                      visit was closed, cancelled or given to someone else, a photo did not go)
 *
 *   order    every item has a local sequence number (`seq`, never reused on the device) and the device's
 *            own time. One visit is one lane: an item is tried only when every earlier item of its
 *            lane has been sent, so "answer, answer, close" can never arrive as "close, answer". A
 *            quick note is its own lane. A photo is a child of the item that holds it: it is uploaded
 *            first (the write names the uploaded file), and a photo the scan refuses is kept as a
 *            failed child while its parent goes without it.
 *   retry    a try that could not reach the server, or met a server that is resting, is tried again
 *            after a wait that doubles (2 s, 4 s ... up to 5 min) with jitter, or the wait the server
 *            named; a try with no connection spends no try at all. After 8 tries it fails with
 *            `gave_up`: the person decides.
 *   purge    the pack of a visit and the sent items are forgotten by the rules in `visit-pack.ts` and
 *            here; an unsent item is never forgotten.
 */

export type OutboxKind =
  | "stamp"
  | "start"
  | "answer"
  | "typed"
  | "evidence"
  | "finding"
  | "addition"
  | "event"
  | "pause"
  | "resume"
  | "incident"
  | "close"
  | "note"
  | "photo";
export type OutboxState = "queued" | "sending" | "sent" | "failed" | "blocked";
export type BlockReason = "earlier_failed" | "photo_failed" | "visit_closed" | "visit_gone";

/** What the Outbox says an item is about: the academy, and the checklist item when it has one. */
export interface OutboxSubject {
  academyId: string;
  academyName: LocalizedText;
  /** The checklist item's words key (`words.item`). */
  textKey?: string;
  /** The item's wording as the pack keeps it (data of the authority, a pack item with no `textKey`). */
  label?: LocalizedText;
}

export type PhotoPurpose = "visit_photo" | "quick_note_photo";

/**
 * What the server decided from a stamp that was sent: the id the call that follows names, and the three words
 * the screen says (where the phone was, whether the start may go on, what looked wrong).
 */
export interface StampOutcome {
  stampId: string;
  place: StampPlaceState;
  startAllowed: boolean;
  flags: readonly StampFlag[];
}

/**
 * The proof of a start, a picture or the close that comes before the call it is for (`PRESENCE-AND-PROOF.md`): the
 * challenge that was issued for this visit (the pack's pre-issued one when there was no signal), the bound device,
 * the place read at the moment, and the device's own time and sequence (the item's `capturedAt` and `seq`). The
 * assertion is NOT here: it is made when the stamp is sent (`passkey.ts`), so no signature is ever kept on the phone.
 */
export interface StampPayload {
  kind: "stamp";
  stampKind: StampKind;
  challengeId: string;
  challenge: string;
  deviceId: string;
  place?: DevicePlace;
  /** The phone could not give a place: why. The stamp is flagged, never lost. */
  placeDeclined?: { reason: "no_signal" | "indoors" | "permission_refused" | "other" };
  signals?: StampSignals;
  /** What the server decided, once the stamp is sent. */
  outcome?: StampOutcome;
}

/** What an incident says, as `reportIncident` takes it: the visit and the key are the item's own. */
/**
 * An incident as the sheet writes it, in two arms: a worry about a child's safety is the kind, the time and whether the
 * report was made, and a note, a place or any other detail does not compile; every other kind is structured. The
 * contract's `ReportIncidentInput` stays one flat type (a union input has no field list in the generated spec, and
 * this call has a path parameter), so the guard is here, where the app builds the report; the server refuses the
 * detail too (`detail_not_accepted`).
 */
export type IncidentFields =
  | {
      kind: Exclude<IncidentKind, "child_safety_worry">;
      at: ReportIncidentInput["at"];
      actionTaken: readonly IncidentAction[];
      involved: readonly InvolvedRole[];
      ageBand?: AgeBand;
      groupKey?: string;
      where: IncidentPlace;
      note?: string;
      statutoryReportMade?: never;
    }
  | {
      kind: "child_safety_worry";
      at: ReportIncidentInput["at"];
      statutoryReportMade?: boolean;
      actionTaken?: never;
      involved?: never;
      ageBand?: never;
      groupKey?: never;
      where?: never;
      note?: never;
    };

/** The events the app writes by itself (never a place, never a person). */
export type AppEventKind = Extract<VisitEventKind, "app_left" | "app_returned">;

export type OutboxPayload =
  | StampPayload
  | {
      kind: "start";
      /** A stamp taken while online (`stampVisit` answered): the start names it. */
      stampId?: string;
      /** The key of the stamp item waiting before this one (a start with no signal): its outcome names the stamp. */
      stampKey?: string;
    }
  | {
      kind: "answer";
      itemId: string;
      answer: ChecklistAnswer;
      note?: string;
      /**
       * The photos the item held when the person made this answer (an uploaded file by id, a name with
       * no file by name). Photos taken since follow as child items. Absent: the photos stay as they are.
       */
      keep?: { fileIds: string[]; names: string[] };
    }
  | {
      /**
       * An answer by its type (`submitItemAnswer`): the value, the pack snapshot the visit pinned, and the
       * outcome the pack's own rules derived on the phone (the server derives it again). A picture answer
       * holds no files here: its pictures are the photo items under this one, and the sender names them.
       */
      kind: "typed";
      itemKey: string;
      packVersionId: string;
      value: ItemAnswer;
      outcome: ChecklistAnswer | null;
      note?: string;
    }
  | {
      /** A picture put on an item as evidence (`attachEvidence`): the photo item under this one is the file. */
      kind: "evidence";
      itemKey: string;
      /** The stamp taken with the picture: its id (taken while online) or the key of the stamp item before this one. */
      stampId?: string;
      stampKey?: string;
    }
  | {
      kind: "finding";
      itemId: string;
      /** The severity written: the pack's, or the one the inspector raised it to. */
      severity: FindingSeverity;
      what: string;
      /** The pack snapshot the visit pinned: with it the server holds the severity to the pack's (raise only). */
      packVersionId?: string;
      /** The inspector raised the severity above the pack's (with a reason, in `what`). */
      raised?: boolean;
    }
  | {
      /**
       * A finding outside the checklist (`recordFinding` with `standardKey`): the standard it belongs to or `other` for the
       * supervisor to place, the severity the inspector chose, what was seen, a pin on the plan, and the two ticks.
       */
      kind: "addition";
      standardKey: string;
      severity: FindingSeverity;
      what: string;
      space?: { x: number; y: number };
      fixedWhileThere?: boolean;
      academyTold?: boolean;
    }
  | {
      /** The app left or came back (`recordVisitEvents`): the item's own time and local sequence are the event's. */
      kind: "event";
      event: AppEventKind;
    }
  | {
      /** A pause with its reason: the on-site clock stopped at the item's own time (`pauseVisit`). */
      kind: "pause";
      reason: PauseReason;
    }
  | {
      /** The resume: the clock runs again from the item's own time (`resumeVisit`). */
      kind: "resume";
    }
  | {
      /** An incident, structured (`reportIncident`): no name, no picture, no text for a worry about a child. */
      kind: "incident";
      incident: IncidentFields;
    }
  | {
      kind: "close";
      signature: "signed" | "declined";
      /** What the academy did (`received`, `declined`, `refused` to sign); the newer form of `signature`. */
      receipt?: "received" | "declined" | "refused";
      /** Who stood for the academy when it signed on this phone (an adult's role and name as given). */
      representative?: Representative;
      /** The academy signed on this phone: the weakest form, flagged `hand_phone`. */
      handPhone?: boolean;
      representativeNote?: string;
      /** The inspector's integrity line, asked at the close. */
      integrity?: IntegrityLine;
      /** The close stamp: its id (taken while online) or the key of the stamp item before this one. */
      stampId?: string;
      stampKey?: string;
    }
  | { kind: "note"; text: string }
  | {
      kind: "photo";
      purpose: PhotoPurpose;
      name: string;
      type: string;
      size: number;
      /** The SHA-256 of the bytes, made when the photo was taken (the upload states it). */
      sha256: string;
      /** The uploaded, clean file once it is there. */
      fileId?: string;
    };

export interface OutboxItem {
  id: string;
  /** The local sequence number: monotonic on this device, never reused. */
  seq: number;
  /** The official whose item it is: nobody else's session may send it. */
  ownerId: string;
  inspectionId: string;
  kind: OutboxKind;
  /** The idempotency key of this item's intent, fixed for its whole life. */
  key: string;
  state: OutboxState;
  /** The device's clock when the person did it (ms), and the same as an ISO time. */
  createdAt: number;
  capturedAt: string;
  attempts: number;
  /** Not before this time (ms); 0 is now. */
  nextAttemptAt: number;
  sentAt?: number;
  /** Why it failed (a stable word: `visit_closed`, `photo_refused`, `gave_up` ...). */
  reason?: string;
  /** The server's id of the call that failed, for support. */
  requestId?: string;
  /** Why it is blocked. */
  blockedBy?: BlockReason;
  /** A photo's parent. */
  parentId?: string;
  subject: OutboxSubject;
  payload: OutboxPayload;
}

export const MAX_ATTEMPTS = 8;
export const BACKOFF_BASE_MS = 2_000;
export const BACKOFF_MAX_MS = 300_000;
/** A sent item stays in the list this long. */
export const SENT_KEEP_MS = 24 * 3_600_000;

/** The refusals of a photo's own bytes: final, and they never hold up the item the photo was for. */
export const PHOTO_REFUSALS: readonly string[] = [
  "photo_refused",
  "unsafe_content",
  "malware_found",
  "rejected_by_scan",
  "rejected",
  "too_large",
  "unsupported_type",
  /** The bytes are no longer on the device (storage was cleared): nothing to send, nothing to retry. */
  "photo_missing",
];

/* ------------------------------------------------------------------------------ ordering */

const bySeq = (a: OutboxItem, b: OutboxItem) => a.seq - b.seq;
export const isChild = (item: OutboxItem) => item.parentId !== undefined;
export const topLevel = (items: readonly OutboxItem[]) => items.filter((i) => !isChild(i));

/**
 * The incidents that never wait behind anything else on the phone: a danger, a threat to the inspector and a worry
 * about a child's safety. The server takes them on any of the inspector's own visits (started or not, open or
 * closed), so they go before the visit's answers and photos, and an earlier failure or the visit's close does not
 * hold them. (The same three kinds as the fixture's `URGENT_INCIDENTS`.)
 */
export const URGENT_INCIDENT_KINDS: readonly string[] = [
  "child_safety_worry",
  "immediate_danger",
  "threat_to_inspector",
];
export const isUrgent = (item: OutboxItem): boolean =>
  item.payload.kind === "incident" && URGENT_INCIDENT_KINDS.includes(item.payload.incident.kind);
export const childrenOf = (items: readonly OutboxItem[], parentId: string) =>
  items.filter((i) => i.parentId === parentId).sort(bySeq);

/** The lane of an item: a visit, or (a note) itself. */
export const laneOf = (item: OutboxItem): string =>
  item.kind === "note" ? `note:${item.id}` : item.inspectionId;

/** The wait before try number `attempts + 1`: doubles to a cap, with jitter, or the server's own wait. */
export function backoffMs(
  attempts: number,
  rng: () => number = Math.random,
  retryAfterSeconds?: number,
): number {
  const cap = Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** Math.max(0, attempts - 1));
  // Half fixed, half random: tablets that lost the same network do not all come back at once.
  const jittered = Math.round(cap / 2 + rng() * (cap / 2));
  const named = retryAfterSeconds !== undefined ? Math.max(0, retryAfterSeconds) * 1000 : 0;
  return Math.max(jittered, named);
}

/* --------------------------------------------------------------------------------- settle */

/**
 * Works out which unsent items are blocked and which are simply queued, from the whole list (so it is
 * the same after any change, and after a reload). A `visit_gone` block is sticky: only the person
 * clears it (discard); everything else is derived.
 */
export function settle(items: readonly OutboxItem[]): OutboxItem[] {
  const tops = topLevel(items).sort(bySeq);
  const lanes = new Map<string, OutboxItem[]>();
  for (const item of tops) {
    const lane = lanes.get(laneOf(item)) ?? [];
    lane.push(item);
    lanes.set(laneOf(item), lane);
  }
  const blockOf = new Map<string, BlockReason | undefined>();
  for (const lane of lanes.values()) {
    const closed = lane.find((i) => i.kind === "close" && i.state === "sent");
    // A failed event of the app (it left, it came back) is kept and said, but it never holds up the visit's writes.
    const failed = lane.find((i) => i.state === "failed" && i.kind !== "event");
    for (const item of lane) {
      if (item.state !== "queued" && item.state !== "blocked") continue;
      let why: BlockReason | undefined;
      if (item.blockedBy === "visit_gone") why = "visit_gone";
      else if (closed && item.seq > closed.seq && !isUrgent(item)) why = "visit_closed";
      else if (failed && item.seq > failed.seq && !isUrgent(item)) why = "earlier_failed";
      else if (
        childrenOf(items, item.id).some(
          (c) => c.state === "failed" && !PHOTO_REFUSALS.includes(c.reason ?? ""),
        )
      )
        why = "photo_failed";
      blockOf.set(item.id, why);
    }
  }
  return items.map((item) => {
    if (item.parentId) {
      // A photo follows its parent's block (the bytes stay on the phone), never the photo block.
      const parent = items.find((p) => p.id === item.parentId);
      if (item.state !== "queued" && item.state !== "blocked") return item;
      const parentWhy = parent ? blockOf.get(parent.id) : undefined;
      const why = parentWhy && parentWhy !== "photo_failed" ? parentWhy : undefined;
      return withBlock(item, why);
    }
    if (!blockOf.has(item.id)) return item;
    return withBlock(item, blockOf.get(item.id));
  });
}

function withBlock(item: OutboxItem, why: BlockReason | undefined): OutboxItem {
  if (why)
    return item.state === "blocked" && item.blockedBy === why
      ? item
      : { ...item, state: "blocked", blockedBy: why };
  if (item.state !== "blocked") return item;
  const { blockedBy: _gone, ...rest } = item;
  return { ...rest, state: "queued" };
}

/* ---------------------------------------------------------------------------------- pick */

/**
 * The next item to send, or `null`: an urgent incident that is due, else the lowest-numbered lane head that is due. A lane head is the first
 * unsent item of its lane; its photos go before it. A lane waiting for a retry does not hold up the
 * others. `ignoreWait` is "Send now": the waits are skipped, the order is not.
 */
export function pickNext(
  items: readonly OutboxItem[],
  now: number,
  ownerId: string,
  options: { ignoreWait?: boolean } = {},
): OutboxItem | null {
  if (items.some((i) => i.state === "sending")) return null;
  const due = (i: OutboxItem) => options.ignoreWait === true || i.nextAttemptAt <= now;
  const tops = topLevel(items)
    .filter((i) => i.ownerId === ownerId)
    .sort(bySeq);
  // An urgent incident goes first, whatever else is queued before it (see `URGENT_INCIDENT_KINDS`).
  const urgent = tops.find((i) => isUrgent(i) && i.state === "queued" && due(i));
  if (urgent) return urgent;
  const heads = new Map<string, OutboxItem>();
  for (const item of tops) {
    if (item.state === "sent") continue;
    if (!heads.has(laneOf(item))) heads.set(laneOf(item), item);
  }
  const candidates = [...heads.values()].sort(bySeq);
  for (const head of candidates) {
    if (head.state !== "queued") continue;
    const kids = childrenOf(items, head.id);
    const waiting = kids.filter((c) => c.state === "queued");
    const inFlight = kids.some((c) => c.state === "sending");
    if (inFlight) return null;
    if (waiting.length > 0) {
      const next = waiting.find(due);
      if (next) return next;
      continue;
    }
    if (due(head)) return head;
  }
  return null;
}

/* ------------------------------------------------------------------------------ transitions */

const replace = (items: readonly OutboxItem[], id: string, change: (i: OutboxItem) => OutboxItem) =>
  items.map((i) => (i.id === id ? change(i) : i));

/** The photo's file is a part of its parent's write: a parent whose photos are sent reads their ids. */
export function photoFileIds(items: readonly OutboxItem[], parentId: string): string[] {
  const out: string[] = [];
  for (const c of childrenOf(items, parentId))
    if (c.payload.kind === "photo" && c.state === "sent" && c.payload.fileId)
      out.push(c.payload.fileId);
  return out;
}

export function markSending(items: readonly OutboxItem[], id: string): OutboxItem[] {
  return replace(items, id, (i) => ({ ...i, state: "sending", attempts: i.attempts + 1 }));
}

/** Back to the queue without spending a try (no connection, a session that ended, a step-up asked). */
export function markInterrupted(items: readonly OutboxItem[], id: string): OutboxItem[] {
  return replace(items, id, (i) => ({
    ...i,
    state: "queued",
    attempts: Math.max(0, i.attempts - 1),
  }));
}

export function markSent(
  items: readonly OutboxItem[],
  id: string,
  now: number,
  patch: Partial<Pick<OutboxItem, "payload">> = {},
): OutboxItem[] {
  return settle(
    replace(items, id, (i) => {
      const { reason: _r, requestId: _q, blockedBy: _b, ...rest } = i;
      return { ...rest, ...patch, state: "sent", sentAt: now, nextAttemptAt: 0 };
    }),
  );
}

/** A try that did not get through: wait and try again, or give up after `MAX_ATTEMPTS`. */
export function markRetry(
  items: readonly OutboxItem[],
  id: string,
  now: number,
  why: { reason: string; requestId?: string; retryAfterSeconds?: number },
  rng: () => number = Math.random,
): OutboxItem[] {
  return settle(
    replace(items, id, (i) => {
      if (i.attempts >= MAX_ATTEMPTS)
        return {
          ...i,
          state: "failed",
          reason: "gave_up",
          requestId: why.requestId ?? i.requestId,
        };
      return {
        ...i,
        state: "queued",
        reason: why.reason,
        requestId: why.requestId ?? i.requestId,
        nextAttemptAt: now + backoffMs(i.attempts, rng, why.retryAfterSeconds),
      };
    }),
  );
}

/** The refusals of the words themselves: the server will not take them, so the device must not keep them. */
export const WORDS_REFUSED: readonly string[] = ["person_in_text", "text_not_accepted"];

/**
 * The same payload with every free word taken out: a note, what was seen, a reason, the text of an answer. What the
 * server refused for naming a person (or for being text at all) is final, so nothing needs it again, and a phone
 * must not keep it in the device vault until someone discards the item.
 */
export function withoutWords(payload: OutboxPayload): OutboxPayload {
  switch (payload.kind) {
    case "answer": {
      const { note: _note, ...rest } = payload;
      return rest;
    }
    case "typed": {
      const { note: _note, ...rest } = payload;
      return { ...rest, value: valueWithoutWords(payload.value) };
    }
    case "finding":
    case "addition":
      return { ...payload, what: "" };
    case "incident": {
      const { note: _note, ...incident } = payload.incident;
      return { ...payload, incident };
    }
    case "note":
      return { ...payload, text: "" };
    case "close": {
      const { representativeNote: _note, ...rest } = payload;
      return rest;
    }
    default:
      return payload;
  }
}

export function valueWithoutWords(value: ItemAnswer): ItemAnswer {
  switch (value.kind) {
    case "text":
    case "note":
      return { ...value, text: "" };
    case "outcome": {
      const { reason: _reason, ...rest } = value;
      return rest;
    }
    case "on_file": {
      const { reason: _reason, ...rest } = value;
      return rest;
    }
    default:
      return value;
  }
}

export function markFailed(
  items: readonly OutboxItem[],
  id: string,
  why: { reason: string; requestId?: string },
): OutboxItem[] {
  return settle(
    replace(items, id, (i) => ({
      ...i,
      // Words the server refused are not kept (see `withoutWords`).
      ...(WORDS_REFUSED.includes(why.reason) ? { payload: withoutWords(i.payload) } : {}),
      state: "failed",
      reason: why.reason,
      ...(why.requestId ? { requestId: why.requestId } : {}),
    })),
  );
}

/** The person's Retry: a failed item (and a blocked-by-photo parent's failed photo) starts over. */
export function retryItem(items: readonly OutboxItem[], id: string): OutboxItem[] {
  return settle(
    replace(items, id, (i) =>
      i.state === "failed"
        ? (({ reason: _r, requestId: _q, ...rest }) => ({
            ...rest,
            state: "queued" as const,
            attempts: 0,
            nextAttemptAt: 0,
          }))(i)
        : i,
    ),
  );
}

/** Retry everything that failed and can be tried again. */
export function retryAll(items: readonly OutboxItem[]): OutboxItem[] {
  let out = [...items];
  for (const i of items) if (i.state === "failed" && canRetry(i)) out = retryItem(out, i.id);
  return out;
}

/** The person's Discard (after a confirmation): the item and its photos go. */
export function discardItem(items: readonly OutboxItem[], id: string): OutboxItem[] {
  return settle(items.filter((i) => i.id !== id && i.parentId !== id));
}

/** Retry makes sense for a failure that may pass; a refusal of the thing itself does not. */
export function canRetry(item: OutboxItem): boolean {
  if (item.state !== "failed") return false;
  const reason = item.reason ?? "";
  return !(
    PHOTO_REFUSALS.includes(reason) ||
    reason === "person_in_text" ||
    reason === "text_not_accepted" ||
    reason === "visit_closed" ||
    reason === "visit_gone" ||
    reason === "permission_denied" ||
    reason === "not_today" ||
    reason === "items_unanswered" ||
    reason === "evidence_required" ||
    reason === "pack_version_mismatch" ||
    reason === "older_than_stored" ||
    reason === "severity_below_pack" ||
    // A stamp the server refused for good: its challenge, its device or its proof are not going to change.
    reason === "challenge_used" ||
    reason === "challenge_expired" ||
    reason === "device_not_bound" ||
    reason === "assertion_invalid" ||
    // This build has no device proof at all (a production build before a real authenticator exists).
    reason === "device_proof_unavailable" ||
    // The close was sent without the integrity line a visit made with a pack needs: it is not going to change.
    reason === "integrity_missing" ||
    // The close was sent while an item that is not met had no finding: the finding has to be written first.
    reason === "finding_missing" ||
    // The visit was given to someone else (a conflict, a "cannot make it"): it is read only for this phone now.
    reason === "visit_reassigned" ||
    reason === "place_not_confirmed"
  );
}

/** A queue that stopped on a session that ended, or on a step-up: nothing was spent. */
export function resetInterrupted(items: readonly OutboxItem[]): OutboxItem[] {
  return settle(items.map((i) => (i.state === "sending" ? { ...i, state: "queued" as const } : i)));
}

/**
 * The sync said these visits are cancelled or given to someone else: their unsent items are kept,
 * marked `visit_gone`, and the person decides (the server would say `not_found`).
 */
export function applyGone(items: readonly OutboxItem[], gone: ReadonlySet<string>): OutboxItem[] {
  if (gone.size === 0) return [...items];
  return settle(
    items.map((i) =>
      gone.has(i.inspectionId) && (i.state === "queued" || i.state === "blocked")
        ? { ...i, state: "blocked" as const, blockedBy: "visit_gone" as const }
        : i,
    ),
  );
}

/** Sent items older than a day are forgotten (with their photos); nothing unsent is. */
export function purgeSent(items: readonly OutboxItem[], now: number): OutboxItem[] {
  const drop = new Set(
    items
      .filter((i) => !isChild(i) && i.state === "sent" && (i.sentAt ?? 0) + SENT_KEEP_MS < now)
      .map((i) => i.id),
  );
  if (drop.size === 0) return [...items];
  return items.filter((i) => !drop.has(i.id) && !(i.parentId && drop.has(i.parentId)));
}

/* ---------------------------------------------------------------------------------- counts */

export interface OutboxCounts {
  /** Items not sent, in the list: top-level ones and any failed photo of a sent parent. */
  unsent: number;
  queued: number;
  sending: number;
  failed: number;
  blocked: number;
  sent: number;
  /** Failed or blocked: the person has to look. */
  attention: number;
}

export function countsOf(items: readonly OutboxItem[]): OutboxCounts {
  const parents = new Set(items.filter((i) => !i.parentId).map((i) => i.id));
  const listed = items.filter((i) => !i.parentId || !parents.has(i.parentId));
  const of = (state: OutboxState) => listed.filter((i) => i.state === state).length;
  const failed = of("failed");
  const blocked = of("blocked");
  const queued = of("queued");
  const sending = of("sending");
  return {
    unsent: queued + sending + failed + blocked,
    queued,
    sending,
    failed,
    blocked,
    sent: of("sent"),
    attention: failed + blocked + failedChildren(items),
  };
}

/** A failed photo whose parent has gone without it still wants a look. */
function failedChildren(items: readonly OutboxItem[]): number {
  return items.filter(
    (i) => i.parentId && i.state === "failed" && items.some((p) => p.id === i.parentId),
  ).length;
}

/** Every unsent item and failed photo: what blocks a sign-out. */
export const unsentCount = (items: readonly OutboxItem[]): number =>
  items.filter((i) => i.state !== "sent").length;

/* ------------------------------------------------------------------------------- enqueueing */

export interface OutboxDraft {
  id: string;
  ownerId: string;
  inspectionId: string;
  key: string;
  parentId?: string;
  subject: OutboxSubject;
  payload: OutboxPayload;
}

/**
 * Adds a draft at the end, under the next sequence number. The same key twice is the same item (a
 * double press, a replay after a reload): the first stays and nothing is added.
 */
export function enqueueDraft(
  items: readonly OutboxItem[],
  draft: OutboxDraft,
  seq: number,
  now: number,
): { items: OutboxItem[]; item: OutboxItem; added: boolean } {
  const same = items.find((i) => i.key === draft.key && i.ownerId === draft.ownerId);
  if (same) return { items: [...items], item: same, added: false };
  const item: OutboxItem = {
    id: draft.id,
    seq,
    ownerId: draft.ownerId,
    inspectionId: draft.inspectionId,
    kind: draft.payload.kind,
    key: draft.key,
    state: "queued",
    createdAt: now,
    capturedAt: new Date(now).toISOString(),
    attempts: 0,
    nextAttemptAt: 0,
    ...(draft.parentId ? { parentId: draft.parentId } : {}),
    subject: draft.subject,
    payload: draft.payload,
  };
  return { items: settle([...items, item]), item, added: true };
}
