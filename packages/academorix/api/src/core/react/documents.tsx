import type { DocumentOpenReason, DocumentReviewState, Id } from "@academorix/domain";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import type { AcademorixClient } from "../client";
import { endpointKeys } from "../generated/query-keys";
import { useApi } from "./api-context";
import { useIdempotentWrite } from "./idempotent-write";

import { useDocumentTemplateList } from "../generated/hooks/documents";

/*
 * Documents & e-signature hooks. Reads sit under "documents"; a write refreshes documents
 * plus M2's athlete reads (a record's state changed), the approvals inbox and the audit log.
 *
 * Generated (ACA-183): 6 reads and 8 writes come from `generated/hooks/documents.ts`
 * (`pnpm gen:hooks`; resource "documents" in services/endpoints.json, the "documents" domain of
 * hooks.config.json). Each read is keyed ["documents", <name>, params]; a write refreshes
 * "documents" and the roots it listed before (athlete, admin, frontDesk, family, audit,
 * notifications). `documentsKeys` below are the hand-shaped keys the console's own queue query
 * still uses; every one sits under "documents", so a write refreshes it. This file keeps the
 * names and arguments screens import.
 *
 * Stays here, with its reason:
 *   - `useAttachDocumentFile`: the registry's file endpoint is the upload flow (request, signed
 *     PUT, complete, attach), which one registry entry cannot describe.
 *   - `useOpenDocument` (ACA-3225): opening a child's document, reason first, is a GET taken on a
 *     press (a GET as a mutation): every call is a line in the child's access log, so it is never
 *     cached, retried or refetched, and no write's refresh may run it again.
 */

export {
  useDocumentQueue,
  useDocumentTemplateVersions,
  useMyDocuments,
  useSignatureRequest,
  useSignatureRequests,
  useRejectDocumentMutation as useRejectDocument,
  useReplaceDocumentMutation as useReplaceDocument,
  useRunExpiryRemindersMutation as useRunExpiryReminders,
  useSaveDocumentTemplateMutation as useSaveDocumentTemplate,
  useSendForSignatureMutation as useSendForSignature,
  useSignDocumentMutation as useSignDocument,
  useDeclineSignatureMutation as useDeclineSignature,
  useCancelSignatureRequestMutation as useCancelSignatureRequest,
} from "../generated/hooks/documents";

export const useDocumentTemplates = (includeArchived = false, enabled = true) =>
  useDocumentTemplateList({ includeArchived }, enabled);

export const documentsKeys = {
  queue: (
    state: DocumentReviewState | "all" = "all",
    expiring = false,
    athleteId = "",
    uploadedBy = "",
  ) => ["documents", "queue", state, expiring, athleteId, uploadedBy] as const,
  mine: () => ["documents", "mine"] as const,
  templates: (archived = false) => ["documents", "templates", archived] as const,
  versions: (templateId: string) => ["documents", "templates", "versions", templateId] as const,
  requests: (status = "all", athleteId = "", templateId = "", signerUserId = "") =>
    ["documents", "requests", status, athleteId, templateId, signerUserId] as const,
  request: (id: string) => ["documents", "request", id] as const,
};

function useDocumentsWrite<K extends keyof AcademorixClient>(method: K) {
  return useIdempotentWrite(method, {
    roots: ["documents", "athlete", "admin", "frontDesk", "family", "audit", "notifications"],
  });
}

export const useAttachDocumentFile = () => useDocumentsWrite("attachDocumentFile");

/**
 * Open a child's document from its record, reason first (ACA-3225). The server writes the reason
 * to the child's access log and the audit chain, then answers a five-minute private link; a
 * refusal (`invalid_argument`, `not_found`, `failed_precondition`) leaves nothing to show. The
 * child's access log reads refresh, so the new line shows at once.
 */
export const useOpenDocument = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (q: { documentId: Id<"document">; reason: DocumentOpenReason; note?: string }) =>
      api.openDocument(q.documentId, { reason: q.reason, ...(q.note ? { note: q.note } : {}) }),
    retry: false,
    onSuccess: () => {
      for (const key of [
        endpointKeys.safety.accessLog("").slice(0, 2),
        endpointKeys.safety.adminAccessLog({}).slice(0, 2),
      ])
        void qc.invalidateQueries({ queryKey: key });
    },
  });
};
