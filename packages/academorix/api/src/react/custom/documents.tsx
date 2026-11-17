import type { DocumentReviewState, Id } from "@academorix/domain";
import { useQuery } from "@tanstack/react-query";

import { useApi } from "../api-context";

/*
 * Documents & e-signature hooks. Reads sit under "documents"; a write refreshes documents
 * plus M2's athlete reads (a record's state changed), the approvals inbox and the audit log.
 *
 * Generated (F15): the queue, my documents and signature request reads and the nine writes come
 * from `generated/hooks/documents.ts` (`pnpm gen:hooks`); the file next to this one
 * (`../documents.tsx`) re-exports them under the names screens import. What stays here is
 * hand-written and moved unchanged: the two template reads (`useDocumentTemplates` takes a boolean
 * and `useDocumentTemplateVersions` takes an id or null, where a generated read takes an object
 * or also accepts undefined) and `documentsKeys`, a public helper the console queue tab uses.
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
