import type { WorkforcePeriod, WorkforceToday } from "../academy/workforce-board";
import type { HttpRoutes } from "./routes";

/* Workforce insight board (services/academorix/operations/shifts, W13, ACA-1358) — spread into `HTTP_ROUTES`. */

export const WORKFORCE_BOARD_ROUTES: HttpRoutes = {
  workforceToday: {
    service: "workforce",
    endpoint: "GET /workforce/insight/today",
    impl: (c) => async (q) =>
      (await c.enc.workforce.insightToday({ date: q?.date })) as WorkforceToday,
  },
  workforcePeriod: {
    service: "workforce",
    endpoint: "GET /workforce/insight/period",
    impl: (c) => async (q) =>
      (await c.enc.workforce.insightPeriod({ from: q.from, to: q.to })) as WorkforcePeriod,
  },
};
