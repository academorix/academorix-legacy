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
  DocumentOpenReason,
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

import type { DocumentView } from "../client";
import type { FileInput } from "../platform/files";
import type { Idempotent } from "../idempotency";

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

/** One saved version of a template — the exact text requests on it were signed against. */
export interface TemplateVersionView {
  version: number;
  title: string;
  body: string;
  validForMonths: number | null;
  requiredForRegistration: boolean;
  createdAt: Iso;
  sent: number;
  signed: number;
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

/** A child's document opened from its record (`openDocument`): a link that lasts five minutes. */
export interface OpenedDocument {
  documentId: Id<"document">;
  /** The private link; shown inside the console only, never offered to copy. */
  url: string;
  expiresAt: Iso;
  /** Whether the family's access log got a line (not for the child's own guardian). */
  loggedForFamily: boolean;
}

export interface DocumentsApi {
  documentQueue(query?: {
    state?: DocumentReviewState | "all";
    /** Only records expiring within 30 days or expired. */
    expiring?: boolean;
    athleteId?: Id<"athlete">;
    /** Only the records this person added (a guardian's Documents tab). */
    uploadedBy?: Id<"user">;
  }): Promise<DocumentQueue>;
  /** M2's missing action: return a record to the family with a reason. */
  rejectDocument(
    input: Idempotent & { documentId: Id<"document">; reason: string },
  ): Promise<QueueDocument>;
  /**
   * Open a child's document from its record, reason first (ACA-3225): the reason goes to the
   * child's access log (the guardians read it) and the audit chain before the five-minute
   * private link is returned. A read: never cached, never refetched; each call is a new line.
   */
  openDocument(
    documentId: Id<"document">,
    query: { reason: DocumentOpenReason; note?: string },
  ): Promise<OpenedDocument>;
  /** Fill the record's file slot (guardian for their child, or staff); clears a rejection. */
  attachDocumentFile(
    input: Idempotent & { documentId: Id<"document">; file: FileInput },
  ): Promise<QueueDocument>;
  /** Guardian: their children's documents and forms to sign. */
  myDocuments(): Promise<FamilyDocuments>;
  /** The daily expiry-reminder job, run now (staff). Returns reminders sent. */
  runExpiryReminders(input: Idempotent): Promise<{ sent: number; documents: number }>;

  documentTemplates(query?: { includeArchived?: boolean }): Promise<readonly TemplateView[]>;
  /** Version history, newest first (`documents.templates.manage`). */
  documentTemplateVersions(id: Id<"documentTemplate">): Promise<readonly TemplateVersionView[]>;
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
    /** Only the forms addressed to this signer (a guardian's Documents tab). */
    signerUserId?: Id<"user">;
  }): Promise<readonly SignatureRequestView[]>;
  signatureRequest(id: Id<"signatureRequest">): Promise<SignableDocument>;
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
