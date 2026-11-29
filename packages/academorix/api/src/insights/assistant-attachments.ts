import {
  ASSISTANT_ATTACHMENT_MAX_BYTES,
  ASSISTANT_ATTACHMENT_TYPES,
  MAX_ASSISTANT_ATTACHMENTS,
  assistantAttachmentProblem,
  type AssistantAttachmentRefusal,
} from "@academorix/domain";

import { isApiError, stableErrorCode } from "../core/errors";
import { isUploadsUnavailable, mimeOf, type FileStatus } from "../platform/files";

/*
 * The assistant composer's attachments (ACA-1513), pure and shared by the console panel and the
 * mobile sheet (assistant-attachments.test.ts). The person picks images or PDFs; each one becomes a
 * chip that uploads to the files service (purpose `assistant_attachment`, private bucket, virus
 * scan), then waits for the scan. A question carries the ids of clean files only; the server
 * checks every file again and answers a typed refusal (`assistant_attachment_*`) that the apps
 * show inline, under the question, in their own words (`ai.attach.notice.<notice>`).
 *
 * The limits are the server's own rule (`assistantAttachmentProblem`, `MAX_ASSISTANT_ATTACHMENTS`
 * in `@academorix/domain`): the composer never decides wider. Names and sizes stay in the screen's
 * memory for the question's bubble; nothing here stores them.
 */

/** Why an attachment can't go with a question: one word, shown as `ai.attach.notice.<word>`. */
export type AttachmentNotice =
  /** Not an image (JPEG, PNG, WebP) or a PDF. */
  | "type"
  /** Over 10 MB. */
  | "size"
  /** More than five files on one question. */
  | "count"
  /** Failed the virus scan, or could not be scanned, and was removed. */
  | "scan"
  /** Still being checked for viruses. */
  | "notReady"
  /** A health, safeguarding or records file: never read by AI. */
  | "restricted"
  /** Gone (removed a day after upload) or not the person's own. */
  | "notFound"
  /** A child the question is about has no AI yes from their family. */
  | "consent"
  /** A web question can't carry files. */
  | "web"
  /** Not on for this academy's plan, or the provider can't read files. */
  | "unavailable"
  /** This environment can't scan uploads yet (ACA-2192). */
  | "scanUnavailable"
  /** The upload didn't go through (network); try again. */
  | "upload";

export const ATTACHMENT_NOTICES: readonly AttachmentNotice[] = [
  "type",
  "size",
  "count",
  "scan",
  "notReady",
  "restricted",
  "notFound",
  "consent",
  "web",
  "unavailable",
  "scanUnavailable",
  "upload",
];

const REFUSAL_NOTICE: Readonly<Record<AssistantAttachmentRefusal, AttachmentNotice>> = {
  assistant_attachment_not_found: "notFound",
  assistant_attachment_restricted: "restricted",
  assistant_attachment_not_ready: "notReady",
  assistant_attachment_type: "type",
  assistant_attachment_too_large: "size",
  assistant_attachment_too_many: "count",
  assistant_attachment_consent: "consent",
  assistant_attachment_web: "web",
  assistant_attachments_unavailable: "unavailable",
};

/** The notice for a server code: the assistant's typed refusals and the upload slot's type rule. */
export function attachmentNoticeOf(code: string | undefined | null): AttachmentNotice | null {
  if (!code) return null;
  if (Object.hasOwn(REFUSAL_NOTICE, code))
    return REFUSAL_NOTICE[code as AssistantAttachmentRefusal];
  if (code === "files_assistant_attachment_type") return "type";
  return null;
}

/** The file types the picker offers (the native input's `accept`, the picker's filter). */
export const ASSISTANT_ATTACHMENT_ACCEPT: readonly string[] = Object.keys(
  ASSISTANT_ATTACHMENT_TYPES,
);

/** What the composer shows about the limits: the server's own numbers. */
export const ASSISTANT_ATTACHMENT_LIMITS = {
  types: ASSISTANT_ATTACHMENT_ACCEPT,
  maxBytes: ASSISTANT_ATTACHMENT_MAX_BYTES,
  maxFiles: MAX_ASSISTANT_ATTACHMENTS,
} as const;

/** Where one chip stands. */
export type AttachmentState = "uploading" | "scanning" | "ready" | "failed";

export interface AttachmentDraft {
  /** The chip's own key (never sent). */
  key: string;
  name: string;
  mime: string;
  sizeBytes: number;
  state: AttachmentState;
  /** 0 to 1 while uploading. */
  progress: number;
  /** The files service's id once the slot was issued. */
  fileId: string | null;
  /** Why it failed, in our words; null with `message` for a failure we have no word for. */
  notice: AttachmentNotice | null;
  /** The server's own words for a failure with no notice (AGENTS.md rule 4). */
  message: string | null;
}

/** A picked file as the browser or the phone describes it. */
export interface PickedFile {
  name: string;
  type: string;
  size: number;
}

/**
 * The files a question may still take (the attach button is off at none). Failed chips do not
 * count: the person removes them.
 */
export function attachmentRoom(drafts: readonly AttachmentDraft[]): number {
  return Math.max(0, MAX_ASSISTANT_ATTACHMENTS - drafts.filter((d) => d.state !== "failed").length);
}

/**
 * The picked files the composer may upload, and a failed chip for each refused one (type, size,
 * or past the five a question carries). `held` is the chips already there.
 */
export function admitAttachments<F extends PickedFile>(
  held: readonly AttachmentDraft[],
  picked: readonly F[],
  keyOf: (f: F, i: number) => string,
): { accepted: { file: F; draft: AttachmentDraft }[]; refused: AttachmentDraft[] } {
  let room = attachmentRoom(held);
  const accepted: { file: F; draft: AttachmentDraft }[] = [];
  const refused: AttachmentDraft[] = [];
  picked.forEach((f, i) => {
    const mime = mimeOf(f);
    const base = {
      key: keyOf(f, i),
      name: f.name.trim() || "file",
      mime,
      sizeBytes: f.size,
      progress: 0,
      fileId: null,
      message: null,
    };
    const problem = assistantAttachmentProblem({ mime, sizeBytes: f.size });
    const notice: AttachmentNotice | null = problem
      ? (attachmentNoticeOf(problem) ?? "type")
      : room <= 0
        ? "count"
        : null;
    if (notice) {
      refused.push({ ...base, state: "failed", notice });
      return;
    }
    room -= 1;
    accepted.push({ file: f, draft: { ...base, state: "uploading", notice: null } });
  });
  return { accepted, refused };
}

export type AttachmentAction =
  | { t: "add"; drafts: readonly AttachmentDraft[] }
  | { t: "progress"; key: string; fraction: number }
  | { t: "uploaded"; key: string; fileId: string; status: FileStatus }
  | { t: "scanned"; key: string; status: FileStatus }
  | { t: "failed"; key: string; notice: AttachmentNotice | null; message?: string | null }
  | { t: "remove"; key: string }
  | { t: "clear" };

/** A stored file's status as the chip's state (and why, for a scan that failed). */
function fromStatus(status: FileStatus): Pick<AttachmentDraft, "state" | "notice"> {
  if (status === "clean") return { state: "ready", notice: null };
  if (status === "infected" || status === "unscannable") return { state: "failed", notice: "scan" };
  return { state: "scanning", notice: null };
}

/** The chips after one event (an upload's progress, its scan, the person's remove). */
export function attachmentsReducer(
  drafts: readonly AttachmentDraft[],
  a: AttachmentAction,
): AttachmentDraft[] {
  const patch = (key: string, p: Partial<AttachmentDraft>) =>
    drafts.map((d) => (d.key === key ? { ...d, ...p } : d));
  switch (a.t) {
    case "add":
      return [...drafts, ...a.drafts];
    case "progress":
      return drafts.map((d) =>
        d.key === a.key && d.state === "uploading"
          ? { ...d, progress: Math.min(1, Math.max(d.progress, a.fraction)) }
          : d,
      );
    case "uploaded":
      return patch(a.key, { fileId: a.fileId, progress: 1, ...fromStatus(a.status) });
    case "scanned":
      return patch(a.key, fromStatus(a.status));
    case "failed":
      return patch(a.key, {
        state: "failed",
        notice: a.notice,
        message: a.notice ? null : (a.message ?? null),
      });
    case "remove":
      return drafts.filter((d) => d.key !== a.key);
    case "clear":
      return [];
  }
}

/** Why a failed upload failed: our word for a known code, else the server's own words. */
export function attachmentFailure(e: unknown): {
  notice: AttachmentNotice | null;
  message: string | null;
} {
  if (isUploadsUnavailable(e)) return { notice: "scanUnavailable", message: null };
  const notice = attachmentNoticeOf(stableErrorCode(e));
  if (notice) return { notice, message: null };
  if (isApiError(e) && e.code !== "unavailable" && e.message)
    return { notice: null, message: e.message };
  return { notice: "upload", message: null };
}

/** Why Send waits for the files (see `attachmentsToSend`). */
export type AttachmentsBlocked = "busy" | "failed" | "web";

/**
 * What a question may carry now: the clean files' ids, or why Send waits — `busy` while a file is
 * uploading or being checked, `failed` while a refused chip is still there (the person removes it
 * first, so nothing is sent without the file they think is attached), `web` while "Search the
 * web" is on with files attached (a web question never carries files; the server refuses it too).
 */
export function attachmentsToSend(
  drafts: readonly AttachmentDraft[],
  opts: { web?: boolean } = {},
): {
  ids: string[];
  blocked: AttachmentsBlocked | null;
} {
  if (drafts.some((d) => d.state === "uploading" || d.state === "scanning"))
    return { ids: [], blocked: "busy" };
  if (drafts.some((d) => d.state === "failed")) return { ids: [], blocked: "failed" };
  if (opts.web && drafts.length) return { ids: [], blocked: "web" };
  return { ids: drafts.flatMap((d) => (d.fileId ? [d.fileId] : [])), blocked: null };
}

/** The catalogue key of a chip's state line (`ai.attach.state.<state>`). */
export const attachmentStateKey = (state: AttachmentState) => `ai.attach.state.${state}` as const;

/** The catalogue key of a notice (`ai.attach.notice.<notice>`, size and count from the limits). */
export const attachmentNoticeKey = (notice: AttachmentNotice) =>
  `ai.attach.notice.${notice}` as const;

/** The line beside Send while it waits for the files. */
export const attachmentWaitKey = (blocked: AttachmentsBlocked) =>
  blocked === "web" ? attachmentNoticeKey("web") : (`ai.attach.wait.${blocked}` as const);

/**
 * The words under a failed chip: our notice when we have one, else the server's own words
 * (AGENTS.md rule 4), else the upload notice. A chip that has not failed says nothing.
 */
export function attachmentProblem(
  d: Pick<AttachmentDraft, "state" | "notice" | "message">,
): { notice: AttachmentNotice; message: null } | { notice: null; message: string } | null {
  if (d.state !== "failed") return null;
  if (d.notice) return { notice: d.notice, message: null };
  if (d.message) return { notice: null, message: d.message };
  return { notice: "upload", message: null };
}

/** A sent question's attachment, as its bubble shows it (in memory only, never stored). */
export interface TurnAttachment {
  name: string;
  mime: string;
  sizeBytes: number;
}

/** The ready chips as the sent bubble's attachments. */
export const turnAttachmentsOf = (drafts: readonly AttachmentDraft[]): TurnAttachment[] =>
  drafts
    .filter((d) => d.state === "ready")
    .map((d) => ({ name: d.name, mime: d.mime, sizeBytes: d.sizeBytes }));

/** Whole percent of an upload, for "Uploading… 40%". */
export const attachmentPercent = (d: Pick<AttachmentDraft, "progress">): number =>
  Math.round(Math.min(1, Math.max(0, d.progress)) * 100);

/** An image the chip may preview locally (a PDF shows its icon). */
export const isImageAttachment = (mime: string): boolean => mime.startsWith("image/");
