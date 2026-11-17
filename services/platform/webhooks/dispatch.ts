// Academorix file contract:
// Purpose: dispatch, part of this unit.
// Boundary: what dispatch declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import { newPublicId, withTenant } from "@academorix/db";
import { Subscription } from "encore.dev/pubsub";
import { lookup } from "node:dns";
import { request as httpsRequest } from "node:https";
import type { LookupFunction } from "node:net";

import { athleteRegistered } from "../../academy/people/events";
import { attendanceSubmitted } from "../../academy/attendance/src/modules/attendance/events/events.event";
import { invoiceChanged } from "../../money/commerce/events";
import {
  afterAttempt,
  envelope,
  fromAthleteRegistered,
  fromAttendanceSubmitted,
  fromInvoiceChanged,
  isPublicAddress,
  sign,
  type DeliveryStatus,
  type WebhookEvent,
} from "./domain";
import { WebhookDeliveryRow, WebhookEndpointRow } from "./entities";
import { deliveryRequested } from "./src/modules/webhooks/events/delivery-requested.event";
import { getOrm } from "./orm";
import { keyring } from "./src/modules/webhooks/services/secrets.service";

/*
 * Fan-out (owners' topics → one delivery per matching endpoint) and the delivery worker.
 * Tenant comes from the message (written by the owning service from its AuthData), never from
 * an endpoint's caller. Network calls run outside any DB transaction.
 */

const TIMEOUT_MS = 10_000;

/**
 * Create the deliveries for one catalog event and queue them. Idempotent per `e.key`: a
 * redelivered source event finds its rows and only re-queues the ones never attempted.
 * `onlyEndpointId` targets one endpoint whatever its selection (the "send test event" button).
 */
export async function fanOut(e: WebhookEvent, onlyEndpointId?: string): Promise<string[]> {
  const ids = await withTenant(await getOrm(), { tenantID: e.tenantId }, async (em) => {
    const endpoints = onlyEndpointId
      ? await em.find(WebhookEndpointRow, { id: onlyEndpointId as never, status: "enabled" })
      : (await em.find(WebhookEndpointRow, { status: "enabled" })).filter((ep) =>
          ep.events.includes(e.type),
        );
    if (!endpoints.length) return [];
    const existing = await em.find(WebhookDeliveryRow, { eventKey: e.key });
    const byEndpoint = new Map(existing.map((d) => [d.endpointId as string, d]));
    const messageId = existing[0]?.messageId ?? newPublicId("webhookMessage");
    const payload = existing[0]?.payload ?? envelope(messageId, e);
    const now = new Date();
    const queued: string[] = [];
    for (const ep of endpoints) {
      const d =
        byEndpoint.get(ep.id as string) ??
        em.create(WebhookDeliveryRow, {
          id: newPublicId("webhookDelivery") as never,
          tenantId: e.tenantId as never,
          endpointId: ep.id as never,
          messageId,
          eventType: e.type,
          eventKey: e.key,
          payload,
          status: "pending",
          attempts: 0,
          lastAttemptAt: null,
          lastStatusCode: null,
          lastError: null,
          durationMs: null,
          replayOf: null,
          createdAt: now,
          updatedAt: now,
        });
      if (d.status === "pending" && d.attempts === 0) queued.push(d.id as string);
    }
    await em.flush();
    return queued;
  });
  await queue(e.tenantId, ids);
  return ids;
}

export async function queue(tenantId: string, deliveryIds: readonly string[]): Promise<void> {
  for (const deliveryId of deliveryIds)
    await deliveryRequested.publish({ version: 1, tenantId, deliveryId });
}

interface Outcome {
  ok: boolean;
  statusCode: number | null;
  error: string | null;
  durationMs: number;
}

const BLOCKED = "EWEBHOOKBLOCKED";

/**
 * Resolve like `dns.lookup`, but fail when any address is not public. Used as the socket's own
 * lookup, so the address we check is the one we connect to (no DNS-rebinding window).
 */
export const publicLookup: LookupFunction = (hostname, options, callback) => {
  lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err, "");
    if (!addresses.length || addresses.some((a) => !isPublicAddress(a.address)))
      return callback(Object.assign(new Error("blocked address"), { code: BLOCKED }), "");
    if (options.all) return callback(null, addresses);
    callback(null, addresses[0]!.address, addresses[0]!.family);
  });
};

/** POST the signed body. Redirects are not followed; response bodies are never read or stored. */
export async function post(job: {
  url: string;
  secret: string;
  messageId: string;
  body: string;
}): Promise<Outcome> {
  const started = Date.now();
  const timestamp = Math.floor(started / 1000);
  try {
    const status = await new Promise<number>((resolve, reject) => {
      const req = httpsRequest(
        job.url,
        {
          method: "POST",
          lookup: publicLookup,
          signal: AbortSignal.timeout(TIMEOUT_MS),
          headers: {
            "content-type": "application/json",
            "content-length": Buffer.byteLength(job.body),
            "user-agent": "Academorix-Webhooks/1",
            "webhook-id": job.messageId,
            "webhook-timestamp": String(timestamp),
            "webhook-signature": sign(job.secret, job.messageId, timestamp, job.body),
          },
        },
        (res) => {
          res.destroy();
          resolve(res.statusCode ?? 0);
        },
      );
      req.on("error", reject);
      req.end(job.body);
    });
    const ok = status >= 200 && status < 300;
    return {
      ok,
      statusCode: status,
      error: ok ? null : `http_${status}`,
      durationMs: Date.now() - started,
    };
  } catch (e) {
    const name = e instanceof Error ? e.name : "";
    const code = (e as NodeJS.ErrnoException | null)?.code;
    return {
      ok: false,
      statusCode: null,
      error:
        code === BLOCKED
          ? "blocked_address"
          : name === "TimeoutError" || name === "AbortError"
            ? "timeout"
            : "network",
      durationMs: Date.now() - started,
    };
  }
}

/** One attempt of one delivery; the status after it, or null when there was nothing to send. */
export async function attempt(
  tenantId: string,
  deliveryId: string,
  send: typeof post = post,
): Promise<DeliveryStatus | null> {
  const orm = await getOrm();
  const job = await withTenant(orm, { tenantID: tenantId }, async (em) => {
    const d = await em.findOne(WebhookDeliveryRow, { id: deliveryId as never });
    if (!d || d.status === "succeeded" || d.status === "failed") return null;
    const ep = await em.findOne(WebhookEndpointRow, { id: d.endpointId as never });
    if (!ep || ep.status !== "enabled") {
      d.status = "failed";
      d.lastError = "endpoint_disabled";
      d.updatedAt = new Date();
      await em.flush();
      return null;
    }
    return {
      url: ep.url,
      secret: keyring().open({ keyId: ep.secretKeyId, blob: ep.secretBlob }, ep.id as string),
      messageId: d.messageId,
      body: d.payload,
    };
  });
  if (!job) return null;
  const r = await send(job);
  return withTenant(orm, { tenantID: tenantId }, async (em) => {
    const d = await em.findOneOrFail(WebhookDeliveryRow, { id: deliveryId as never });
    d.attempts += 1;
    d.status = afterAttempt(d.attempts, r.ok);
    d.lastAttemptAt = new Date();
    d.lastStatusCode = r.statusCode;
    d.lastError = r.error;
    d.durationMs = r.durationMs;
    d.updatedAt = d.lastAttemptAt;
    await em.flush();
    return d.status as DeliveryStatus;
  });
}

// --- subscriptions ---------------------------------------------------------------------------------

export const _worker = new Subscription(deliveryRequested, "webhook-delivery-worker", {
  handler: async (msg) => {
    // Throwing hands the retry (and its backoff) to Encore; MAX_ATTEMPTS = 1 + maxRetries.
    if ((await attempt(msg.tenantId, msg.deliveryId)) === "retrying")
      throw new Error("webhook delivery failed; retrying");
  },
  retryPolicy: { minBackoff: "30s", maxBackoff: "1h", maxRetries: 7 },
});

export const _athleteRegistered = new Subscription(
  athleteRegistered,
  "webhooks-athlete-registered",
  {
    handler: async (msg) => void (await fanOut(fromAthleteRegistered(msg))),
  },
);

export const _invoiceChanged = new Subscription(invoiceChanged, "webhooks-invoice-changed", {
  handler: async (msg) => {
    const e = fromInvoiceChanged(msg);
    if (e) await fanOut(e);
  },
});

export const _attendanceSubmitted = new Subscription(
  attendanceSubmitted,
  "webhooks-attendance-submitted",
  {
    handler: async (msg) => void (await fanOut(fromAttendanceSubmitted(msg))),
  },
);
