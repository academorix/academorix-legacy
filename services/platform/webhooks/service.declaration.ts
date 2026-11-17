// Academorix file contract:
// Purpose: The declaration of the webhooks service, the one file encore-gen generates the root files from.
// Boundary: what service.declaration declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import { defineService } from "../../lib/kit/declaration";

/*
 * The declaration of the webhooks service: what tools/scripts/gen-service.mjs reads (it never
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
    summary: `webhooks' part of tenant erasure (docs/policies/tenant-erasure.md): on \`due\`, hard-delete
every tenant-owned table — endpoint configs and delivery records are operational data.
\`requested\` / \`cancelled\` change nothing. Idempotent: a redelivery deletes zero rows.`,
  },
  resources: {
    topics: [
      {
        name: "webhook-delivery-requested",
        export: "deliveryRequested",
        file: "./src/modules/webhooks/events/delivery-requested.event",
      },
    ],
  },
  order: [
    "catalog",
    "listEndpoints",
    "updateEndpoint",
    "sendTest",
    "listDeliveries",
    "replayDelivery",
  ],
  handWritten: {
    endpoints: [
      { export: "createEndpoint", file: "./src/modules/webhooks/actions/endpoint-secrets.action" },
      { export: "rotateSecret", file: "./src/modules/webhooks/actions/endpoint-secrets.action" },
      {
        export: "purgeDeliveriesDaily",
        file: "./src/modules/webhooks/actions/purge-deliveries.action",
      },
    ],
  },
});
