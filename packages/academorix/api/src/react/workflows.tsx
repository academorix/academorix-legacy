import { useMutation, useQueries, useQueryClient } from "@tanstack/react-query";

import type { AcademorixClient } from "../client";
import { endpointKey, type EndpointSpec } from "../endpoint-registry";
import { newIdempotencyKey } from "../core/idempotency";
import {
  WORKFLOW_SERVICES,
  type WorkflowRun,
  type WorkflowRunDetail,
  type WorkflowRunsView,
  type WorkflowService,
} from "../platform/workflows";
import { useApi } from "./api-context";
import { useEndpointQuery } from "./endpoint-hooks";

/*
 * Workflow runs (BL 14.15): the console's Background processes view. Every adopting service
 * serves its own runs, so the list asks each one and merges; a service the caller can't read
 * (no `workflows.view`, switched off) is reported per service instead of failing the page.
 * Run data is operational, not personal: the default cache applies.
 */

const RUNS: EndpointSpec = {
  resource: "workflows",
  op: "list",
  method: "GET",
  params: ["service", "view", "system"],
};

const RUN: EndpointSpec = {
  resource: "workflows",
  op: "get",
  method: "GET",
  params: ["service", "id", "system"],
};

// Called on `api` (never detached), whichever adapter backs it.
const listOf = (
  api: AcademorixClient,
  service: WorkflowService,
  q: { view: WorkflowRunsView; system: boolean },
) => (service === "notifications" ? api.notificationsWorkflowRuns(q) : api.tenancyWorkflowRuns(q));

const getOf = (
  api: AcademorixClient,
  service: WorkflowService,
  q: { id: string; system: boolean },
) => (service === "notifications" ? api.notificationsWorkflowRun(q) : api.tenancyWorkflowRun(q));

const cancelOf = (
  api: AcademorixClient,
  service: WorkflowService,
  q: { id: string; system?: boolean; idempotencyKey: string },
) =>
  service === "notifications"
    ? api.cancelNotificationsWorkflowRun(q)
    : api.cancelTenancyWorkflowRun(q);

export interface WorkflowRunsResult {
  /** Every service's runs, oldest change first (the longest-stuck on top). */
  runs: WorkflowRun[];
  /** Services that could not be read, with the error each answered. */
  failed: { service: WorkflowService; error: unknown }[];
  isLoading: boolean;
  isFetching: boolean;
  refetch: () => Promise<void>;
}

/** Stuck (default) or recent runs across every service, merged. */
export function useWorkflowRuns(
  opts: { view?: WorkflowRunsView; system?: boolean } = {},
): WorkflowRunsResult {
  const api = useApi();
  const view = opts.view ?? "stuck";
  const system = opts.system ?? false;
  const results = useQueries({
    queries: WORKFLOW_SERVICES.map((service) => ({
      queryKey: endpointKey(RUNS, { service, view, system }),
      queryFn: () => listOf(api, service, { view, system }),
    })),
  });
  const runs = results
    .flatMap((r) => r.data?.items ?? [])
    .sort((a, b) =>
      view === "stuck"
        ? a.updatedAt.localeCompare(b.updatedAt)
        : b.updatedAt.localeCompare(a.updatedAt),
    );
  const failed = results.flatMap((r, i) =>
    r.error ? [{ service: WORKFLOW_SERVICES[i]!, error: r.error }] : [],
  );
  return {
    runs,
    failed,
    isLoading: results.some((r) => r.isLoading),
    isFetching: results.some((r) => r.isFetching),
    refetch: async () => {
      await Promise.all(results.map((r) => r.refetch()));
    },
  };
}

/** One run and its step timeline; null id = nothing open. */
export const useWorkflowRun = (
  service: WorkflowService | null,
  id: string | null,
  system = false,
) =>
  useEndpointQuery(
    RUN,
    { service: service ?? "", id: id ?? "", system },
    (api, p): Promise<WorkflowRunDetail> =>
      getOf(api, p.service as WorkflowService, { id: p.id, system: p.system }),
    { enabled: !!service && !!id },
  );

/**
 * Cancel an open run (`workflows.manage`): its finished steps are undone first. A fresh
 * idempotency key per call; the runs lists, the run and the audit log refresh after.
 */
export function useCancelWorkflowRun() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation<
    WorkflowRunDetail,
    Error,
    { service: WorkflowService; id: string; system?: boolean; idempotencyKey?: string }
  >({
    mutationFn: ({ service, id, system, idempotencyKey }) =>
      cancelOf(api, service, {
        id,
        system,
        idempotencyKey: idempotencyKey ?? newIdempotencyKey(),
      }),
    onSettled: () =>
      Promise.all(["workflows", "audit"].map((root) => qc.invalidateQueries({ queryKey: [root] }))),
  });
}
