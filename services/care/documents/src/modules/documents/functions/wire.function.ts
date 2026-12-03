/*
 * The shapes the documents endpoints answer with. Types only: the typed client names them, so each
 * keeps its name and its fields (they used to be declared in api.ts).
 */

export interface QueueDocumentWire {
  id: string;
  athleteId: string;
  athleteName: string;
  type: string;
  typeLabel: string;
  label: string | null;
  expiresOn: string | null;
  daysToExpiry: number | null;
  status: string;
  state: string;
  uploadedByName: string;
  uploadedAt: string;
  rejection: { rejectedBy: string; rejectedAt: string; reason: string } | null;
  rejectedByName: string | null;
  file: {
    id: string;
    name: string;
    mime: string;
    sizeBytes: number;
    sha256: string | null;
    storage: string;
    url: string | null;
    uploadedBy: string;
    uploadedAt: string;
  } | null;
  remindersSent: number[];
  issuedOn: string | null;
  /** "" for a row mirrored before details travelled on the event (filled on its next change). */
  uploadedBy: string;
  verifiedBy: string | null;
  verifiedByName: string | null;
  verifiedAt: string | null;
  fileId: string | null;
  archivedAt: string | null;
  /** The record that replaced this one (people's replace); null while it is current. */
  replacedById: string | null;
  /** "•••• 5678" — the full number stays in people. */
  numberMasked: string | null;
  /** The caller may edit the record (staff with documents.manage; the family until verified). */
  canEdit: boolean;
}

export interface DocumentQueueWire {
  rows: QueueDocumentWire[];
  counts: {
    pending: number;
    rejected: number;
    verified: number;
    expiring: number;
    expired: number;
  };
  canReview: boolean;
}

export interface TemplateWire {
  id: string;
  kind: string;
  title: string;
  body: string;
  version: number;
  validForMonths: number | null;
  requiredForRegistration: boolean;
  status: string;
  updatedBy: string;
  updatedAt: string;
  updatedByName: string;
  stats: { sent: number; signed: number; pending: number };
  canEdit: boolean;
}

export interface TemplateVersionWire {
  version: number;
  title: string;
  body: string;
  validForMonths: number | null;
  requiredForRegistration: boolean;
  createdAt: string;
  /** Requests sent on this version / signed. */
  sent: number;
  signed: number;
}

export interface SignatureWire {
  signerName: string;
  typedName: string;
  drawnSvgPath: string;
  signedAt: string;
  documentHash: string;
}

export interface SignatureRequestWire {
  id: string;
  templateId: string;
  templateVersion: number;
  athleteId: string;
  signerUserIds: string[];
  status: string;
  requestedBy: string;
  requestedAt: string;
  dueOn: string | null;
  declineReason: string | null;
  validUntil: string | null;
  templateTitle: string;
  templateKind: string;
  athleteName: string;
  signerNames: string[];
  requestedByName: string;
  effectiveStatus: string;
  signature: SignatureWire | null;
  signBlocked: string | null;
  canCancel: boolean;
}

export interface SignableDocumentWire extends SignatureRequestWire {
  text: string;
  documentHash: string;
  signerName: { firstName: string; lastName: string } | null;
}

/**
 * A child's document opened from its record, reason first (ACA-3225, `openDocument`): a private
 * link that lasts five minutes. Never cached by a client, never shown as a link to copy.
 */
export interface OpenedDocumentWire {
  documentId: string;
  /** The signed link to the file (private bucket). */
  url: string;
  /** When the link stops working (five minutes after the open). */
  expiresAt: string;
  /** Whether the family's access log got a line (not when the reader is the child's guardian or the child). */
  loggedForFamily: boolean;
}
