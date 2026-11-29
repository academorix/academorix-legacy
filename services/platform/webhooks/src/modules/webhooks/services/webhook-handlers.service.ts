// Academorix file contract:
// Purpose: Holds the handler, prepare and finish functions of the six generated endpoints (catalog, endpoint list and update, send test, delivery list and replay) with the academy-root permission rule, id checks and wire mapping.
// Boundary: what webhook-handlers.service declares and nothing the rest of the webhooks module owns.
// Runtime: node
// Governing contract: apps/docs/src/internal/standards/member-standard-2026-11.md
import { decodeCursor, encodeCursor, fromPublicId, newPublicId, pageLimit } from "@academorix/db";

import type { AuthData } from "../../../../../../lib/auth-data";
import { requirePermission, tenantCaller } from "../../../../../../lib/authz";
import { coded } from "../../../../../../lib/errors";
import type { ActionContext, ActionResult, Caller, Em } from "../../../../../../lib/kit/action";
import { fanOut, queue } from "../../../../dispatch";
import {
  endpointUrlProblem,
  normalizeEvents,
  WEBHOOK_EVENTS,
  type DeliveryStatus,
} from "../../../../domain";
import {
  WebhookDeliveryRow,
  WebhookEndpointRow,
  type WebhookDeliveryEntity,
  type WebhookEndpointEntity,
} from "../../../../entities";
import type {
  CatalogResponse,
  ListDeliveriesRequest,
  UpdateEndpointRequest,
  WebhookDeliveryWire,
  WebhookEndpointWire,
} from "../../../../wire";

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
 *
 * The shared helpers of the endpoints, and the handlers of the six the generator writes (catalog,
 * listEndpoints, updateEndpoint, sendTest, listDeliveries, replayDelivery); their wrappers are in
 * the generated api.ts. createEndpoint and rotateSecret are written by hand (signing.ts): see
 * service.declaration.ts.
 */

export const rootPathOf = (paths: readonly string[]): string | null =>
  [...new Set(paths.map((p) => p.split(".")[0]!).filter(Boolean))].sort()[0] ?? null;

/** The academy root of the caller's grants; the generated wrapper checks the permission at it. */
export function academyRoot(a: AuthData): string {
  const root = rootPathOf(a.grantedPaths);
  if (!root) throw coded.permissionDenied("missing_permission", "missing permission");
  return root;
}

/** The same two steps for the hand-written endpoints (the generated ones use `academyRoot`). */
export function authorize(manage: boolean): AuthData & { tenantID: string } {
  const a = tenantCaller();
  const root = rootPathOf(a.grantedPaths);
  if (!root) throw coded.permissionDenied("missing_permission", "missing permission");
  requirePermission(a, manage ? "settings.tenant.edit" : "settings.tenant.view", root);
  return a;
}

export const endpointWire = (e: WebhookEndpointEntity): WebhookEndpointWire => ({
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

export function checkId(kind: "webhookEndpoint" | "webhookDelivery", id: string): void {
  try {
    fromPublicId(kind, id);
  } catch {
    throw coded.invalidArgument(
      "invalid_id",
      `not a ${kind === "webhookEndpoint" ? "webhook endpoint" : "delivery"} id`,
    );
  }
}

export async function loadEndpoint(em: Em, id: string): Promise<WebhookEndpointEntity> {
  checkId("webhookEndpoint", id);
  const e = await em.findOne(WebhookEndpointRow, { id: id as never });
  if (!e) throw coded.notFound("webhook_endpoint_not_found", "webhook endpoint not found");
  return e;
}

export function validDescription(d: string | null | undefined): string | null {
  const v = d?.trim() ?? "";
  if (v.length > 200)
    throw coded.invalidArgument(
      "webhook_description_too_long",
      "description is at most 200 characters",
    );
  return v || null;
}

// --- catalog -------------------------------------------------------------------------------------

/** The public event types. Reads no table (`db: false`): no connection and no transaction. */
export function catalogHandler(_ctx: { a: Caller }): CatalogResponse {
  return { events: WEBHOOK_EVENTS.map((e) => ({ type: e.type, group: e.group, version: 1 })) };
}

// --- endpoints -----------------------------------------------------------------------------------

export async function listEndpointsHandler({ em }: ActionContext) {
  return {
    items: (
      await em.find(WebhookEndpointRow, {}, { orderBy: { createdAt: "desc" }, limit: 100 })
    ).map(endpointWire),
  };
}

/** Before the replay: the url and the event selection are judged (events come back normalised). */
export function prepareUpdateEndpoint(req: UpdateEndpointRequest): string[] | undefined {
  if (req.url !== undefined) {
    const problem = endpointUrlProblem(req.url);
    if (problem) throw coded.invalidArgument("webhook_url_invalid", problem);
  }
  const events = req.events === undefined ? undefined : normalizeEvents(req.events);
  if (typeof events === "string") throw coded.invalidArgument("webhook_events_invalid", events);
  return events;
}

export async function updateEndpointHandler(
  { a, em }: ActionContext,
  req: UpdateEndpointRequest,
  events: string[] | undefined,
): Promise<ActionResult<WebhookEndpointWire>> {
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
  return {
    out: endpointWire(e),
    audit: diff.length
      ? {
          scopePath: rootPathOf(a.grantedPaths)!,
          target: { type: "webhook_endpoint", id: req.id },
          changes: diff,
        }
      : null,
  };
}

/** What `finishSendTest` needs once the transaction has closed (it holds no row). */
export interface SendTestQueued {
  tenantId: string;
  endpointId: string;
  idempotencyKey: string;
}

/**
 * Reads the endpoint inside the transaction and refuses a disabled one. Records no audit line
 * (never did); the delivery is made and queued after the commit by `finishSendTest`.
 */
export async function sendTestHandler(
  { a, em }: ActionContext,
  req: { id: string; idempotencyKey: string },
): Promise<SendTestQueued> {
  const e = await loadEndpoint(em, req.id);
  if (e.status !== "enabled")
    throw coded.failedPrecondition("webhook_endpoint_disabled", "enable the endpoint first");
  return { tenantId: a.tenantID, endpointId: req.id, idempotencyKey: req.idempotencyKey };
}

/** After the commit, inside the replay: the `webhook.test` delivery (its own transaction), queued. */
export async function finishSendTest(q: SendTestQueued): Promise<{ deliveryId: string | null }> {
  const [deliveryId] = await fanOut(
    {
      type: "webhook.test",
      key: `webhook.test:${q.idempotencyKey}`,
      tenantId: q.tenantId,
      occurredAt: new Date().toISOString(),
      data: { endpointId: q.endpointId },
    },
    q.endpointId,
  );
  return { deliveryId: deliveryId ?? null };
}

// --- delivery log ----------------------------------------------------------------------------------

const STATUSES = new Set(["pending", "retrying", "succeeded", "failed"]);

/** Before the transaction: the filters and the cursor are judged; the page limit is clamped. */
export function prepareListDeliveries(req: ListDeliveriesRequest): {
  cursor: ReturnType<typeof decodeCursor>;
  limit: number;
} {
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
  return { cursor, limit: pageLimit(req.limit) };
}

export async function listDeliveriesHandler(
  { em }: ActionContext,
  req: ListDeliveriesRequest,
  { cursor, limit }: ReturnType<typeof prepareListDeliveries>,
): Promise<{ items: WebhookDeliveryWire[]; nextCursor: string | null }> {
  const at = cursor ? new Date(String(cursor.k)) : null;
  const rows = await em.find(
    WebhookDeliveryRow,
    {
      ...(req.endpointId ? { endpointId: req.endpointId as never } : {}),
      ...(req.status ? { status: req.status } : {}),
      ...(cursor && at
        ? {
            $or: [{ createdAt: { $lt: at } }, { createdAt: at, id: { $lt: cursor.id as never } }],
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
}

/** Before the replay: the delivery id's shape. */
export function prepareReplayDelivery(req: { id: string }): void {
  checkId("webhookDelivery", req.id);
}

/** What `finishReplayDelivery` needs once the transaction has closed. */
export interface ReplayCopy {
  tenantId: string;
  copy: WebhookDeliveryWire;
}

/** Copies the delivery (same payload and webhook-id) as a new pending one. No audit line (never did). */
export async function replayDeliveryHandler(
  { a, em }: ActionContext,
  req: { id: string },
  _prepared: void,
): Promise<ReplayCopy> {
  const d = await em.findOne(WebhookDeliveryRow, { id: req.id as never });
  // idem-sweep: checked. Authorised in front of the helper (api.ts); the not-found is the
  // delivery's own existence.
  if (!d) throw coded.notFound("webhook_delivery_not_found", "delivery not found");
  const ep = await em.findOne(WebhookEndpointRow, { id: d.endpointId as never });
  if (ep?.status !== "enabled")
    throw coded.failedPrecondition("webhook_endpoint_disabled", "enable the endpoint first");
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
  return { tenantId: a.tenantID, copy: deliveryWire(c) };
}

/** After the commit, inside the replay: the copy is queued for the worker, then answered. */
export async function finishReplayDelivery({
  tenantId,
  copy,
}: ReplayCopy): Promise<WebhookDeliveryWire> {
  await queue(tenantId, [copy.id]);
  return copy;
}
