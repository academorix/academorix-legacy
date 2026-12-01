import type {
  WorkforceChecklistDay,
  WorkforceHoursToPay,
  WorkforceInsight,
  WorkforcePage,
  WorkforceShift,
  WorkforceTask,
  WorkforceTaskTemplate,
} from "../platform/workforce";
import type { HttpRoutes } from "./routes";

/*
 * Workforce (services/academy/workforce, ACA-937; the phone, presence proof and clock: W5, ACA-1975,
 * ACA-2486) — spread into `HTTP_ROUTES`.
 */

/** Wire → contract: the same fields; the contract narrows the closed word lists. */
const wire = async <T>(p: unknown): Promise<T> => (await p) as T;

export const WORKFORCE_ROUTES: HttpRoutes = {
  workforceTasks: {
    service: "workforce",
    endpoint: "GET /workforce/tasks",
    impl: (c) => (q) =>
      wire<WorkforcePage<WorkforceTask>>(
        c.enc.workforce.listTasks({
          mine: q?.mine,
          shiftId: q?.shiftId,
          staffId: q?.staffId,
          from: q?.from,
          to: q?.to,
          state: q?.state,
          cursor: q?.cursor,
          limit: q?.limit,
        }),
      ),
  },
  createWorkforceTask: {
    service: "workforce",
    endpoint: "POST /workforce/tasks",
    impl: (c) => (i) =>
      wire<WorkforceTask>(
        c.enc.workforce.createTask({
          idempotencyKey: i.idempotencyKey,
          shiftId: i.shiftId ?? undefined,
          staffId: i.staffId ?? undefined,
          title: i.title,
          dueOn: i.dueOn ?? undefined,
        }),
      ),
  },
  updateWorkforceTask: {
    service: "workforce",
    endpoint: "PATCH /workforce/tasks/:id",
    impl: (c) => (i) => {
      const { id, ...rest } = i;
      return wire<WorkforceTask>(c.enc.workforce.updateTask(id, rest));
    },
  },
  completeWorkforceTask: {
    service: "workforce",
    endpoint: "POST /workforce/tasks/:id/done",
    impl: (c) => (i) =>
      wire<WorkforceTask>(c.enc.workforce.completeTask(i.id, { idempotencyKey: i.idempotencyKey })),
  },
  reopenWorkforceTask: {
    service: "workforce",
    endpoint: "POST /workforce/tasks/:id/reopen",
    impl: (c) => (i) =>
      wire<WorkforceTask>(c.enc.workforce.reopenTask(i.id, { idempotencyKey: i.idempotencyKey })),
  },
  cancelWorkforceTask: {
    service: "workforce",
    endpoint: "POST /workforce/tasks/:id/cancel",
    impl: (c) => (i) =>
      wire<WorkforceTask>(c.enc.workforce.cancelTask(i.id, { idempotencyKey: i.idempotencyKey })),
  },
  workforceTaskTemplates: {
    service: "workforce",
    endpoint: "GET /workforce/task-templates",
    impl: (c) => (q) =>
      wire<WorkforcePage<WorkforceTaskTemplate>>(
        c.enc.workforce.listTaskTemplates({
          kind: q?.kind,
          venueId: q?.venueId,
          archived: q?.archived,
          cursor: q?.cursor,
          limit: q?.limit,
        }),
      ),
  },
  createWorkforceTaskTemplate: {
    service: "workforce",
    endpoint: "POST /workforce/task-templates",
    impl: (c) => (i) =>
      wire<WorkforceTaskTemplate>(
        c.enc.workforce.createTaskTemplate({
          idempotencyKey: i.idempotencyKey,
          name: i.name,
          kind: i.kind,
          venueId: i.venueId ?? undefined,
          items: [...i.items],
        }),
      ),
  },
  updateWorkforceTaskTemplate: {
    service: "workforce",
    endpoint: "PATCH /workforce/task-templates/:id",
    impl: (c) => (i) =>
      wire<WorkforceTaskTemplate>(
        c.enc.workforce.updateTaskTemplate(i.id, {
          idempotencyKey: i.idempotencyKey,
          name: i.name,
          venueId: i.venueId,
          items: i.items ? [...i.items] : undefined,
        }),
      ),
  },
  archiveWorkforceTaskTemplate: {
    service: "workforce",
    endpoint: "POST /workforce/task-templates/:id/archive",
    impl: (c) => (i) =>
      wire<WorkforceTaskTemplate>(
        c.enc.workforce.archiveTaskTemplate(i.id, { idempotencyKey: i.idempotencyKey }),
      ),
  },
  applyWorkforceTaskTemplate: {
    service: "workforce",
    endpoint: "POST /workforce/task-templates/:id/apply",
    impl: (c) => (i) =>
      wire<{ templateId: string; shiftId: string; tasks: WorkforceTask[] }>(
        c.enc.workforce.applyTaskTemplate(i.id, {
          idempotencyKey: i.idempotencyKey,
          shiftId: i.shiftId,
        }),
      ),
  },
  workforceChecklists: {
    service: "workforce",
    endpoint: "GET /workforce/checklists",
    impl: (c) => (q) =>
      wire<WorkforceChecklistDay>(
        c.enc.workforce.listChecklists({ on: q?.on, venueId: q?.venueId, kind: q?.kind }),
      ),
  },
  workforceShifts: {
    service: "workforce",
    endpoint: "GET /workforce/shifts",
    impl: (c) => (q) =>
      wire<WorkforcePage<WorkforceShift>>(
        c.enc.workforce.listShifts({
          from: q?.from,
          to: q?.to,
          venueId: q?.venueId,
          status: q?.status,
          cursor: q?.cursor,
          limit: q?.limit,
        }),
      ),
  },
  workforceInsight: {
    service: "workforce",
    endpoint: "GET /workforce/insight",
    impl: (c) => (q) =>
      wire<WorkforceInsight>(c.enc.workforce.workforceInsight({ from: q.from, to: q.to })),
  },
  workforceHoursToPay: {
    service: "workforce",
    endpoint: "GET /workforce/hours-to-pay",
    impl: (c) => (q) =>
      wire<WorkforceHoursToPay>(c.enc.workforce.hoursToPay({ from: q.from, to: q.to })),
  },
  workforceDevices: {
    service: "workforce",
    endpoint: "GET /workforce/devices",
    impl: (c) => (q) => c.enc.workforce.listDevices({ status: q?.status, staffId: q?.staffId }),
  },
  askWorkforceDevice: {
    service: "workforce",
    endpoint: "POST /workforce/devices",
    impl: (c) => (i) =>
      c.enc.workforce.askDevice({
        idempotencyKey: i.idempotencyKey,
        label: i.label,
        platform: i.platform,
        publicKey: i.publicKey,
      }),
  },
  revokeWorkforceDevice: {
    service: "workforce",
    endpoint: "POST /workforce/devices/:id/revoke",
    impl: (c) => (i) =>
      c.enc.workforce.revokeDevice(i.id, { idempotencyKey: i.idempotencyKey, note: i.note }),
  },
  requestWorkforcePresenceChallenge: {
    service: "workforce",
    endpoint: "POST /workforce/presence/challenge",
    impl: (c) => (i) =>
      c.enc.workforce.requestPresenceChallenge({
        idempotencyKey: i.idempotencyKey,
        purpose: i.purpose,
        subject: i.subject,
      }),
  },
  proveWorkforcePresence: {
    service: "workforce",
    endpoint: "POST /workforce/presence/proof",
    impl: (c) => (i) =>
      c.enc.workforce.provePresence({
        idempotencyKey: i.idempotencyKey,
        challengeId: i.challengeId,
        signature: i.signature,
      }),
  },
  workforceClock: {
    service: "workforce",
    endpoint: "GET /workforce/clock",
    impl: (c) => (q) =>
      c.enc.workforce.listClock({
        staffId: q?.staffId,
        from: q?.from,
        to: q?.to,
        exceptions: q?.exceptions,
        cursor: q?.cursor,
        limit: q?.limit,
      }),
  },
  clockWorkforce: {
    service: "workforce",
    endpoint: "POST /workforce/clock",
    impl: (c) => (i) =>
      c.enc.workforce.clock({
        idempotencyKey: i.idempotencyKey,
        kind: i.kind,
        shiftId: i.shiftId,
        phoneSeenAt: i.phoneSeenAt,
        proofId: i.proofId,
      }),
  },
};
