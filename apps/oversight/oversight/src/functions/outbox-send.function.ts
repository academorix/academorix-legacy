import type {
  AnswerChecklistItemInput,
  AttachEvidenceInput,
  CloseVisitInput,
  EvidenceRef,
  FileRef,
  ItemAnswer,
  OversightApi,
  PauseVisitInput,
  RecordFindingInput,
  RecordVisitEventsInput,
  ReportIncidentInput,
  ResumeVisitInput,
  SaveQuickNoteInput,
  StampVisitInput,
  SubmitItemAnswerInput,
} from "@academorix/oversight-api";

import { childrenOf, photoFileIds, type OutboxItem } from "./outbox.function.ts";
import type { EngineDeps, SendResult } from "./outbox-engine.function.ts";
import type { OutboxStore } from "./outbox-store.function.ts";
import { signChallenge } from "./passkey.function.ts";

/*
 * What each kind of outbox item says to the contract, with no React (the node test runs this file as it
 * is). The engine hands over one item and the list it is in; this turns it into the one call it stands
 * for, with the item's own idempotency key, so a send that is repeated (a lost answer, a reload mid-send)
 * is done once by the server. A photo is different: it is uploaded (hash, ticket, bytes, scan: the shared
 * upload run, handed in as `upload`) and the answer, finding or note it belongs to is sent afterwards,
 * naming the clean file. A photo the scan refuses fails alone (the engine reads the refusal as final) and
 * its parent goes without it.
 *
 * The calls are the contract's own; nothing here knows a path or a status.
 */

export type SendApi = Pick<
  OversightApi,
  | "stampVisit"
  | "startVisit"
  | "answerChecklistItem"
  | "submitItemAnswer"
  | "attachEvidence"
  | "recordFinding"
  | "closeVisit"
  | "saveQuickNote"
  | "recordVisitEvents"
  | "pauseVisit"
  | "resumeVisit"
  | "reportIncident"
>;

/**
 * The idempotency key of a photo's upload. The item's own key, so an upload repeated after a lost answer replays the
 * same ticket; but a ticket whose signed link ran out (the last try said `expired`) would be replayed expired for ever,
 * so the next try asks for a new one, under a key of its own that its own repeats still share.
 */
export const uploadKeyOf = (item: Pick<OutboxItem, "key" | "reason" | "attempts">): string =>
  item.reason === "expired" ? `${item.key}:${item.attempts}` : item.key;

export interface SenderDeps {
  api: SendApi;
  store: Pick<OutboxStore, "getBlob">;
  /** Uploads a photo's bytes through the shared upload run and answers the clean file. */
  upload(blob: Blob, item: OutboxItem, signal: AbortSignal): Promise<FileRef>;
}

/**
 * The photos of the same checklist item that earlier answers of this visit brought (they may have been
 * sent a moment ago and the person's later answer was made before the read showed them): an answer replaces
 * the item's photo list, so a later one must name them or the server would drop them.
 */
function earlierPhotoIds(item: OutboxItem, items: readonly OutboxItem[]): string[] {
  if (item.payload.kind !== "answer") return [];
  const itemId = item.payload.itemId;
  const out: string[] = [];
  for (const other of items) {
    if (
      other.id === item.id ||
      other.seq >= item.seq ||
      other.inspectionId !== item.inspectionId ||
      other.payload.kind !== "answer" ||
      other.payload.itemId !== itemId
    )
      continue;
    out.push(...photoFileIds(items, other.id));
  }
  return out;
}

/** The ids of an item's photos that arrived, with the ones it already held when the answer was made. */
function photosOf(
  item: OutboxItem,
  items: readonly OutboxItem[],
  keep?: { fileIds: string[]; names: string[] },
): { photos?: string[]; photoFileIds?: string[] } {
  const added = photoFileIds(items, item.id);
  const earlier = earlierPhotoIds(item, items);
  const hasKids = childrenOf(items, item.id).length > 0;
  if (!keep && !hasKids && earlier.length === 0) return {};
  const ids = [...new Set([...(keep?.fileIds ?? []), ...earlier, ...added])];
  return { photos: keep?.names ?? [], photoFileIds: ids };
}

/**
 * The pictures of an item that have arrived, as the typed calls name them: the uploaded file's id and the
 * fingerprint the phone took when the picture was chosen, in the order the pictures were taken.
 */
export function photoRefs(
  items: readonly OutboxItem[],
  parentId: string,
): (EvidenceRef & { capturedAt: string })[] {
  const out: (EvidenceRef & { capturedAt: string })[] = [];
  for (const c of childrenOf(items, parentId))
    if (c.payload.kind === "photo" && c.state === "sent" && c.payload.fileId)
      out.push({ fileId: c.payload.fileId, sha256: c.payload.sha256, capturedAt: c.capturedAt });
  return out;
}

/** A picture answer with the files that arrived put in (its stored value holds none). Other answers are as they are. */
export function withEvidence(value: ItemAnswer, refs: readonly EvidenceRef[]): ItemAnswer {
  if (value.kind === "photo" || value.kind === "video" || value.kind === "voice")
    return { ...value, evidence: refs.map(({ fileId, sha256 }) => ({ fileId, sha256 })) };
  return value;
}

export type WriteCall =
  | { call: "stampVisit"; input: StampVisitInput }
  | {
      call: "startVisit";
      input: { inspectionId: string; stampId?: string; idempotencyKey: string };
    }
  | { call: "answerChecklistItem"; input: AnswerChecklistItemInput }
  | { call: "submitItemAnswer"; input: SubmitItemAnswerInput }
  | { call: "attachEvidence"; input: AttachEvidenceInput }
  | { call: "recordFinding"; input: RecordFindingInput }
  | { call: "closeVisit"; input: CloseVisitInput }
  | { call: "saveQuickNote"; input: SaveQuickNoteInput }
  | { call: "recordVisitEvents"; input: RecordVisitEventsInput }
  | { call: "pauseVisit"; input: PauseVisitInput }
  | { call: "resumeVisit"; input: ResumeVisitInput }
  | { call: "reportIncident"; input: ReportIncidentInput };

/** A stamp sent this long after it was taken is a stamp made with no signal (the server does not read the delay as a wrong clock). */
export const LATE_STAMP_MS = 30_000;

/**
 * The stamp a call names: the id of one taken while online, or the outcome of the stamp item waiting before it
 * (sent by the time the call's turn comes, since a lane is sent in order; a discarded or failed stamp names none and
 * the server answers for itself: with the lock on, a start without a stamp is `place_not_confirmed`).
 */
export function stampIdOf(
  items: readonly OutboxItem[],
  link: { stampId?: string; stampKey?: string },
): string | undefined {
  if (link.stampId) return link.stampId;
  if (!link.stampKey) return undefined;
  const stamp = items.find((i) => i.key === link.stampKey && i.payload.kind === "stamp");
  return stamp?.payload.kind === "stamp" ? stamp.payload.outcome?.stampId : undefined;
}

/**
 * The call an item stands for (not a photo: a photo is an upload). Pure but for `now`, which only tells a stamp that
 * waited on the phone from one sent at once. The assertion of a stamp is made here, at the moment it is sent, and is
 * never stored (`passkey.ts`).
 */
export function writeFor(
  item: OutboxItem,
  items: readonly OutboxItem[],
  now: number = Date.now(),
): WriteCall | null {
  const p = item.payload;
  const idempotencyKey = item.key;
  const inspectionId = item.inspectionId;
  switch (p.kind) {
    case "stamp": {
      const late = item.attempts > 1 || now - item.createdAt > LATE_STAMP_MS;
      return {
        call: "stampVisit",
        input: {
          inspectionId,
          kind: p.stampKind,
          challengeId: p.challengeId,
          assertion: signChallenge({ challenge: p.challenge, deviceId: p.deviceId }),
          method: "position",
          ...(p.place ? { place: p.place } : {}),
          ...(p.placeDeclined ? { placeDeclined: p.placeDeclined } : {}),
          // The device's own time and sequence, as they were when the stamp was taken.
          deviceTime: item.capturedAt,
          seq: item.seq,
          signals: { ...p.signals, ...(late ? { offline: true } : {}) },
          idempotencyKey,
        },
      };
    }
    case "start": {
      const stampId = stampIdOf(items, p);
      return {
        call: "startVisit",
        input: { inspectionId, ...(stampId ? { stampId } : {}), idempotencyKey },
      };
    }
    case "answer":
      return {
        call: "answerChecklistItem",
        input: {
          inspectionId,
          itemId: p.itemId,
          answer: p.answer,
          ...(p.note !== undefined ? { note: p.note } : {}),
          ...photosOf(item, items, p.keep),
          idempotencyKey,
        },
      };
    case "typed":
      return {
        call: "submitItemAnswer",
        input: {
          inspectionId,
          itemKey: p.itemKey,
          packVersionId: p.packVersionId,
          value: withEvidence(p.value, photoRefs(items, item.id)),
          ...(p.note ? { note: p.note } : {}),
          // The device's own sequence number: a repeat of one the server applied is `duplicate`.
          seq: item.seq,
          capturedAt: item.capturedAt,
          idempotencyKey,
        },
      };
    case "evidence": {
      const [first] = photoRefs(items, item.id);
      // The picture did not arrive (the check refused it): there is nothing to put on the item, and `createSender`
      // says so as a refusal of the item (`evidence_required`) instead of marking it sent.
      if (!first) return null;
      const stampId = stampIdOf(items, p);
      return {
        call: "attachEvidence",
        input: {
          inspectionId,
          itemKey: p.itemKey,
          fileId: first.fileId,
          sha256: first.sha256,
          capturedAt: first.capturedAt,
          ...(stampId ? { stamp: { stampId } } : {}),
          idempotencyKey,
        },
      };
    }
    case "finding":
      return {
        call: "recordFinding",
        input: {
          inspectionId,
          itemId: p.itemId,
          // With the pack named the server holds the severity to the pack's: only a raise is sent.
          ...(p.packVersionId
            ? { packVersionId: p.packVersionId, ...(p.raised ? { severity: p.severity } : {}) }
            : { severity: p.severity }),
          what: p.what,
          ...photosOf(item, items),
          idempotencyKey,
        },
      };
    case "addition":
      // A finding outside the checklist: no item, so no pack to hold the severity to; the inspector's choice stands.
      return {
        call: "recordFinding",
        input: {
          inspectionId,
          standardKey: p.standardKey,
          severity: p.severity,
          what: p.what,
          ...(p.space ? { space: p.space } : {}),
          ...(p.fixedWhileThere !== undefined ? { fixedWhileThere: p.fixedWhileThere } : {}),
          ...(p.academyTold !== undefined ? { academyTold: p.academyTold } : {}),
          ...photosOf(item, items),
          idempotencyKey,
        },
      };
    case "event":
      // The device's own sequence and time: the server keeps `(device, seq)` once, so a repeat is a duplicate, not a second event.
      return {
        call: "recordVisitEvents",
        input: {
          inspectionId,
          events: [{ seq: item.seq, at: item.capturedAt, kind: p.event }],
          idempotencyKey,
        },
      };
    case "pause":
      // The clock stopped at the press: the device's time travels with it.
      return {
        call: "pauseVisit",
        input: { inspectionId, reason: p.reason, at: item.capturedAt, idempotencyKey },
      };
    case "resume":
      return {
        call: "resumeVisit",
        input: { inspectionId, at: item.capturedAt, idempotencyKey },
      };
    case "incident":
      return {
        call: "reportIncident",
        input: { ...p.incident, inspectionId, idempotencyKey },
      };
    case "close": {
      const stampId = stampIdOf(items, p);
      return {
        call: "closeVisit",
        input: {
          inspectionId,
          signature: p.signature,
          ...(p.receipt ? { receipt: p.receipt } : {}),
          ...(p.representative ? { representative: p.representative } : {}),
          ...(p.handPhone ? { handPhone: true } : {}),
          ...(p.representativeNote ? { representativeNote: p.representativeNote } : {}),
          ...(p.integrity ? { integrity: p.integrity } : {}),
          ...(stampId ? { stampId } : {}),
          idempotencyKey,
        },
      };
    }
    case "note": {
      const [first] = photoFileIds(items, item.id);
      return {
        call: "saveQuickNote",
        input: {
          inspectionId,
          text: p.text,
          ...(first ? { photoFileId: first } : {}),
          idempotencyKey,
        },
      };
    }
    case "photo":
      return null;
  }
}

/** A refusal the device makes of its own, shaped like the contract's (`classifySendError` reads it as final). */
function refusal(reason: string): Error {
  const error = new Error(reason);
  (error as Error & { code?: string; reason?: string }).code = "failed_precondition";
  (error as Error & { code?: string; reason?: string }).reason = reason;
  return error;
}

/** The engine's `send`: one item through the contract. Throws what the call threw. */
export function createSender(deps: SenderDeps): EngineDeps["send"] {
  return async (item, items, signal): Promise<SendResult | void> => {
    if (item.payload.kind === "photo") {
      const record = await deps.store.getBlob(item.id, item.ownerId);
      // The bytes are gone (storage was cleared): nothing can be sent, and it must be said, not hidden.
      if (!record) {
        const gone = new Error("The photo's bytes are no longer on this device.");
        (gone as Error & { code?: string; reason?: string }).code = "failed_precondition";
        (gone as Error & { code?: string; reason?: string }).reason = "photo_missing";
        throw gone;
      }
      const file = await deps.upload(record.blob, item, signal);
      return { payload: { ...item.payload, fileId: file.fileId } };
    }
    const write = writeFor(item, items);
    if (!write) {
      // A picture put on an item as evidence whose picture never arrived (the check refused it) is not done:
      // it fails in words, never as sent. (A photo item has no call of its own: it is the upload above.)
      if (item.payload.kind === "evidence") throw refusal("evidence_required");
      return;
    }
    const options = { signal };
    switch (write.call) {
      case "stampVisit": {
        const result = await deps.api.stampVisit(write.input, options);
        if (item.payload.kind !== "stamp") return;
        // What the server decided stays on the item: the call that follows names the stamp, and the Outbox says
        // where the phone was and whether the start could go on.
        return {
          payload: {
            ...item.payload,
            outcome: {
              stampId: result.stampId,
              place: result.place,
              startAllowed: result.startAllowed,
              flags: result.flags,
            },
          },
        };
      }
      case "startVisit":
        await deps.api.startVisit(write.input, options);
        return;
      case "answerChecklistItem":
        await deps.api.answerChecklistItem(write.input, options);
        return;
      case "submitItemAnswer": {
        const v = write.input.value;
        // A picture answer whose pictures did not arrive is not an answer: refused here, in words, not by the server.
        if (
          (v.kind === "photo" || v.kind === "video" || v.kind === "voice") &&
          v.evidence.length === 0
        )
          throw refusal("evidence_required");
        const result = await deps.api.submitItemAnswer(write.input, options);
        // A newer answer of the item is already on the server (another device): this one was not applied.
        if (result.status === "rejected") throw refusal(result.reason ?? "older_than_stored");
        if (item.payload.kind !== "typed") return;
        // The outcome the server derived stands (a scanned code is read from the register there).
        return { payload: { ...item.payload, outcome: result.outcome } };
      }
      case "attachEvidence":
        await deps.api.attachEvidence(write.input, options);
        return;
      case "recordFinding":
        await deps.api.recordFinding(write.input, options);
        return;
      case "closeVisit":
        await deps.api.closeVisit(write.input, options);
        return;
      case "saveQuickNote":
        await deps.api.saveQuickNote(write.input, options);
        return;
      case "recordVisitEvents":
        await deps.api.recordVisitEvents(write.input, options);
        return;
      case "pauseVisit":
        await deps.api.pauseVisit(write.input, options);
        return;
      case "resumeVisit":
        await deps.api.resumeVisit(write.input, options);
        return;
      case "reportIncident":
        await deps.api.reportIncident(write.input, options);
        return;
    }
  };
}
