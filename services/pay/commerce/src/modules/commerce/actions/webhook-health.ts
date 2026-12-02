/**
 * `GET /health/payments-webhook` (ACA-2933, incident management day 1): the Stripe webhook's own
 * health, for the Better Stack monitor "Academorix payments webhook". The webhook itself is a
 * signed POST no monitor can call; this reads what proves it can work:
 *
 *   database  the commerce database answers (`stripe_events` is where every event is recorded)
 *   signing   the platform and Connect endpoints each hold a signing secret (a boolean only)
 *   events    no recorded event is unfinished after 7 hours (webhook-health-model.ts)
 *
 * Public, no session: 200 `{"ok":true,…}` or 503 degraded, words and a time only (no count, event,
 * tenant, amount or secret value), held 15 s in memory per instance. Read-only: no Stripe call.
 */
import { api } from "encore.dev/api";

import { db } from "../../../database/database";
import {
  connectWebhookSecret,
  testConnectWebhookSecret,
  testWebhookSecret,
  webhookSecret,
} from "../services/stripe.service";
import { WEBHOOK_STUCK_MS, cachedPaymentsWebhookCheck } from "./webhook-health-model";

const check = cachedPaymentsWebhookCheck({
  // stripe_events is global (no tenant RLS): the webhook records an event before its tenant is known.
  stuckEvents: async () => {
    const row = await db.queryRow<{ n: number }>`
      SELECT count(*)::int AS n FROM stripe_events
       WHERE processed_at IS NULL
         AND received_at < now() - make_interval(secs => ${WEBHOOK_STUCK_MS / 1000})`;
    return row?.n ?? 0;
  },
  // The same condition the handlers use before they refuse with "webhook not configured".
  signing: () =>
    Boolean(webhookSecret() || testWebhookSecret()) &&
    Boolean(connectWebhookSecret() || testConnectWebhookSecret()),
});

/** Public by design (see the file header): the payments webhook's health, no data. */
export const healthPaymentsWebhook = api.raw(
  { expose: true, auth: false, method: "GET", path: "/health/payments-webhook", sensitive: true },
  async (_req, res) => {
    const result = await check();
    res.writeHead(result.ok ? 200 : 503, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    });
    res.end(JSON.stringify(result));
  },
);
