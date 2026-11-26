import {
  decodeCursor,
  encodeCursor,
  fromPublicId,
  newPublicId,
  pageLimit,
  withTenant,
} from "@academorix/db";
import { api, type Header, type Query } from "encore.dev/api";

import type { AuthData } from "../../lib/auth-data";
import { requirePermission, tenantCaller } from "../../lib/authz";
import { coded, guard } from "../../lib/errors";
import { idempotent, idempotencyActor } from "../../lib/idempotency";
import { recordAudit } from "./audit-publish";
import { idempotencyStore } from "./cache";
import { fanOut, queue } from "./dispatch";
import {
  endpointUrlProblem,
  newSigningSecret,
  normalizeEvents,
  WEBHOOK_EVENTS,
  type DeliveryStatus,
} from "./domain";
import {
  WebhookDeliveryRow,
  WebhookEndpointRow,
  type WebhookDeliveryEntity,
  type WebhookEndpointEntity,
} from "./entities";
import { getOrm } from "./orm";
import { keyring } from "./secrets";

/*
 * Settings → Integrations → Webhooks (BL 20.29, ADR 0022). Tenant from AuthData only; viewing
 * needs `settings.tenant.view`, changing `settings.tenant.edit`, both at the academy root.
 *
 *   GET  /webhooks/catalog                          the public event types
 *   GET  /webhooks/endpoints                        the academy's endpoints
 *   POST /webhooks/endpoints                        add one; the signing secret is returned once
 *   PATCH /webhooks/endpoints/:id                   url, description, events, enabled
 *   POST /webhooks/endpoints/:id/rotate-secret      a new secret, returned once
 *   POST /webhooks/endpoints/:id/test               queue a `webhook.test` delivery
 *   GET  /webhooks/deliveries                       the delivery log (cursor-paginated)
 *   POST /webhooks/deliveries/:id/replay            send a delivery again (same payload + webhook-id)
 */

export interface WebhookEndpointWire {
  id: string;
  url: string;
  description: string | null;
  events: string[];
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface WebhookDeliveryWire {
  id: string;
  endpointId: string;
  /** The `webhook-id` the receiver dedupes on. */
  messageId: string;
  eventType: string;
  status: DeliveryStatus;
  attempts: number;
  lastAttemptAt: string | null;
  lastStatusCode: number | null;
  /** A short code (timeout, network, http_500, endpoint_disabled), never a response body. */
  lastError: string | null;
  durationMs: number | null;
  replayOf: string | null;
  /** The exact JSON body sent (ids and non-personal facts only). */
  payload: string;
  createdAt: string;
}

const rootPathOf = (paths: readonly string[]): string | null =>
  [...new Set(paths.map((p) => p.split(".")[0]!).filter(Boolean))].sort()[0] ?? null;

function authorize(manage: boolean): AuthData & { tenantID: string } {
  const a = tenantCaller();
  const root = rootPathOf(a.grantedPaths);
  if (!root) throw coded.permissionDenied("missing_permission", "missing permission");
  requirePermission(a, manage ? "settings.tenant.edit" : "settings.tenant.view", root);
  return a;
}

const endpointWire = (e: WebhookEndpointEntity): WebhookEndpointWire => ({
  id: e.id as string,
  url: e.url,
  description: e.description ?? null,
  events: [...e.events],
  enabled: e.status === "enabled",
  createdAt: e.createdAt.toISOString(),
  updatedAt: e.updatedAt.toISOString(),
});

const deliveryWire = (d: WebhookDeliveryEntity): WebhookDeliveryWire => ({
  id: d.id as string,
  endpointId: d.endpointId as string,
  messageId: d.messageId,
  eventType: d.eventType,
  status: d.status as DeliveryStatus,
  attempts: d.attempts,
  lastAttemptAt: d.lastAttemptAt?.toISOString() ?? null,
  lastStatusCode: d.lastStatusCode ?? null,
  lastError: d.lastError ?? null,
  durationMs: d.durationMs ?? null,
  replayOf: (d.replayOf as string | null) ?? null,
  payload: d.payload,
  createdAt: d.createdAt.toISOString(),
});

function checkId(kind: "webhookEndpoint" | "webhookDelivery", id: string): void {
  try {
    fromPublicId(kind, id);
  } catch {
    throw coded.invalidArgument(
      "invalid_id",
      `not a ${kind === "webhookEndpoint" ? "webhook endpoint" : "delivery"} id`,
    );
  }
}

type Em = Parameters<Parameters<typeof withTenant>[2]>[0];

async function loadEndpoint(em: Em, id: string): Promise<WebhookEndpointEntity> {
  checkId("webhookEndpoint", id);
  const e = await em.findOne(WebhookEndpointRow, { id: id as never });
  if (!e) throw coded.notFound("webhook_endpoint_not_found", "webhook endpoint not found");
  return e;
}

function validDescription(d: string | null | undefined): string | null {
  const v = d?.trim() ?? "";
  if (v.length > 200)
    throw coded.invalidArgument(
      "webhook_description_too_long",
      "description is at most 200 characters",
    );
  return v || null;
}

// --- catalog -------------------------------------------------------------------------------------

export interface CatalogResponse {
  events: { type: string; group: string; version: number }[];
}

export const catalog = api(
  { expose: true, auth: true, method: "GET", path: "/webhooks/catalog" },
  async (): Promise<CatalogResponse> =>
    guard(async () => {
      authorize(false);
      return { events: WEBHOOK_EVENTS.map((e) => ({ type: e.type, group: e.group, version: 1 })) };
    }),
);

// --- endpoints -----------------------------------------------------------------------------------

export const listEndpoints = api(
  { expose: true, auth: true, method: "GET", path: "/webhooks/endpoints" },
  async (): Promise<{ items: WebhookEndpointWire[] }> =>
    guard(async () => {
      const a = authorize(false);
      return withTenant(await getOrm(), a, async (em) => ({
        items: (
          await em.find(WebhookEndpointRow, {}, { orderBy: { createdAt: "desc" }, limit: 100 })
        ).map(endpointWire),
      }));
    }),
);

interface CreateEndpointRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  url: string;
  events: string[];
  description?: string | null;
}

export interface EndpointWithSecret {
  endpoint: WebhookEndpointWire;
  /** `whsec_…`, shown once. Null when an idempotent retry answered (rotate to get a new one). */
  secret: string | null;
}

const MAX_ENDPOINTS = 20;

export const createEndpoint = api(
  { expose: true, auth: true, method: "POST", path: "/webhooks/endpoints" },
  async (req: CreateEndpointRequest): Promise<EndpointWithSecret> =>
    guard(async () => {
      const a = authorize(true);
      const problem = endpointUrlProblem(req.url);
      if (problem) throw coded.invalidArgument("webhook_url_invalid", problem);
      const events = normalizeEvents(req.events ?? []);
      if (typeof events === "string") throw coded.invalidArgument("webhook_events_invalid", events);
      const description = validDescription(req.description);
      let fresh: string | null = null; // never cached: a retry gets null, not the secret
      const endpoint = await idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "createEndpoint",
          key: req.idempotencyKey,
        },
        async () => {
          const secret = newSigningSecret();
          const id = newPublicId("webhookEndpoint");
          const sealed = keyring().seal(secret, id);
          const row = await withTenant(await getOrm(), a, async (em) => {
            if ((await em.count(WebhookEndpointRow, {})) >= MAX_ENDPOINTS)
              throw coded.failedPrecondition(
                "webhook_endpoint_limit",
                `an academy can have at most ${MAX_ENDPOINTS} endpoints`,
              );
            const now = new Date();
            const e = em.create(WebhookEndpointRow, {
              id: id as never,
              tenantId: a.tenantID as never,
              url: req.url,
              description,
              events,
              status: "enabled",
              secretKeyId: sealed.keyId,
              secretBlob: sealed.blob,
              createdBy: a.userID as never,
              createdAt: now,
              updatedAt: now,
            });
            await em.flush();
            return endpointWire(e);
          });
          await recordAudit(a, a.tenantID, {
            action: "webhook_endpoint.created",
            scopePath: rootPathOf(a.grantedPaths)!,
            target: { type: "webhook_endpoint", id },
            changes: [
              { field: "url", after: req.url, class: "internal" },
              { field: "events", after: events, class: "public" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          fresh = secret;
          return row;
        },
      );
      return { endpoint, secret: fresh };
    }),
);

interface UpdateEndpointRequest {
  id: string;
  idempotencyKey: Header<"Idempotency-Key">;
  url?: string;
  events?: string[];
  description?: string | null;
  enabled?: boolean;
}

export const updateEndpoint = api(
  { expose: true, auth: true, method: "PATCH", path: "/webhooks/endpoints/:id" },
  async (req: UpdateEndpointRequest): Promise<WebhookEndpointWire> =>
    guard(async () => {
      const a = authorize(true);
      if (req.url !== undefined) {
        const problem = endpointUrlProblem(req.url);
        if (problem) throw coded.invalidArgument("webhook_url_invalid", problem);
      }
      const events = req.events === undefined ? undefined : normalizeEvents(req.events);
      if (typeof events === "string") throw coded.invalidArgument("webhook_events_invalid", events);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `updateEndpoint:${req.id}`,
          key: req.idempotencyKey,
        },
        async () => {
          const { wire, changes } = await withTenant(await getOrm(), a, async (em) => {
            const e = await loadEndpoint(em, req.id);
            const diff: { field: string; before: unknown; after: unknown; class: string }[] = [];
            if (req.url !== undefined && req.url !== e.url) {
              diff.push({ field: "url", before: e.url, after: req.url, class: "internal" });
              e.url = req.url;
            }
            if (events !== undefined) {
              diff.push({ field: "events", before: [...e.events], after: events, class: "public" });
              e.events = events;
            }
            if (req.description !== undefined) e.description = validDescription(req.description);
            if (req.enabled !== undefined) {
              const status = req.enabled ? "enabled" : "disabled";
              if (status !== e.status)
                diff.push({ field: "status", before: e.status, after: status, class: "public" });
              e.status = status;
            }
            e.updatedAt = new Date();
            await em.flush();
            return { wire: endpointWire(e), changes: diff };
          });
          if (changes.length)
            await recordAudit(a, a.tenantID, {
              action: "webhook_endpoint.updated",
              scopePath: rootPathOf(a.grantedPaths)!,
              target: { type: "webhook_endpoint", id: req.id },
              changes,
              idempotencyKey: req.idempotencyKey,
            });
          return wire;
        },
      );
    }),
);

export const rotateSecret = api(
  { expose: true, auth: true, method: "POST", path: "/webhooks/endpoints/:id/rotate-secret" },
  async (req: {
    id: string;
    idempotencyKey: Header<"Idempotency-Key">;
  }): Promise<EndpointWithSecret> =>
    guard(async () => {
      const a = authorize(true);
      let fresh: string | null = null;
      const endpoint = await idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `rotateSecret:${req.id}`,
          key: req.idempotencyKey,
        },
        async () => {
          const secret = newSigningSecret();
          const wire = await withTenant(await getOrm(), a, async (em) => {
            const e = await loadEndpoint(em, req.id);
            const sealed = keyring().seal(secret, e.id as string);
            e.secretKeyId = sealed.keyId;
            e.secretBlob = sealed.blob;
            e.updatedAt = new Date();
            await em.flush();
            return endpointWire(e);
          });
          await recordAudit(a, a.tenantID, {
            action: "webhook_endpoint.secret_rotated",
            scopePath: rootPathOf(a.grantedPaths)!,
            target: { type: "webhook_endpoint", id: req.id },
            idempotencyKey: req.idempotencyKey,
          });
          fresh = secret;
          return wire;
        },
      );
      return { endpoint, secret: fresh };
    }),
);

export const sendTest = api(
  { expose: true, auth: true, method: "POST", path: "/webhooks/endpoints/:id/test" },
  async (req: {
    id: string;
    idempotencyKey: Header<"Idempotency-Key">;
  }): Promise<{ deliveryId: string | null }> =>
    guard(async () => {
      const a = authorize(true);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `sendTest:${req.id}`,
          key: req.idempotencyKey,
        },
        async () => {
          const e = await withTenant(await getOrm(), a, (em) => loadEndpoint(em, req.id));
          if (e.status !== "enabled")
            throw coded.failedPrecondition(
              "webhook_endpoint_disabled",
              "enable the endpoint first",
            );
          const [deliveryId] = await fanOut(
            {
              type: "webhook.test",
              key: `webhook.test:${req.idempotencyKey}`,
              tenantId: a.tenantID,
              occurredAt: new Date().toISOString(),
              data: { endpointId: req.id },
            },
            req.id,
          );
          return { deliveryId: deliveryId ?? null };
        },
      );
    }),
);

// --- delivery log ----------------------------------------------------------------------------------

interface ListDeliveriesRequest {
  endpointId?: Query<string>;
  status?: Query<string>;
  cursor?: Query<string>;
  limit?: Query<number>;
}

const STATUSES = new Set(["pending", "retrying", "succeeded", "failed"]);

export const listDeliveries = api(
  { expose: true, auth: true, method: "GET", path: "/webhooks/deliveries" },
  async (
    req: ListDeliveriesRequest,
  ): Promise<{ items: WebhookDeliveryWire[]; nextCursor: string | null }> =>
    guard(async () => {
      const a = authorize(false);
      if (req.endpointId) checkId("webhookEndpoint", req.endpointId);
      if (req.status && !STATUSES.has(req.status))
        throw coded.invalidArgument("webhook_status_unknown", "unknown status");
      let cursor: ReturnType<typeof decodeCursor>;
      try {
        cursor = decodeCursor(req.cursor);
        if (cursor) {
          if (Number.isNaN(Date.parse(String(cursor.k)))) throw new Error("bad k");
          fromPublicId("webhookDelivery", cursor.id);
        }
      } catch {
        throw coded.invalidArgument("invalid_cursor", "invalid cursor");
      }
      const limit = pageLimit(req.limit);
      return withTenant(await getOrm(), a, async (em) => {
        const at = cursor ? new Date(String(cursor.k)) : null;
        const rows = await em.find(
          WebhookDeliveryRow,
          {
            ...(req.endpointId ? { endpointId: req.endpointId as never } : {}),
            ...(req.status ? { status: req.status } : {}),
            ...(cursor && at
              ? {
                  $or: [
                    { createdAt: { $lt: at } },
                    { createdAt: at, id: { $lt: cursor.id as never } },
                  ],
                }
              : {}),
          },
          { orderBy: [{ createdAt: "desc" }, { id: "desc" }], limit: limit + 1 },
        );
        const page = rows.slice(0, limit);
        const last = page[page.length - 1];
        return {
          items: page.map(deliveryWire),
          nextCursor:
            rows.length > limit && last
              ? encodeCursor({ k: last.createdAt.toISOString(), id: last.id as string })
              : null,
        };
      });
    }),
);

export const replayDelivery = api(
  { expose: true, auth: true, method: "POST", path: "/webhooks/deliveries/:id/replay" },
  async (req: {
    id: string;
    idempotencyKey: Header<"Idempotency-Key">;
  }): Promise<WebhookDeliveryWire> =>
    guard(async () => {
      const a = authorize(true);
      checkId("webhookDelivery", req.id);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `replay:${req.id}`,
          key: req.idempotencyKey,
        },
        async () => {
          // idem-sweep: checked. Authorised above; the not-found is the delivery's own existence.
          const copy = await withTenant(await getOrm(), a, async (em) => {
            const d = await em.findOne(WebhookDeliveryRow, { id: req.id as never });
            if (!d) throw coded.notFound("webhook_delivery_not_found", "delivery not found");
            const ep = await em.findOne(WebhookEndpointRow, { id: d.endpointId as never });
            if (ep?.status !== "enabled")
              throw coded.failedPrecondition(
                "webhook_endpoint_disabled",
                "enable the endpoint first",
              );
            const id = newPublicId("webhookDelivery");
            const now = new Date();
            const c = em.create(WebhookDeliveryRow, {
              id: id as never,
              tenantId: a.tenantID as never,
              endpointId: d.endpointId,
              messageId: d.messageId,
              eventType: d.eventType,
              eventKey: `${d.eventKey}:replay:${id}`,
              payload: d.payload,
              status: "pending",
              attempts: 0,
              lastAttemptAt: null,
              lastStatusCode: null,
              lastError: null,
              durationMs: null,
              replayOf: d.id,
              createdAt: now,
              updatedAt: now,
            });
            await em.flush();
            return deliveryWire(c);
          });
          await queue(a.tenantID, [copy.id]);
          return copy;
        },
      );
    }),
);
