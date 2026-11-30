import type { AuditTargetType } from "@academorix/audit";
import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";

import type {
  AiActivityFilter,
  AuditLogFilter,
  ExportAiActivityInput,
  MyAiActivityFilter,
} from "../audit";
import { newIdempotencyKey } from "../idempotency";
import { useApi } from "./api-context";

/*
 * Audit hooks. Keys sit under "audit". The log is never cached across mounts
 * (`staleTime: 0`) so a change made a moment ago is there when the viewer opens;
 * a reveal refreshes the log (it records a `record.viewed` event of its own).
 */

export const auditKeys = {
  log: (f?: AuditLogFilter) => ["audit", "log", f ?? {}] as const,
  history: (type: AuditTargetType, id: string) => ["audit", "history", type, id] as const,
  chain: ["audit", "chain"] as const,
  summary: ["audit", "summary"] as const,
  aiActivity: (
    f?: Omit<AiActivityFilter, "cursor">,
  ): readonly ["audit", "ai-activity", Omit<AiActivityFilter, "cursor">] => [
    "audit",
    "ai-activity",
    f ?? {},
  ],
  myAiActivity: (
    f?: Omit<MyAiActivityFilter, "cursor">,
  ): readonly ["audit", "ai-activity", "mine", Omit<MyAiActivityFilter, "cursor">] => [
    "audit",
    "ai-activity",
    "mine",
    f ?? {},
  ],
};

/** The log page's KPI figures (server-side counts). */
export const useAuditSummary = () => {
  const api = useApi();
  return useQuery({ queryKey: auditKeys.summary, queryFn: () => api.auditSummary(), staleTime: 0 });
};

export const useAuditLog = (filter?: AuditLogFilter) => {
  const api = useApi();
  return useQuery({
    queryKey: auditKeys.log(filter),
    queryFn: () => api.auditLog(filter),
    staleTime: 0,
    placeholderData: keepPreviousData,
  });
};

/** The log as cursor pages ("Load older"); the filter minus its cursor is the key. */
export const useAuditLogPages = (filter: Omit<AuditLogFilter, "cursor"> = {}) => {
  const api = useApi();
  return useInfiniteQuery({
    queryKey: [...auditKeys.log(filter), "pages"] as const,
    queryFn: ({ pageParam }) => api.auditLog({ ...filter, cursor: pageParam }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    staleTime: 0,
    placeholderData: keepPreviousData,
  });
};

/** History of one record; pass `null` to wait for an id. */
export const useRecordHistory = (targetType: AuditTargetType, targetId: string | null) => {
  const api = useApi();
  return useQuery({
    queryKey: auditKeys.history(targetType, targetId ?? ""),
    queryFn: () => api.recordHistory(targetType, targetId!),
    enabled: !!targetId,
    staleTime: 0,
    retry: false,
  });
};

export const useVerifyAuditChain = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.verifyAuditChain(),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["audit"] }),
  });
};

/** Reveal one event's masked values (needs the reveal permission; audited). */
export const useRevealAuditEvent = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { eventId: string; reason: string }) =>
      api.revealAuditEvent({ ...input, idempotencyKey: newIdempotencyKey() }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["audit"] }),
  });
};

/*
 * The AI activity view (ACA-2745). The server decides everything: who may read it (`audit.view`),
 * whether it is on (`enabled`, flag `ai.policies`), what each row may carry and what is redacted
 * (`redacted`, `canRevealSpecial`). Never cached across mounts, like the log.
 */

/** The first page has no cursor. */
const noCursor = (): string | null => null;

/** The academy's AI activity as cursor pages ("Load older"); the filter is the key. */
export const useAiActivity = (filter: Omit<AiActivityFilter, "cursor"> = {}) => {
  const api = useApi();
  return useInfiniteQuery({
    queryKey: auditKeys.aiActivity(filter),
    queryFn: ({ pageParam }) => api.aiActivity({ ...filter, cursor: pageParam }),
    initialPageParam: noCursor(),
    getNextPageParam: (last) => last.nextCursor,
    staleTime: 0,
    placeholderData: keepPreviousData,
  });
};

/** The caller's own AI activity (Settings → Connected apps), as cursor pages. */
export const useMyAiActivity = (filter: Omit<MyAiActivityFilter, "cursor"> = {}) => {
  const api = useApi();
  return useInfiniteQuery({
    queryKey: auditKeys.myAiActivity(filter),
    queryFn: ({ pageParam }) => api.myAiActivity({ ...filter, cursor: pageParam }),
    initialPageParam: noCursor(),
    getNextPageParam: (last) => last.nextCursor,
    staleTime: 0,
    placeholderData: keepPreviousData,
  });
};

/**
 * Export the AI activity as CSV (`audit.view`). The export is audited, so the audit log is
 * refreshed afterwards; the caller saves `csv` under `filename`.
 */
export const useExportAiActivity = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: Omit<ExportAiActivityInput, "idempotencyKey">) =>
      api.exportAiActivity({ ...input, idempotencyKey: newIdempotencyKey() }),
    onSuccess: () => qc.invalidateQueries({ queryKey: auditKeys.log() }),
  });
};
