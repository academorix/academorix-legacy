import { api } from "encore.dev/api";

import { db } from "../../../infra/database";

/**
 * The sign-in component of `GET /health/deep` (config/health.ts, row 0.15): proves the identity
 * service answers and its database (sessions, accounts) can be read. Read-only, no provider call,
 * no tenant, person or session in the answer. Internal: only the config service calls it.
 */
export const healthProbe = api(
  { expose: false, method: "GET", path: "/internal/identity/health-probe" },
  async (): Promise<{ ok: true }> => {
    await db.queryRow`SELECT 1`;
    return { ok: true };
  },
);
