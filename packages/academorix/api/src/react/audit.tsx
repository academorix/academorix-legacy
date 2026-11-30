import type { AuditTargetType } from "@academorix/audit";
import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";

import type { AuditLogFilter } from "../audit";
import { endpointKeys } from "../generated/query-keys";
import { useApi } from "./api-context";

/*
 * Audit hooks. Keys sit under "audit". The log is never cached across mounts
 * (`staleTime: 0`) so a change made a moment ago is there when the viewer opens;
 * a reveal refreshes the log (it records a `record.viewed` event of its own).
 *
 * Generated (ACA-183): the KPI summary and the reveal come from `generated/hooks/audit.ts`
 * (`pnpm gen:hooks`; resource "audit" in services/endpoints.json, the "audit" domain of
 * hooks.config.json).
 *
 * Stays here, with its reason:
 *   - `useAuditLog`, `useAuditLogPages`: the filter carries `scopePath` (the log of one branch),
 *     which the tenant-and-scope rule refuses as a hook parameter until the owner says how a
 *     target scope may be sent.
 *   - `useRecordHistory`: the client method takes the target type and the id as two arguments.
 *   - `useVerifyAuditChain`: a POST that takes no idempotency key (it only re-reads the chain),
 *     so it is not a registry write.
 */

export {
  useAuditSummary,
  useRevealAuditEventMutation as useRevealAuditEvent,
} from "../generated/hooks/audit";

export const auditKeys = {
  log: (f?: AuditLogFilter) => ["audit", "log", f ?? {}] as const,
  history: (type: AuditTargetType, id: string) => ["audit", "history", type, id] as const,
  chain: ["audit", "chain"] as const,
  summary: endpointKeys.audit.auditSummary(),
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
