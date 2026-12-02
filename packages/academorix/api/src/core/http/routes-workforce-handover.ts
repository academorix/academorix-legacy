import type { HttpRoutes } from "./routes";

/*
 * Shift handover at clock-out (services/workforce/workforce, ACA-1507) — spread into `HTTP_ROUTES`.
 * The wire is the contract field for field (`routes.fit.ts`), so the generated client's answer is
 * returned as it comes.
 */

export const WORKFORCE_HANDOVER_ROUTES: HttpRoutes = {
  handoverDraft: {
    service: "workforce",
    endpoint: "GET /workforce/handover-draft",
    impl: (c) => (q) => c.enc.workforce.handoverDraft({ shiftId: q?.shiftId }),
  },
  sendHandover: {
    service: "workforce",
    endpoint: "POST /workforce/handovers",
    impl: (c) => (i) =>
      c.enc.workforce.sendHandover({
        idempotencyKey: i.idempotencyKey,
        shiftId: i.shiftId,
        toStaffId: i.toStaffId,
        checks: { ...i.checks },
        note: i.note,
      }),
  },
  handovers: {
    service: "workforce",
    endpoint: "GET /workforce/handovers",
    impl: (c) => (q) =>
      c.enc.workforce.listHandovers({
        box: q?.box,
        from: q?.from,
        to: q?.to,
        cursor: q?.cursor,
        limit: q?.limit,
      }),
  },
  readHandover: {
    service: "workforce",
    endpoint: "POST /workforce/handovers/:id/read",
    impl: (c) => (i) => c.enc.workforce.readHandover(i.id, { idempotencyKey: i.idempotencyKey }),
  },
};
