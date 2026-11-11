import { appMeta } from "encore.dev";
import { api } from "encore.dev/api";

import { db } from "./db";

export interface HealthResponse {
  ok: true;
  /** Commit of the running build; the deploy job compares it to the commit it rolled out. */
  revision: string;
}

/**
 * Public by design: the Better Stack uptime monitor on `api.academorix.com/health`
 * (docs/runbooks/incident.md). 200 means the gateway, a service and its database answer; a
 * database failure throws, so the monitor sees a 5xx. Reveals nothing about the app.
 */
export const health = api(
  { expose: true, auth: false, method: "GET", path: "/health" },
  async (): Promise<HealthResponse> => {
    await db.queryRow`SELECT 1`;
    return { ok: true, revision: appMeta().build.revision };
  },
);
