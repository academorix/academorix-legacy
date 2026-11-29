import { MAX_FILE_BYTES } from "../documents/files";
import { isId } from "../core/ids";

/*
 * Attachments in the assistant chat (ACA-1513, CTO decision 26 Nov 2026). A person may attach up to
 * five images or PDFs to one question. Each one is uploaded to `services/platform/files` with the
 * `assistant_attachment` purpose (private bucket, virus scan, signed URLs only) and the question
 * carries the file ids only. The engine signs a short-lived URL for each clean file for that one
 * model step and sends it to the provider; nothing keeps the bytes, the file name or the URL.
 *
 * Refused, server-side on the file id, before anything is spent:
 * - a file of any other purpose, or one attached to a record (a care-service file — safety,
 *   medical, documents, messaging — or a file tagged medical or safeguarding is never read by AI);
 * - a file whose bytes match a care-service or special-category file of the academy;
 * - a file not scanned clean, of another type, or over the size of the document slot;
 * - more than five files, or a question about a child without an AI "yes" from the family.
 *
 * Pure: shared by the files service, the assistant service and the clients.
 */

/** The upload purpose of a file attached to an assistant question. */
export const ASSISTANT_ATTACHMENT_PURPOSE = "assistant_attachment";

/** The file types the assistant reads: the document slot's images and PDFs, without HEIC. */
export const ASSISTANT_ATTACHMENT_TYPES: Readonly<Record<string, string>> = {
  "application/pdf": "PDF",
  "image/jpeg": "JPEG image",
  "image/png": "PNG image",
  "image/webp": "WebP image",
};

/** The most files one question carries. */
export const MAX_ASSISTANT_ATTACHMENTS = 5;

/** The largest attachment: the same 10 MB as the document slot. */
export const ASSISTANT_ATTACHMENT_MAX_BYTES = MAX_FILE_BYTES;

/**
 * How long an attachment is kept: the question it goes with, a regenerate of it, nothing more.
 * The files service removes the object and its row after this (the export purge queue).
 */
export const ASSISTANT_ATTACHMENT_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * Upload purposes held by the care services (safety, medical, documents, messaging): a file of
 * any of these is never read by AI, whoever uploaded it.
 */
export const CARE_SERVICE_FILE_PURPOSES: readonly string[] = [
  // safety
  "pickup_photo",
  "incident_attachment",
  "safeguarding_evidence",
  "staff_credential",
  // medical
  "medical_media",
  // documents
  "document",
  "signature",
  "template",
  // messaging
  "message",
];

/** Purposes whose files are special category by their purpose (medical, safeguarding, injury). */
export const SPECIAL_CATEGORY_FILE_PURPOSES: readonly string[] = [
  "medical_media",
  "safeguarding_evidence",
  "incident_attachment",
];

/** Why an attachment (or the attachments of a question) is refused: a stable error code each. */
export type AssistantAttachmentRefusal =
  | "assistant_attachment_not_found"
  | "assistant_attachment_restricted"
  | "assistant_attachment_not_ready"
  | "assistant_attachment_type"
  | "assistant_attachment_too_large"
  | "assistant_attachment_too_many"
  | "assistant_attachment_consent"
  | "assistant_attachment_web"
  | "assistant_attachments_unavailable";

/** The English sentence for each refusal (clients show `error.code.<code>` in the app's language). */
export const ASSISTANT_ATTACHMENT_MESSAGE: Readonly<Record<AssistantAttachmentRefusal, string>> = {
  assistant_attachment_not_found: "This attachment is no longer available. Attach it again",
  assistant_attachment_restricted:
    "Academorix AI can't read this file. Health, safeguarding and records files stay out of AI",
  assistant_attachment_not_ready: "This file hasn't passed the virus check yet. Try again shortly",
  assistant_attachment_type: "Attach a PDF or an image (JPEG, PNG or WebP)",
  assistant_attachment_too_large: "Attachments can be up to 10 MB",
  assistant_attachment_too_many: `Attach up to ${MAX_ASSISTANT_ATTACHMENTS} files to a question`,
  assistant_attachment_consent:
    "Attachments need an AI yes from the family of every child the question is about",
  assistant_attachment_web: "A web question can't carry attachments",
  assistant_attachments_unavailable: "Attachments aren't available for Academorix AI here",
};

/** The type and size rule for one attachment (client and server); null when it may be attached. */
export function assistantAttachmentProblem(f: {
  mime: string;
  sizeBytes: number;
}): "assistant_attachment_type" | "assistant_attachment_too_large" | null {
  if (!ASSISTANT_ATTACHMENT_TYPES[f.mime]) return "assistant_attachment_type";
  if (!Number.isSafeInteger(f.sizeBytes) || f.sizeBytes <= 0) return "assistant_attachment_type";
  if (f.sizeBytes > ASSISTANT_ATTACHMENT_MAX_BYTES) return "assistant_attachment_too_large";
  return null;
}

/** What the files service knows about one file named as an attachment (no name, no URL). */
export interface AttachmentFileFacts {
  purpose: string;
  /** Null until a service attached the file to one of its records. */
  ownerId: string | null;
  uploadedBy: string;
  status: string;
  mime: string;
  sizeBytes: number;
  /** The bytes match a care-service or special-category file of the academy (server's hash). */
  matchesRestricted: boolean;
}

/**
 * The verdict on one file named as an attachment by `callerId`: null when the assistant may send
 * it, else why not. Someone else's file, or none, answers not found (nothing says it exists).
 */
export function assistantAttachmentVerdict(
  f: AttachmentFileFacts | null,
  callerId: string,
): AssistantAttachmentRefusal | null {
  if (!f || f.uploadedBy !== callerId) return "assistant_attachment_not_found";
  if (
    f.purpose !== ASSISTANT_ATTACHMENT_PURPOSE ||
    CARE_SERVICE_FILE_PURPOSES.includes(f.purpose) ||
    SPECIAL_CATEGORY_FILE_PURPOSES.includes(f.purpose) ||
    f.ownerId !== null ||
    f.matchesRestricted
  )
    return "assistant_attachment_restricted";
  if (f.status !== "clean") return "assistant_attachment_not_ready";
  return assistantAttachmentProblem(f);
}

/**
 * The file ids a question carries: strings that look like file ids, each once, at most five.
 * Anything else is refused (`assistant_attachment_too_many` / `assistant_attachment_not_found`).
 */
export function attachmentIdsOf(
  v: unknown,
):
  | { ok: true; ids: string[] }
  | { ok: false; code: "assistant_attachment_too_many" | "assistant_attachment_not_found" } {
  if (v === undefined || v === null) return { ok: true, ids: [] };
  if (!Array.isArray(v)) return { ok: false, code: "assistant_attachment_not_found" };
  const ids = [...new Set(v)];
  if (ids.length > MAX_ASSISTANT_ATTACHMENTS)
    return { ok: false, code: "assistant_attachment_too_many" };
  if (ids.some((x) => typeof x !== "string" || x.length > 64 || !isId("file", x)))
    return { ok: false, code: "assistant_attachment_not_found" };
  return { ok: true, ids: ids as string[] };
}

/**
 * The family gate (C9): every child the question is about must have an AI "yes". `about` are the
 * children a question with attachments concerns (the athlete on screen; for a guardian, each of
 * their children), `allowed` the ones whose Consent Centre allows Academorix AI.
 */
export function attachmentConsentRefusal(
  about: readonly string[],
  allowed: ReadonlySet<string>,
): "assistant_attachment_consent" | null {
  return about.every((id) => allowed.has(id)) ? null : "assistant_attachment_consent";
}
