import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";

import { newIdempotencyKey } from "../idempotency";
import type { WorkflowRunQuery, WorkflowService } from "../workflows";
import { useApi } from "./api-context";

/*
 * Background processes (durable workflow runs, backlog 14.15): Settings → Background processes.
 * The console polls (no server-sent events): open runs move on their own, so the list refreshes
 * every 15 s while it is on screen and a run's detail every 5 s while it is open.
 */

export const workflowKeys = {
  all: ["workflows"] as const,
  runs: (q: Omit<WorkflowRunQuery, "cursor">) => ["workflows", q.service, "runs", q] as const,
  run: (service: WorkflowService, id: string) => ["workflows", service, "run", id] as const,
};

/** One service's runs, newest first; "Load older" follows the cursor. */
export const useWorkflowRunPages = (q: Omit<WorkflowRunQuery, "cursor">, enabled = true) => {
  const api = useApi();
  return useInfiniteQuery({
    queryKey: [...workflowKeys.runs(q), "pages"] as const,
    queryFn: ({ pageParam }) =>
      api.workflowRuns({ ...q, ...(pageParam ? { cursor: pageParam } : {}) }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    enabled,
    staleTime: 5_000,
    refetchInterval: 15_000,
    placeholderData: keepPreviousData,
  });
};

export const useWorkflowRun = (service: WorkflowService, id: string | null) => {
  const api = useApi();
  return useQuery({
    queryKey: workflowKeys.run(service, id ?? ""),
    queryFn: () => api.workflowRun({ service, id: id! }),
    enabled: !!id,
    staleTime: 0,
    refetchInterval: 5_000,
  });
};

export const useRetryWorkflowRun = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { service: WorkflowService; id: string }) =>
      api.retryWorkflowRun({ ...input, idempotencyKey: newIdempotencyKey() }),
    onSettled: (_r, _e, v) => qc.invalidateQueries({ queryKey: ["workflows", v.service] }),
  });
};

export const useCancelWorkflowRun = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { service: WorkflowService; id: string }) =>
      api.cancelWorkflowRun({ ...input, idempotencyKey: newIdempotencyKey() }),
    onSettled: (_r, _e, v) => qc.invalidateQueries({ queryKey: ["workflows", v.service] }),
  });
};
