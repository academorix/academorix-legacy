/** Status words and tones for documents and signature requests (shared by the list and the sign screen). */
import type { DocumentReviewState, SignatureRequestStatus } from "@academorix/domain";

import type { Tone } from "@/src/components/ui/pill";
import type { AcademorixMessageKey } from "@/src/types/message.type";

export const DOCUMENT_STATE_TONE: Record<DocumentReviewState, Tone> = {
  pending: "info",
  verified: "success",
  rejected: "warning",
};

export const DOCUMENT_REVIEW_LABEL: Record<DocumentReviewState, AcademorixMessageKey> = {
  pending: "mobile.documents.review.pending",
  verified: "mobile.documents.review.verified",
  rejected: "mobile.documents.review.rejected",
};

export const SIGNATURE_LABEL: Record<SignatureRequestStatus, AcademorixMessageKey> = {
  pending: "mobile.documents.signature.pending",
  signed: "mobile.documents.signature.signed",
  declined: "mobile.labels.state.declined",
  expired: "mobile.labels.state.expired",
  cancelled: "mobile.labels.state.cancelled",
};
