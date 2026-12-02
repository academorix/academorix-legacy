import type { WorkflowRun, WorkflowRunDetail } from "../platform/workflows";
import type { HttpRoutes } from "./routes";

/* Workflow runs (BL 14.15, services/platform/service-kit/workflow-runs.ts): one trio per adopting service — spread into `HTTP_ROUTES`. */

const runs = async (p: Promise<{ items: WorkflowRun[] }>) => ({ items: (await p).items });
const detail = async (p: Promise<WorkflowRunDetail>) => await p;

export const WORKFLOW_ROUTES: HttpRoutes = {
  notificationsWorkflowRuns: {
    service: "notifications",
    endpoint: "GET /notifications/workflow-runs",
    impl: (c) => (i) => runs(c.enc.notifications.workflowRuns({ view: i.view, system: i.system })),
  },
  notificationsWorkflowRun: {
    service: "notifications",
    endpoint: "GET /notifications/workflow-runs/:id",
    impl: (c) => (i) => detail(c.enc.notifications.workflowRun(i.id, { system: i.system })),
  },
  cancelNotificationsWorkflowRun: {
    service: "notifications",
    endpoint: "POST /notifications/workflow-runs/:id/cancel",
    impl: (c) => (i) =>
      detail(
        c.enc.notifications.cancelWorkflowRun(i.id, {
          idempotencyKey: i.idempotencyKey,
          system: i.system,
        }),
      ),
  },
  tenancyWorkflowRuns: {
    service: "tenancy",
    endpoint: "GET /tenancy/workflow-runs",
    impl: (c) => (i) => runs(c.enc.tenancy.workflowRuns({ view: i.view, system: i.system })),
  },
  tenancyWorkflowRun: {
    service: "tenancy",
    endpoint: "GET /tenancy/workflow-runs/:id",
    impl: (c) => (i) => detail(c.enc.tenancy.workflowRun(i.id, { system: i.system })),
  },
  cancelTenancyWorkflowRun: {
    service: "tenancy",
    endpoint: "POST /tenancy/workflow-runs/:id/cancel",
    impl: (c) => (i) =>
      detail(
        c.enc.tenancy.cancelWorkflowRun(i.id, {
          idempotencyKey: i.idempotencyKey,
          system: i.system,
        }),
      ),
  },
};
