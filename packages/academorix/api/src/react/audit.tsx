import type { AuditTargetType } from "@academorix/audit";
import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";

import type { AuditLogFilter } from "../platform/audit";
import { newIdempotencyKey } from "../core/idempotency";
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
