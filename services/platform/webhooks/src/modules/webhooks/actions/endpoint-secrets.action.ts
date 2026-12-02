// Academorix file contract:
// Purpose: Holds the hand-written createEndpoint and rotateSecret endpoints, which make and seal the signing secret inside the replay and answer it once, outside it.
// Boundary: what endpoint-secrets.action declares and nothing the rest of the webhooks module owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md
import { newPublicId, withTenant } from "@academorix/db";
import { api, type Header } from "encore.dev/api";

import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { recordAudit } from "../functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import {
  endpointUrlProblem,
  newSigningSecret,
  normalizeEvents,
} from "../functions/domain.function";
import { WebhookEndpointRow } from "../../../database/entities/entities";
import {
  authorize,
  endpointWire,
  loadEndpoint,
  rootPathOf,
  validDescription,
} from "../services/webhook-handlers.service";
import { getOrm } from "../../../database/orm";
import { keyring } from "../services/secrets.service";
import type { CreateEndpointRequest, EndpointWithSecret } from "../services/wire.service";

/*
 * `POST /webhooks/endpoints` and `POST /webhooks/endpoints/:id/rotate-secret`, written by hand
 * (not generated), moved here unchanged from api.ts. Both make a signing secret inside the
 * replay, seal it, and answer it ONCE: it is added to the answer outside the idempotent call, so
 * the stored (cached) answer never holds it and a retry gets `secret: null`. A generated wrapper
 * has no step after the replay. See service.declaration.ts.
 */

const MAX_ENDPOINTS = 20;

export const createEndpoint = api(
  { expose: true, auth: true, method: "POST", path: "/webhooks/endpoints", sensitive: true },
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

export const rotateSecret = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/webhooks/endpoints/:id/rotate-secret",
    sensitive: true,
  },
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
