import { defineService } from "../../service-kit/kit/declaration";

/*
 * The declaration of the webhooks service: what packages/academorix/cli/src/core/scripts/gen/gen-service.script.mjs reads (it never
 * runs this file) to write encore.service.ts, db.ts, orm.ts, cache.ts, audit-publish.ts,
 * support-recorder.ts, erasure.ts and api.ts. Literals only. Texts (summary, request, response)
 * are copied character for character from the source they replace: the typed client names each
 * request type, and the catalogue records each request text. `doc: null` is an endpoint with no
 * JSDoc today (adding one would add a comment to the typed client).
 *
 * Viewing needs `settings.tenant.view` and changing `settings.tenant.edit`, both AT THE ACADEMY
 * ROOT: the scope hook `academyRoot` (handlers.ts) answers the root of the caller's grants, or the
 * service's own `missing_permission` refusal when there is none, and the wrapper checks the
 * permission at it (`scope: null` would admit a branch-level holder).
 *
 * `sendTest` and `replayDelivery` record no audit line today (`audit: null`) and none is invented.
 * Each queues work for the delivery worker AFTER its transaction has committed, inside the replay:
 * that is `finish` (an awaited call; its answer is the response). sendTest's "endpoint disabled"
 * check moves inside the transaction (a read-only one) so that finish holds no row.
 *
 * `catalog` reads no table: it is `db: false`, so its wrapper opens no ORM and no transaction.
 *
 * Written by hand, listed under handWritten: `createEndpoint` and `rotateSecret` (the signing
 * secret is answered ONCE, added to the response outside the idempotent call so the stored answer
 * never holds it) and the internal cron endpoint (retention.ts). Left as they are: events.ts (the topic), the
 * four subscriptions in dispatch.ts (events.json reads each owner's `from...` mapper out of the
 * Subscription call), jobs.ts (the cron) and secrets.ts (the keyring: a secret name only).
 * Payloads carry ids and non-personal facts, money as integer minor units; what is stored,
 * logged, returned or audited does not change.
 */
export const declaration = defineService({
  name: "webhooks",
  summary: `webhooks — outbound webhooks (BL 20.29, ADR 0022): an academy's endpoints, the public event
catalog, Standard Webhooks signing, retries with backoff and the delivery log with replay.
Fans out from the owners' pub/sub events; payloads carry ids and non-personal facts only.`,
  middlewares: [
    "principalGuard",
    "readOnlyAuthExposed",
    "readOnlyAuthInternal",
    "readOnlyGuard",
    "impersonationGuard(supportRecorder)",
  ],
  database: {
    name: "webhooks",
    migrations: "./migrations",
    entities: ["WebhookEndpointRow", "WebhookDeliveryRow"],
  },
  idempotency: { keyspace: "idempotencyStore", hours: 24 },
  audit: { recorders: ["recordAudit"] },
  erasure: {
    mode: "standard",
    summary: `webhooks' part of tenant erasure (apps/academorix/docs/src/internal/policies/tenant-erasure.md): on \`due\`, hard-delete
every tenant-owned table — endpoint configs and delivery records are operational data.
\`requested\` / \`cancelled\` change nothing. Idempotent: a redelivery deletes zero rows.`,
  },
  resources: {
    topics: [
      {
        name: "webhook-delivery-requested",
        export: "deliveryRequested",
        file: "./modules/webhooks/events/delivery-requested.event",
      },
    ],
  },
  endpoints: [
    {
      kind: "query",
      name: "catalog",
      doc: null,
      http: { method: "GET", path: "/webhooks/catalog", expose: true, auth: true },
      permission: {
        key: "settings.tenant.view",
        scope: {
          from: {
            file: "./modules/webhooks/services/webhook-handlers.service",
            export: "academyRoot",
          },
        },
      },
      db: false,
      request: null,
      response: "CatalogResponse",
      typeImports: [
        { from: "./modules/webhooks/services/wire.service", names: ["CatalogResponse"] },
      ],
      handler: {
        file: "./modules/webhooks/services/webhook-handlers.service",
        export: "catalogHandler",
      },
    },
    {
      kind: "query",
      name: "listEndpoints",
      doc: null,
      http: { method: "GET", path: "/webhooks/endpoints", expose: true, auth: true },
      permission: {
        key: "settings.tenant.view",
        scope: {
          from: {
            file: "./modules/webhooks/services/webhook-handlers.service",
            export: "academyRoot",
          },
        },
      },
      request: null,
      response: "{ items: WebhookEndpointWire[] }",
      typeImports: [
        { from: "./modules/webhooks/services/wire.service", names: ["WebhookEndpointWire"] },
      ],
      handler: {
        file: "./modules/webhooks/services/webhook-handlers.service",
        export: "listEndpointsHandler",
      },
    },
    {
      kind: "action",
      name: "updateEndpoint",
      doc: null,
      http: { method: "PATCH", path: "/webhooks/endpoints/:id", expose: true, auth: true },
      permission: {
        key: "settings.tenant.edit",
        scope: {
          from: {
            file: "./modules/webhooks/services/webhook-handlers.service",
            export: "academyRoot",
          },
        },
      },
      idempotency: { op: "updateEndpoint:{req.id}" },
      audit: { action: "webhook_endpoint.updated" },
      prepare: {
        file: "./modules/webhooks/services/webhook-handlers.service",
        export: "prepareUpdateEndpoint",
      },
      request: "UpdateEndpointRequest",
      response: "WebhookEndpointWire",
      typeImports: [
        {
          from: "./modules/webhooks/services/wire.service",
          names: ["UpdateEndpointRequest", "WebhookEndpointWire"],
        },
      ],
      handler: {
        file: "./modules/webhooks/services/webhook-handlers.service",
        export: "updateEndpointHandler",
      },
    },
    {
      kind: "action",
      name: "sendTest",
      doc: null,
      http: { method: "POST", path: "/webhooks/endpoints/:id/test", expose: true, auth: true },
      permission: {
        key: "settings.tenant.edit",
        scope: {
          from: {
            file: "./modules/webhooks/services/webhook-handlers.service",
            export: "academyRoot",
          },
        },
      },
      idempotency: { op: "sendTest:{req.id}" },
      audit: null,
      finish: {
        file: "./modules/webhooks/services/webhook-handlers.service",
        export: "finishSendTest",
      },
      request: '{ id: string; idempotencyKey: Header<"Idempotency-Key"> }',
      response: "{ deliveryId: string | null }",
      typeImports: [],
      handler: {
        file: "./modules/webhooks/services/webhook-handlers.service",
        export: "sendTestHandler",
      },
    },
    {
      kind: "query",
      name: "listDeliveries",
      doc: null,
      http: { method: "GET", path: "/webhooks/deliveries", expose: true, auth: true },
      permission: {
        key: "settings.tenant.view",
        scope: {
          from: {
            file: "./modules/webhooks/services/webhook-handlers.service",
            export: "academyRoot",
          },
        },
      },
      prepare: {
        file: "./modules/webhooks/services/webhook-handlers.service",
        export: "prepareListDeliveries",
      },
      request: "ListDeliveriesRequest",
      response: "{ items: WebhookDeliveryWire[]; nextCursor: string | null }",
      typeImports: [
        {
          from: "./modules/webhooks/services/wire.service",
          names: ["ListDeliveriesRequest", "WebhookDeliveryWire"],
        },
      ],
      handler: {
        file: "./modules/webhooks/services/webhook-handlers.service",
        export: "listDeliveriesHandler",
      },
    },
    {
      kind: "action",
      name: "replayDelivery",
      doc: null,
      http: { method: "POST", path: "/webhooks/deliveries/:id/replay", expose: true, auth: true },
      permission: {
        key: "settings.tenant.edit",
        scope: {
          from: {
            file: "./modules/webhooks/services/webhook-handlers.service",
            export: "academyRoot",
          },
        },
      },
      idempotency: { op: "replay:{req.id}" },
      audit: null,
      prepare: {
        file: "./modules/webhooks/services/webhook-handlers.service",
        export: "prepareReplayDelivery",
      },
      finish: {
        file: "./modules/webhooks/services/webhook-handlers.service",
        export: "finishReplayDelivery",
      },
      request: '{ id: string; idempotencyKey: Header<"Idempotency-Key"> }',
      response: "WebhookDeliveryWire",
      typeImports: [
        { from: "./modules/webhooks/services/wire.service", names: ["WebhookDeliveryWire"] },
      ],
      handler: {
        file: "./modules/webhooks/services/webhook-handlers.service",
        export: "replayDeliveryHandler",
      },
    },
  ],
  handWritten: {
    endpoints: [
      { export: "createEndpoint", file: "./modules/webhooks/actions/endpoint-secrets.action" },
      { export: "rotateSecret", file: "./modules/webhooks/actions/endpoint-secrets.action" },
      {
        export: "purgeDeliveriesDaily",
        file: "./modules/webhooks/actions/purge-deliveries.action",
      },
    ],
  },
});
