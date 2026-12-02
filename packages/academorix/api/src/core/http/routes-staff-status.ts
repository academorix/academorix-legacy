import type { HttpRoutes } from "./routes";

/* Staff status (services/workforce/workforce, ACA-1837) — spread into `HTTP_ROUTES`. */

export const STAFF_STATUS_ROUTES: HttpRoutes = {
  myStaffStatus: {
    service: "workforce",
    endpoint: "GET /workforce/status/mine",
    impl: (c) => async () => c.enc.workforce.myStatus(),
  },
  setMyStaffStatus: {
    service: "workforce",
    endpoint: "PUT /workforce/status/mine",
    impl: (c) => async (i) =>
      c.enc.workforce.setMyStatus({
        idempotencyKey: i.idempotencyKey,
        word: i.word,
        until: i.until,
      }),
  },
  clearMyStaffStatus: {
    service: "workforce",
    endpoint: "POST /workforce/status/mine/clear",
    impl: (c) => async (i) => c.enc.workforce.clearMyStatus({ idempotencyKey: i.idempotencyKey }),
  },
  setMyAutoStaffStatus: {
    service: "workforce",
    endpoint: "PUT /workforce/status/mine/auto",
    impl: (c) => async (i) =>
      c.enc.workforce.setMyAutoStatus({
        idempotencyKey: i.idempotencyKey,
        autoFromSchedule: i.autoFromSchedule,
      }),
  },
  staffStatusList: {
    service: "workforce",
    endpoint: "GET /workforce/status",
    impl: (c) => async () => c.enc.workforce.listStatus(),
  },
  reachableStaff: {
    service: "workforce",
    endpoint: "GET /workforce/status/reachable",
    impl: (c) => async () => c.enc.workforce.reachable(),
  },
};
