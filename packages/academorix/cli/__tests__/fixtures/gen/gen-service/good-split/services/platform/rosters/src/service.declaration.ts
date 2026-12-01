import { defineService } from "../../../platform/service-kit/kit/declaration";

export const declaration = defineService({
  name: "rosters",
  summary: `rosters — the third fixture: a gate before the session, no tenant (withGlobal), a permission held on any granted path, an input check before the permission, an optional or inline idempotency key, writes that record no audit line, a finish step after the commit, and a retry policy.`,
  middlewares: ["principalGuard"],
  database: {
    name: "rosters",
    migrations: "./migrations",
    entities: [],
    access: "global",
  },
  gate: { file: "./rosters", export: "rosterGate" },
  idempotency: { keyspace: "idempotencyStore", hours: 24 },
  audit: { recorders: ["recordAudit"] },
  erasure: { mode: "hand" },
  resources: {
    topics: [{ name: "roster-noted", export: "rosterNoted", file: "./events" }],
  },
  generated: {
    subscriptions: [
      {
        name: "rosters-on-noted",
        export: "_onNoted",
        topic: { file: "./events", export: "rosterNoted" },
        handler: { file: "./rosters", export: "onRosterNoted" },
        ackDeadline: "10m",
        retryPolicy: { maxRetries: 0 },
      },
    ],
  },
  order: ["rosterLinks", "registerRoster", "noteRoster", "touchRoster"],
  handWritten: { endpoints: [] },
});
