import type {
  AnswerChecklistItemInput,
  CloseVisitInput,
  FileRef,
  OversightApi,
  RecordFindingInput,
  SaveQuickNoteInput,
} from "@academorix/oversight-api";

import { childrenOf, photoFileIds, type OutboxItem } from "./outbox.ts";
import type { EngineDeps, SendResult } from "./outbox-engine.ts";
import type { OutboxStore } from "./outbox-store.ts";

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
  "startVisit" | "answerChecklistItem" | "recordFinding" | "closeVisit" | "saveQuickNote"
>;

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

export type WriteCall =
  | { call: "startVisit"; input: { inspectionId: string; idempotencyKey: string } }
  | { call: "answerChecklistItem"; input: AnswerChecklistItemInput }
  | { call: "recordFinding"; input: RecordFindingInput }
  | { call: "closeVisit"; input: CloseVisitInput }
  | { call: "saveQuickNote"; input: SaveQuickNoteInput };

/** The call an item stands for (not a photo: a photo is an upload). Pure. */
export function writeFor(item: OutboxItem, items: readonly OutboxItem[]): WriteCall | null {
  const p = item.payload;
  const idempotencyKey = item.key;
  const inspectionId = item.inspectionId;
  switch (p.kind) {
    case "start":
      return { call: "startVisit", input: { inspectionId, idempotencyKey } };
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
    case "finding":
      return {
        call: "recordFinding",
        input: {
          inspectionId,
          itemId: p.itemId,
          severity: p.severity,
          what: p.what,
          ...photosOf(item, items),
          idempotencyKey,
        },
      };
    case "close":
      return {
        call: "closeVisit",
        input: {
          inspectionId,
          signature: p.signature,
          ...(p.representativeNote ? { representativeNote: p.representativeNote } : {}),
          idempotencyKey,
        },
      };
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

/** The engine's `send`: one item through the contract. Throws what the call threw. */
export function createSender(deps: SenderDeps): EngineDeps["send"] {
  return async (item, items, signal): Promise<SendResult | void> => {
    if (item.payload.kind === "photo") {
      const record = await deps.store.getBlob(item.id);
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
    if (!write) return;
    const options = { signal };
    switch (write.call) {
      case "startVisit":
        await deps.api.startVisit(write.input, options);
        return;
      case "answerChecklistItem":
        await deps.api.answerChecklistItem(write.input, options);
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
    }
  };
}
