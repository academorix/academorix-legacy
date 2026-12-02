import { appMeta } from "encore.dev";
import { api } from "encore.dev/api";
import { commerce, identity, notifications } from "~encore/clients";

import { db } from "../../../infra/database";
import { cachedDeepCheck } from "../functions/deep-health.function";

export interface HealthResponse {
  ok: true;
  /** Commit of the running build; the deploy job compares it to the commit it rolled out. */
  revision: string;
}

/**
 * Public by design: the Better Stack uptime monitor on `api.academorix.com/health`
 * (apps/academorix/docs/src/internal/runbooks/incident.md). 200 means the gateway, a service and its database answer; a
 * database failure throws, so the monitor sees a 5xx. Reveals nothing about the app.
 */
export const health = api(
  { expose: true, auth: false, method: "GET", path: "/health", sensitive: true },
  async (): Promise<HealthResponse> => {
    await db.queryRow`SELECT 1`;
    return { ok: true, revision: appMeta().build.revision };
  },
);

const deepCheck = cachedDeepCheck({
  database: async () => {
    await db.queryRow`SELECT 1`;
  },
  lastJobRun: async () => (await notifications.jobsHeartbeat()).lastRunAt,
  signIn: async () => {
    await identity.healthProbe();
  },
  payments: async () => {
    await commerce.healthProbe();
  },
});

/**
 * Public by design, for the status page: a deeper signal than `/health`. Proves the config
 * database answers, the cron-driven background work ran in the last 15 minutes (the
 * notifications delivery run, every minute), and that sign-in (identity), payments (commerce)
 * and notifications answer and read their databases (row 0.15; read-only probes, never a provider
 * call, 3 s each). `jobs: "unknown"` (nothing ever ran) does not fail. 200 when ok, 503
 * otherwise. The body is ok, the component words and the time, with no tenant, person, secret,
 * version or host, and is held in memory for 15 s so a monitor cannot hammer the databases.
 */
export const healthDeep = api.raw(
  { expose: true, auth: false, method: "GET", path: "/health/deep", sensitive: true },
  async (_req, res) => {
    const result = await deepCheck();
    res.writeHead(result.ok ? 200 : 503, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    });
    res.end(JSON.stringify(result));
  },
);
