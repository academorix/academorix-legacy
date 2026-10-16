import { withGlobal } from "@academorix/db";
import type { IncomingMessage } from "node:http";

import { api } from "encore.dev/api";
import { error } from "encore.dev/log";

import type { ProviderBase } from "./domain";
import { WebhookEventRow } from "./entities";
import { getOrm } from "./orm";
import { providerByKey } from "./providers/registry";
import { applyUpdate, findRoute } from "./store";

/*
 * Provider webhooks (backlog 17.4):
 *
 *   POST /verification/webhooks/didit   PUBLIC (Didit → us): KYC and KYB session events
 *
 * Authenticated by the provider's HMAC over the whole body inside a replay window (the adapter):
 * an unsigned, mis-signed or stale request answers 401 and changes nothing. A signed event is
 * processed once per provider event id (the ledger, written after the change commits — a crash in
 * between only means the provider's retry is applied again, which is idempotent) and in order
 * (store.applyUpdate ignores an update older than the newest applied one).
 *
 * The tenant comes from our own route table keyed by the provider session id — never from the
 * body. A session event we cannot route yet (a key person's KYC that arrives before the parent's
 * decision listed it) answers 404 so the provider retries; reconciliation (jobs.ts) covers the rest.
 */

export interface WebhookResult {
  status: number;
  body: Record<string, unknown>;
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    const b = typeof c === "string" ? Buffer.from(c) : (c as Buffer);
    size += b.length;
    if (size > 1_000_000) throw new Error("payload too large");
    chunks.push(b);
  }
  return Buffer.concat(chunks).toString("utf8");
}

const lowerHeaders = (req: IncomingMessage): Record<string, string> =>
  Object.fromEntries(
    Object.entries(req.headers).map(([k, v]) => [k.toLowerCase(), Array.isArray(v) ? v[0]! : (v ?? "")]),
  );

async function ledger(provider: string, eventKey: string, now: Date, outcome: string | null) {
  const orm = await getOrm();
  if (outcome === null)
    return withGlobal(orm, (em) => em.count(WebhookEventRow, { provider, eventKey }));
  await withGlobal(orm, (em) =>
    em.execute(
      `INSERT INTO verification_webhook_events (provider, event_key, received_at, outcome)
       VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING`,
      [provider, eventKey, now.toISOString(), outcome],
    ),
  );
  return 0;
}

export async function handleProviderWebhook(
  provider: ProviderBase,
  headers: Record<string, string>,
  rawBody: string,
  now = new Date(),
): Promise<WebhookResult> {
  const ev = provider.verifyWebhook(headers, rawBody, now);
  if (!ev) return { status: 401, body: { error: "unauthorized" } };
  if ((await ledger(provider.key, ev.eventKey, now, null)) > 0)
    return { status: 200, body: { ok: true, duplicate: true } };

  if (!ev.update) {
    await ledger(provider.key, ev.eventKey, now, "ignored");
    return { status: 200, body: { ok: true, ignored: true } };
  }
  const route = await findRoute(provider.key, ev.update.sessionId);
  if (!route) return { status: 404, body: { error: "unknown session" } };

  const outcome = await applyUpdate(route, ev.update, now);
  await ledger(provider.key, ev.eventKey, now, outcome);
  return { status: 200, body: { ok: true } };
}

/** `POST /verification/webhooks/didit` — PUBLIC (Didit → us): signature-verified; 401 otherwise. */
export const diditWebhook = api.raw(
  { expose: true, auth: false, method: "POST", path: "/verification/webhooks/didit" },
  async (req, resp) => {
    let result: WebhookResult;
    try {
      const provider = providerByKey("didit");
      result = provider
        ? await handleProviderWebhook(provider, lowerHeaders(req), await readBody(req))
        : { status: 404, body: { error: "unknown provider" } };
    } catch (e) {
      // Never log the body: it may carry a decision with personal data.
      error("verification webhook failed", { error: e instanceof Error ? e.name : "unknown" });
      result = { status: 500, body: { error: "temporarily unavailable" } };
    }
    resp.statusCode = result.status;
    resp.setHeader("content-type", "application/json");
    resp.end(JSON.stringify(result.body));
  },
);
