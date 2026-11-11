import type { DocumentReviewState, Id, SignatureRequestStatus } from "@academorix/domain";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type { AcademorixClient } from "../client";
import { newIdempotencyKey } from "../idempotency";
import { useApi } from "./api-context";

/*
 * Documents & e-signature hooks. Reads sit under "documents"; a write refreshes documents
 * plus M2's athlete reads (a record's state changed), the approvals inbox and the audit log.
 */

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

type Arg<K extends keyof AcademorixClient> = AcademorixClient[K] extends (
  a: infer A,
  ...r: never[]
) => unknown
  ? A
  : never;
type WithoutKey<T> = Omit<T, "idempotencyKey"> & { idempotencyKey?: string };

function useDocumentsWrite<K extends keyof AcademorixClient>(method: K) {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: WithoutKey<Arg<K>>) => {
      const full = {
        ...input,
        idempotencyKey: input.idempotencyKey ?? newIdempotencyKey(),
      } as Arg<K>;
      return (
        api[method] as (
          a: Arg<K>,
        ) => Promise<Awaited<ReturnType<Extract<AcademorixClient[K], (...a: never[]) => unknown>>>>
      )(full);
    },
    onSettled: () =>
      Promise.all(
        ["documents", "athlete", "admin", "frontDesk", "family", "audit", "notifications"].map(
          (r) => qc.invalidateQueries({ queryKey: [r] }),
        ),
      ),
  });
}

export const useDocumentQueue = (
  q: {
    state?: DocumentReviewState | "all";
    expiring?: boolean;
    athleteId?: Id<"athlete">;
    uploadedBy?: Id<"user">;
  } = {},
  enabled = true,
) => {
  const api = useApi();
  return useQuery({
    queryKey: documentsKeys.queue(
      q.state ?? "all",
      q.expiring ?? false,
      q.athleteId ?? "",
      q.uploadedBy ?? "",
    ),
    queryFn: () => api.documentQueue(q),
    placeholderData: keepPreviousData,
    enabled,
  });
};
export const useMyDocuments = (enabled = true) => {
  const api = useApi();
  return useQuery({ queryKey: documentsKeys.mine(), queryFn: () => api.myDocuments(), enabled });
};
export const useDocumentTemplates = (includeArchived = false, enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: documentsKeys.templates(includeArchived),
    queryFn: () => api.documentTemplates({ includeArchived }),
    enabled,
  });
};
export const useDocumentTemplateVersions = (templateId: Id<"documentTemplate"> | null) => {
  const api = useApi();
  return useQuery({
    queryKey: documentsKeys.versions(templateId ?? ""),
    queryFn: () => api.documentTemplateVersions(templateId!),
    enabled: !!templateId,
  });
};
export const useSignatureRequests = (
  q: {
    status?: SignatureRequestStatus | "all";
    athleteId?: Id<"athlete">;
    templateId?: Id<"documentTemplate">;
    signerUserId?: Id<"user">;
  } = {},
  enabled = true,
) => {
  const api = useApi();
  return useQuery({
    queryKey: documentsKeys.requests(
      q.status ?? "all",
      q.athleteId ?? "",
      q.templateId ?? "",
      q.signerUserId ?? "",
    ),
    queryFn: () => api.signatureRequests(q),
    placeholderData: keepPreviousData,
    enabled,
  });
};
export const useSignatureRequest = (id: Id<"signatureRequest"> | null | undefined) => {
  const api = useApi();
  return useQuery({
    queryKey: documentsKeys.request(id ?? ""),
    queryFn: () => api.signatureRequest(id!),
    enabled: !!id,
  });
};

export const useRejectDocument = () => useDocumentsWrite("rejectDocument");
export const useAttachDocumentFile = () => useDocumentsWrite("attachDocumentFile");
/** New copy of an expired / rejected record; attach the scan to the returned record. */
export const useReplaceDocument = () => useDocumentsWrite("replaceDocument");
export const useRunExpiryReminders = () => useDocumentsWrite("runExpiryReminders");
export const useSaveDocumentTemplate = () => useDocumentsWrite("saveDocumentTemplate");
export const useSendForSignature = () => useDocumentsWrite("sendForSignature");
export const useSignDocument = () => useDocumentsWrite("signDocument");
export const useDeclineSignature = () => useDocumentsWrite("declineSignature");
export const useCancelSignatureRequest = () => useDocumentsWrite("cancelSignatureRequest");
