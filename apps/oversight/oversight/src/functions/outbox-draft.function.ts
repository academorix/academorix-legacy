import type {
  ChecklistAnswer,
  ChecklistItem,
  ChecklistPackItem,
  FindingSeverity,
  IntegrityLine,
  ItemAnswer,
  LocalizedText,
  PauseReason,
  Representative,
  VisitChecklist,
} from "@academorix/oversight-api";

import type {
  AppEventKind,
  IncidentFields,
  OutboxDraft,
  OutboxSubject,
  PhotoPurpose,
  StampPayload,
} from "./outbox.function.ts";
import type { BlobRecord } from "./outbox-store.function.ts";
import { photoWrite } from "./visit-photos.function.ts";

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

export function subjectOf(
  checklist: VisitChecklist,
  textKey?: string,
  label?: LocalizedText,
): OutboxSubject {
  const { academy } = checklist.inspection;
  return {
    academyId: academy.id,
    academyName: academy.name,
    ...(textKey ? { textKey } : {}),
    ...(label ? { label } : {}),
  };
}

/** The subject of a pack item: its words are the app's (`textKey`) or the pack's own (`text`). */
export function subjectOfPackItem(
  checklist: VisitChecklist,
  item: ChecklistPackItem,
): OutboxSubject {
  return subjectOf(checklist, item.textKey, item.text);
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

/** What a stamp kept on the phone is made of (the outbox's `StampPayload` without its outcome). */
export type StampInput = Omit<StampPayload, "kind" | "outcome">;

/**
 * The proof that goes with a start, a picture or the close: taken while online (the id of the stamp the server
 * answered) or kept on the phone (the stamp is an item of its own, sent first, and the call names its outcome).
 */
export type StampLink = { stampId: string } | { queued: StampInput };

/** The key of the stamp item that belongs to the item with this key: the same intent, so a repeat is the same stamp. */
export const stampKeyOf = (key: string): string => `${key}:stamp`;

/** The stamp item of a call (`start`, `evidence` or `close`): in the lane before the call, under its own derived key. */
export function stampDraft(
  env: DraftEnv,
  checklist: VisitChecklist,
  key: string,
  input: StampInput,
): OutboxDraft {
  return {
    id: env.newId(),
    ownerId: env.ownerId,
    inspectionId: checklist.inspection.id,
    key: stampKeyOf(key),
    subject: subjectOf(checklist),
    payload: { kind: "stamp", ...input },
  };
}

/** What the call's own payload says of its stamp, and the stamp item to put before it when it is kept on the phone. */
function stampParts(
  env: DraftEnv,
  checklist: VisitChecklist,
  key: string,
  link: StampLink | undefined,
): { before: OutboxDraft[]; fields: { stampId?: string; stampKey?: string } } {
  if (!link) return { before: [], fields: {} };
  if ("stampId" in link) return { before: [], fields: { stampId: link.stampId } };
  return {
    before: [stampDraft(env, checklist, key, link.queued)],
    fields: { stampKey: stampKeyOf(key) },
  };
}

export function startDraft(
  env: DraftEnv,
  checklist: VisitChecklist,
  key: string,
  stamp?: StampLink,
): DraftSet {
  const { before, fields } = stampParts(env, checklist, key, stamp);
  return {
    drafts: [
      ...before,
      {
        id: env.newId(),
        ownerId: env.ownerId,
        inspectionId: checklist.inspection.id,
        key,
        subject: subjectOf(checklist),
        payload: { kind: "start", ...fields },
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

/** What a finding needs of its item: an id and its words (an older checklist row, or an item only the pack has). */
export interface FindingTarget {
  id: string;
  textKey?: string;
  label?: LocalizedText;
}

/** An answer by its type, with the pictures it is made of (a picture answer) after it in the outbox. */
export function typedDraft(
  env: DraftEnv,
  checklist: VisitChecklist,
  item: ChecklistPackItem,
  input: {
    packVersionId: string;
    value: ItemAnswer;
    outcome: ChecklistAnswer | null;
    note?: string;
    photos?: readonly PickedPhoto[];
    key: string;
  },
): DraftSet {
  const parent: OutboxDraft = {
    id: env.newId(),
    ownerId: env.ownerId,
    inspectionId: checklist.inspection.id,
    key: input.key,
    subject: subjectOfPackItem(checklist, item),
    payload: {
      kind: "typed",
      itemKey: item.key,
      packVersionId: input.packVersionId,
      value: input.value,
      outcome: input.outcome,
      ...(input.note ? { note: input.note } : {}),
    },
  };
  return withPhotos(env, parent, input.photos ?? [], "visit_photo");
}

/** A picture put on an item as evidence: the photo is its child, sent first. */
export function evidenceDraft(
  env: DraftEnv,
  checklist: VisitChecklist,
  item: ChecklistPackItem,
  input: { photo: PickedPhoto; key: string; stamp?: StampLink },
): DraftSet {
  const { before, fields } = stampParts(env, checklist, input.key, input.stamp);
  const parent: OutboxDraft = {
    id: env.newId(),
    ownerId: env.ownerId,
    inspectionId: checklist.inspection.id,
    key: input.key,
    subject: subjectOfPackItem(checklist, item),
    payload: { kind: "evidence", itemKey: item.key, ...fields },
  };
  const set = withPhotos(env, parent, [input.photo], "visit_photo");
  return { drafts: [...before, ...set.drafts], blobs: set.blobs };
}

export function findingDraft(
  env: DraftEnv,
  checklist: VisitChecklist,
  item: FindingTarget,
  input: {
    severity: FindingSeverity;
    what: string;
    photos?: readonly PickedPhoto[];
    key: string;
    /** The visit's pinned pack: the server then holds the severity to the pack's (raise only). */
    packVersionId?: string;
    /** The severity written is higher than the pack's. */
    raised?: boolean;
  },
): DraftSet {
  const parent: OutboxDraft = {
    id: env.newId(),
    ownerId: env.ownerId,
    inspectionId: checklist.inspection.id,
    key: input.key,
    subject: subjectOf(checklist, item.textKey, item.label),
    payload: {
      kind: "finding",
      itemId: item.id,
      severity: input.severity,
      what: input.what,
      ...(input.packVersionId ? { packVersionId: input.packVersionId } : {}),
      ...(input.raised ? { raised: true } : {}),
    },
  };
  return withPhotos(env, parent, input.photos ?? [], "visit_photo");
}

export function closeDraft(
  env: DraftEnv,
  checklist: VisitChecklist,
  input: {
    signature: "signed" | "declined";
    receipt?: "received" | "declined" | "refused";
    representative?: Representative;
    handPhone?: boolean;
    representativeNote?: string;
    integrity?: IntegrityLine;
    key: string;
    stamp?: StampLink;
  },
): DraftSet {
  const { before, fields } = stampParts(env, checklist, input.key, input.stamp);
  return {
    drafts: [
      ...before,
      {
        id: env.newId(),
        ownerId: env.ownerId,
        inspectionId: checklist.inspection.id,
        key: input.key,
        subject: subjectOf(checklist),
        payload: {
          kind: "close",
          signature: input.signature,
          ...(input.receipt ? { receipt: input.receipt } : {}),
          ...(input.representative ? { representative: input.representative } : {}),
          ...(input.handPhone ? { handPhone: true } : {}),
          ...(input.representativeNote ? { representativeNote: input.representativeNote } : {}),
          ...(input.integrity ? { integrity: input.integrity } : {}),
          ...fields,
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

/* ----------------------------------------------------------------------- visit mode and additions */

/** A finding outside the checklist: the standard (or `other`), the pin and the two ticks, its photos after it. */
export function additionDraft(
  env: DraftEnv,
  checklist: VisitChecklist,
  input: {
    standardKey: string;
    severity: FindingSeverity;
    what: string;
    space?: { x: number; y: number };
    fixedWhileThere?: boolean;
    academyTold?: boolean;
    photos?: readonly PickedPhoto[];
    key: string;
  },
): DraftSet {
  const parent: OutboxDraft = {
    id: env.newId(),
    ownerId: env.ownerId,
    inspectionId: checklist.inspection.id,
    key: input.key,
    subject: subjectOf(checklist),
    payload: {
      kind: "addition",
      standardKey: input.standardKey,
      severity: input.severity,
      what: input.what,
      ...(input.space ? { space: input.space } : {}),
      ...(input.fixedWhileThere !== undefined ? { fixedWhileThere: input.fixedWhileThere } : {}),
      ...(input.academyTold !== undefined ? { academyTold: input.academyTold } : {}),
    },
  };
  return withPhotos(env, parent, input.photos ?? [], "visit_photo");
}

/** The app left or came back: an item of the visit's lane with the device's time and sequence, sent in order. */
export function eventDraft(
  env: DraftEnv,
  checklist: VisitChecklist,
  input: { event: AppEventKind; key: string },
): DraftSet {
  return {
    drafts: [
      {
        id: env.newId(),
        ownerId: env.ownerId,
        inspectionId: checklist.inspection.id,
        key: input.key,
        subject: subjectOf(checklist),
        payload: { kind: "event", event: input.event },
      },
    ],
    blobs: [],
  };
}

/** A pause with its reason: the clock stops at the press, whenever the call arrives. */
export function pauseDraft(
  env: DraftEnv,
  checklist: VisitChecklist,
  input: { reason: PauseReason; key: string },
): DraftSet {
  return {
    drafts: [
      {
        id: env.newId(),
        ownerId: env.ownerId,
        inspectionId: checklist.inspection.id,
        key: input.key,
        subject: subjectOf(checklist),
        payload: { kind: "pause", reason: input.reason },
      },
    ],
    blobs: [],
  };
}

export function resumeDraft(
  env: DraftEnv,
  checklist: VisitChecklist,
  input: { key: string },
): DraftSet {
  return {
    drafts: [
      {
        id: env.newId(),
        ownerId: env.ownerId,
        inspectionId: checklist.inspection.id,
        key: input.key,
        subject: subjectOf(checklist),
        payload: { kind: "resume" },
      },
    ],
    blobs: [],
  };
}

/** An incident as the form made it (structured, no person): kept on the phone and sent in order. */
export function incidentDraft(
  env: DraftEnv,
  checklist: VisitChecklist,
  input: { incident: IncidentFields; key: string },
): DraftSet {
  return {
    drafts: [
      {
        id: env.newId(),
        ownerId: env.ownerId,
        inspectionId: checklist.inspection.id,
        key: input.key,
        subject: subjectOf(checklist),
        payload: { kind: "incident", incident: input.incident },
      },
    ],
    blobs: [],
  };
}
