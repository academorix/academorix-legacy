import { api } from "encore.dev/api";

import { db } from "../../../infra/database";

/**
 * The payments component of `GET /health/deep` (config/health.ts, row 0.15): proves the commerce
 * service answers and its database (invoices, payments, the ledger) can be read. Read-only: no
 * Stripe or other provider call, no tenant, payer or amount in the answer. Internal: only the
 * config service calls it.
 */
export const healthProbe = api(
  { expose: false, method: "GET", path: "/internal/commerce/health-probe" },
  async (): Promise<{ ok: true }> => {
    await db.queryRow`SELECT 1`;
    return { ok: true };
  },
);
