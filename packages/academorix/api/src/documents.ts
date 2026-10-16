/**
 * Documents & e-signature — the API contract. On top of M2's document records:
 *
 * - file slots (`services/platform/files`: private bucket, signed URLs) on any record;
 * - a verification queue with **verify** (M2's `verifyDocument`) and **reject** (a reason
 *   the family sees; editing or attaching a new file puts it back in the queue);
 * - expiry reminders at 30 / 14 / 7 / 0 days (a daily job; `runExpiryReminders` runs it now);
 * - a template library of waivers / consent forms, sent to guardians for e-signature:
 *   typed name + drawn signature (SVG path), timestamp, signer and a SHA-256 of the exact
 *   text signed. Every signature is audited.
 *
 * Permissions (`@academorix/iam`): `documents.manage` reviews, `documents.upload` (guardians,
 * own children) attaches, `documents.templates.manage` edits templates,
 * `documents.signatures.send` sends, `documents.sign` (guardians, own children) signs.
 */
import type {
  DocumentRejection,
  DocumentReviewState,
  DocumentTemplate,
  Id,
  Iso,
  IsoDate,
  SignatureRequest,
  SignatureRequestStatus,
  StoredFile,
  TemplateDraft,
} from "@academorix/domain";

import type { DocumentView } from "./client";
import type { FileInput } from "./files";

/** A signed form as a file: `content` is the base64 of the PDF (the console saves it, the app shares it). */
export interface SignedFormFile {
  filename: string;
  contentType: "application/pdf";
  content: string;
}

interface Idempotent {
  idempotencyKey: string;
}

export interface QueueDocument extends DocumentView {
  athleteName: string;
  state: DocumentReviewState;
  rejection: DocumentRejection | null;
  rejectedByName: string | null;
  file: StoredFile | null;
  /** Reminders already sent for this record (days before expiry). */
  remindersSent: readonly number[];
}

export interface DocumentQueue {
  rows: readonly QueueDocument[];
  counts: {
    pending: number;
    rejected: number;
    verified: number;
    expiring: number;
    expired: number;
  };
  canReview: boolean;
}

export interface FamilyDocuments {
  children: readonly {
    athleteId: Id<"athlete">;
    name: string;
    documents: readonly QueueDocument[];
  }[];
  signatures: readonly SignatureRequestView[];
  /** Needs the family: rejected documents + forms to sign. */
  actionCount: number;
}

export interface TemplateView extends DocumentTemplate {
  updatedByName: string;
  /** Requests on the current version: sent / signed. */
  stats: { sent: number; signed: number; pending: number };
  canEdit: boolean;
}

export interface SignatureRequestView extends Omit<SignatureRequest, "signature"> {
  templateTitle: string;
  templateKind: DocumentTemplate["kind"];
  athleteName: string;
  signerNames: readonly string[];
  requestedByName: string;
  /** Lapsed pending / signed requests read as `expired`. */
  effectiveStatus: SignatureRequestStatus;
  signature: {
    signerName: string;
    typedName: string;
    drawnSvgPath: string;
    signedAt: Iso;
    documentHash: string;
  } | null;
  /** Null when the caller may sign now. */
  signBlocked: string | null;
  canCancel: boolean;
}

export interface SignableDocument extends SignatureRequestView {
  /** The filled text the signer reads — its SHA-256 (with the ids) is what's signed. */
  text: string;
  /** Hash the signer will bind to, shown on the form ("Document fingerprint"). */
  documentHash: string;
  signerName: { firstName: string; lastName: string } | null;
}

export interface DocumentsApi {
  documentQueue(query?: {
    state?: DocumentReviewState | "all";
    /** Only records expiring within 30 days or expired. */
    expiring?: boolean;
    athleteId?: Id<"athlete">;
  }): Promise<DocumentQueue>;
  /** M2's missing action: return a record to the family with a reason. */
  rejectDocument(
    input: Idempotent & { documentId: Id<"document">; reason: string },
  ): Promise<QueueDocument>;
  /** Fill the record's file slot (guardian for their child, or staff); clears a rejection. */
  attachDocumentFile(
    input: Idempotent & { documentId: Id<"document">; file: FileInput },
  ): Promise<QueueDocument>;
  /** Guardian: their children's documents and forms to sign. */
  myDocuments(): Promise<FamilyDocuments>;
  /** The daily expiry-reminder job, run now (staff). Returns reminders sent. */
  runExpiryReminders(input: Idempotent): Promise<{ sent: number; documents: number }>;

  documentTemplates(query?: { includeArchived?: boolean }): Promise<readonly TemplateView[]>;
  /** Create, or save a new version of, a template (signed requests keep their version). */
  saveDocumentTemplate(
    input: Idempotent &
      TemplateDraft & { templateId?: Id<"documentTemplate">; status?: "active" | "archived" },
  ): Promise<TemplateView>;
  sendForSignature(
    input: Idempotent & {
      templateId: Id<"documentTemplate">;
      athleteIds: readonly Id<"athlete">[];
      dueOn?: IsoDate | null;
    },
  ): Promise<{
    sent: readonly SignatureRequestView[];
    skipped: readonly { athleteId: Id<"athlete">; reason: string }[];
  }>;
  signatureRequests(query?: {
    status?: SignatureRequestStatus | "all";
    athleteId?: Id<"athlete">;
    templateId?: Id<"documentTemplate">;
  }): Promise<readonly SignatureRequestView[]>;
  signatureRequest(id: Id<"signatureRequest">): Promise<SignableDocument>;
  /**
   * The signed copy as a PDF (English or Arabic), for the guardians the request was addressed to
   * and `documents.signatures.send` staff; only a signed request has one. Rebuilt from the
   * immutable signature, never stored; each download is audited.
   */
  signedFormPdf(input: {
    requestId: Id<"signatureRequest">;
    lang?: "en" | "ar";
  }): Promise<SignedFormFile>;
  signDocument(
    input: Idempotent & {
      requestId: Id<"signatureRequest">;
      typedName: string;
      drawnSvgPath: string;
      agreed: boolean;
      /** "iOS 26 · iPhone" — hashed, never stored raw. */
      deviceHint?: string | null;
    },
  ): Promise<SignatureRequestView>;
  declineSignature(
    input: Idempotent & { requestId: Id<"signatureRequest">; reason: string },
  ): Promise<SignatureRequestView>;
  cancelSignatureRequest(
    input: Idempotent & { requestId: Id<"signatureRequest"> },
  ): Promise<SignatureRequestView>;
}
