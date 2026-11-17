import type {
  ChecklistAnswer,
  ChecklistItem,
  FindingSeverity,
  VisitChecklist,
} from "@academorix/oversight-api";

import type { OutboxDraft, OutboxSubject, PhotoPurpose } from "./outbox.ts";
import type { BlobRecord } from "./outbox-store.ts";
import { photoWrite } from "./visit-photos.ts";

/*
 * What a screen puts in the outbox, as pure functions (no React, no storage: the node test runs this file as
 * it is). A screen never calls a write of the visit itself: it asks here for the drafts of what the person did
 * (an answer, a finding, the sign-off, a quick note, each with the photos taken for it), hands them to the
 * engine, and the engine sends them in order. A photo is a child draft of the item it was taken for and its
 * bytes travel beside it as a `BlobRecord`, kept on the device until the file is up.
 *
 * Every draft has the key of its intent: the screen's `useIntentKey` for a form (a press repeated before the
 * page closed is the same item), a fresh one for a tap on an answer.
 */

/** A photo chosen for an item: the bytes, and what the app worked out about them. */
export interface PickedPhoto {
  blob: Blob;
  name: string;
  type: string;
  size: number;
  /** Lower-case hex SHA-256 of the bytes. */
  sha256: string;
}

export interface DraftSet {
  drafts: OutboxDraft[];
  blobs: BlobRecord[];
}

export interface DraftEnv {
  ownerId: string;
  /** A new id for an item or a photo. */
  newId: () => string;
}

export function subjectOf(checklist: VisitChecklist, textKey?: string): OutboxSubject {
  const { academy } = checklist.inspection;
  return {
    academyId: academy.id,
    academyName: academy.name,
    ...(textKey ? { textKey } : {}),
  };
}

/** A name that cannot repeat on one item: the camera's `image.jpg` is the same word every time. */
export function photoName(name: string, id: string): string {
  const at = name.lastIndexOf(".");
  const stem = at > 0 ? name.slice(0, at) : name || "photo";
  const ext = at > 0 ? name.slice(at) : ".jpg";
  return `${stem}-${id.slice(0, 4)}${ext}`;
}

function withPhotos(
  env: DraftEnv,
  parent: OutboxDraft,
  photos: readonly PickedPhoto[],
  purpose: PhotoPurpose,
): DraftSet {
  const drafts: OutboxDraft[] = [parent];
  const blobs: BlobRecord[] = [];
  photos.forEach((photo, index) => {
    const id = env.newId();
    drafts.push({
      id,
      ownerId: env.ownerId,
      inspectionId: parent.inspectionId,
      key: `${parent.key}:photo:${index}`,
      parentId: parent.id,
      subject: parent.subject,
      payload: {
        kind: "photo",
        purpose,
        name: photoName(photo.name, id),
        type: photo.type,
        size: photo.size,
        sha256: photo.sha256,
      },
    });
    blobs.push({ id, ownerId: env.ownerId, blob: photo.blob, sha256: photo.sha256 });
  });
  return { drafts, blobs };
}

export function startDraft(env: DraftEnv, checklist: VisitChecklist, key: string): DraftSet {
  return {
    drafts: [
      {
        id: env.newId(),
        ownerId: env.ownerId,
        inspectionId: checklist.inspection.id,
        key,
        subject: subjectOf(checklist),
        payload: { kind: "start" },
      },
    ],
    blobs: [],
  };
}

/** An answer to an item, keeping the photos the item holds now and adding the ones just taken. */
export function answerDraft(
  env: DraftEnv,
  checklist: VisitChecklist,
  item: ChecklistItem,
  input: {
    answer: ChecklistAnswer;
    /** `undefined` keeps the item's own note. */
    note?: string;
    photos?: readonly PickedPhoto[];
    key: string;
  },
): DraftSet {
  // A photo still waiting on this device has no file yet: it is not "kept", it is sent by its own item.
  const keep = photoWrite(item.photoList.filter((p) => p.fileId || p.state !== "pending"));
  const note = input.note ?? item.note;
  const parent: OutboxDraft = {
    id: env.newId(),
    ownerId: env.ownerId,
    inspectionId: checklist.inspection.id,
    key: input.key,
    subject: subjectOf(checklist, item.textKey),
    payload: {
      kind: "answer",
      itemId: item.id,
      answer: input.answer,
      ...(note !== undefined ? { note } : {}),
      // Photos are named only when the item holds some or one is being added: otherwise the answer leaves
      // them as they are.
      ...(keep.photoFileIds.length || keep.photos.length || input.photos?.length
        ? { keep: { fileIds: keep.photoFileIds, names: keep.photos } }
        : {}),
    },
  };
  return withPhotos(env, parent, input.photos ?? [], "visit_photo");
}

export function findingDraft(
  env: DraftEnv,
  checklist: VisitChecklist,
  item: ChecklistItem,
  input: {
    severity: FindingSeverity;
    what: string;
    photos?: readonly PickedPhoto[];
    key: string;
  },
): DraftSet {
  const parent: OutboxDraft = {
    id: env.newId(),
    ownerId: env.ownerId,
    inspectionId: checklist.inspection.id,
    key: input.key,
    subject: subjectOf(checklist, item.textKey),
    payload: { kind: "finding", itemId: item.id, severity: input.severity, what: input.what },
  };
  return withPhotos(env, parent, input.photos ?? [], "visit_photo");
}

export function closeDraft(
  env: DraftEnv,
  checklist: VisitChecklist,
  input: { signature: "signed" | "declined"; representativeNote?: string; key: string },
): DraftSet {
  return {
    drafts: [
      {
        id: env.newId(),
        ownerId: env.ownerId,
        inspectionId: checklist.inspection.id,
        key: input.key,
        subject: subjectOf(checklist),
        payload: {
          kind: "close",
          signature: input.signature,
          ...(input.representativeNote ? { representativeNote: input.representativeNote } : {}),
        },
      },
    ],
    blobs: [],
  };
}

export function noteDraft(
  env: DraftEnv,
  target: {
    inspectionId: string;
    academy: { id: string; name: OutboxSubject["academyName"] };
  },
  input: { text: string; photo?: PickedPhoto; key: string },
): DraftSet {
  const parent: OutboxDraft = {
    id: env.newId(),
    ownerId: env.ownerId,
    inspectionId: target.inspectionId,
    key: input.key,
    subject: { academyId: target.academy.id, academyName: target.academy.name },
    payload: { kind: "note", text: input.text },
  };
  return withPhotos(env, parent, input.photo ? [input.photo] : [], "quick_note_photo");
}
