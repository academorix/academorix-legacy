/**
 * Background processes (durable workflow runs, backlog 14.15): each hosting service serves its
 * own runs, so one contract method picks the service's endpoint from the query's `service`. The
 * method is listed under `tenancy` (on by default); notifications and commerce are on by default
 * too (DEFAULT_HTTP_SERVICES).
 */
import type { AcademorixClient } from "../client";
import type Client from "../generated/encore-client";
import type { WorkflowService } from "../workflows";
import type { HttpRoute } from "./routes";

const wire = async <T>(p: unknown): Promise<T> => (await p) as T;

/** The three hosting services' clients share the same four endpoint shapes. */
const svc = (enc: Client, s: WorkflowService) =>
  s === "notifications" ? enc.notifications : s === "commerce" ? enc.commerce : enc.tenancy;

export const WORKFLOW_ROUTES: { [K in keyof AcademorixClient]?: HttpRoute<K> } = {
  workflowRuns: {
    service: "tenancy",
    endpoint: "GET /{notifications|tenancy|commerce}/workflows/runs",
    impl: (c) => (q) =>
      wire(
        svc(c.enc, q.service).workflowRuns({
          ...(q.state ? { state: q.state } : {}),
          ...(q.workflow ? { workflow: q.workflow } : {}),
          ...(q.attention ? { attention: true } : {}),
          ...(q.cursor ? { cursor: q.cursor } : {}),
          ...(q.limit ? { limit: q.limit } : {}),
        }),
      ),
  },
  workflowRun: {
    service: "tenancy",
    endpoint: "GET /{notifications|tenancy|commerce}/workflows/runs/:id",
    impl: (c) => (i) => wire(svc(c.enc, i.service).workflowRun(i.id)),
  },
  retryWorkflowRun: {
    service: "tenancy",
    endpoint: "POST /{notifications|tenancy|commerce}/workflows/runs/:id/retry",
    impl: (c) => (i) =>
      wire(svc(c.enc, i.service).retryWorkflow(i.id, { idempotencyKey: i.idempotencyKey })),
  },
  cancelWorkflowRun: {
    service: "tenancy",
    endpoint: "POST /{notifications|tenancy|commerce}/workflows/runs/:id/cancel",
    impl: (c) => (i) =>
      wire(svc(c.enc, i.service).cancelWorkflow(i.id, { idempotencyKey: i.idempotencyKey })),
  },
};
