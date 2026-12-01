import type { DocumentReviewState } from "@academorix/domain";

import type { AcademorixClient } from "../client";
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
