import { defineService } from "../../../platform/service-kit/kit/declaration";

/*
 * The declaration of the wallet service: what packages/academorix/cli/src/core/scripts/gen/gen-service.script.mjs reads (it never runs
 * this file) to write encore.service.ts, db.ts, orm.ts, cache.ts, audit-publish.ts, erasure.ts
 * and api.ts. Literals only. Texts (summary, request, response) are copied character for
 * character from the source they replace: the typed client names each request type, and the
 * catalogue records each request text. `doc: null` is an endpoint with no JSDoc today (adding one
 * would add a comment to the typed client).
 *
 * Written by hand, listed under handWritten: `issuePass` and `issueOwnPass` (ACA-1283) (they call
 * people / tenancy before their
 * transaction, records several audit lines of two actions, and builds the answer after the audit
 * with the provider secrets) and `resolvePass` (internal: a POST that reads, called by the desk).
 * `secrets.ts`, `apple.ts` and `google.ts` are not touched by the generator.
 *
 * Both generated writes and reads are for any member of the academy: the rule is on the row (the
 * holder; for someone else's pass a permission scoped to that person, passes.ts), so `permission`
 * is "member"; revokePass reads that rule in its `prepare` (caller, async), in front of the replay
 * (C-37, ACA-830).
 */
export const declaration = defineService({
  name: "wallet",
  summary: `wallet — Apple Wallet and Google Wallet passes (row 2.21, ADR 0023). The QR on a pass is an
opaque, revocable token (only its hash is stored); the desk resolves it through \`resolvePass\`.
Product-agnostic: it never decides what a pass permits.
\`humanOnly\`: adding a pass to a phone is a person's act, never an API key's.`,
  middlewares: [
    "principalGuard",
    "readOnlyAuthExposed",
    "readOnlyAuthInternal",
    "humanOnly",
    "suspendedGuard",
  ],
  database: {
    name: "wallet",
    migrations: "./migrations",
    entities: ["WalletPassRow"],
  },
  idempotency: { keyspace: "idempotencyStore", hours: 24 },
  audit: { recorders: ["recordAudit"] },
  erasure: {
    mode: "standard",
    summary: `wallet's part of tenant erasure (apps/academorix/docs/src/internal/policies/tenant-erasure.md): on \`due\`, hard-delete
every tenant-owned table — wallet passes are personal data (a holder's device pass).
\`requested\` / \`cancelled\` change nothing. Idempotent: a redelivery deletes zero rows.`,
  },
  endpoints: [
    {
      kind: "query",
      name: "listPasses",
      doc: null,
      http: { method: "GET", path: "/wallet/passes", expose: true, auth: true },
      permission: "member",
      request: null,
      response: "{ items: WalletPassWire[] }",
      typeImports: [{ from: "./modules/wallet/services/wire.service", names: ["WalletPassWire"] }],
      handler: { file: "./modules/wallet/services/passes.service", export: "listPassesHandler" },
      // the caller's own passes only (holderUserId is the caller)
      meta: { risk: "L0" },
    },
    {
      kind: "action",
      name: "revokePass",
      doc: null,
      http: { method: "PUT", path: "/wallet/passes/:id/revoke", expose: true, auth: true },
      permission: "member",
      idempotency: { op: "revoke:{req.id}" },
      audit: { action: "wallet_pass.revoked" },
      prepare: {
        file: "./modules/wallet/services/passes.service",
        export: "prepareRevokePass",
        caller: true,
        async: true,
      },
      request: "RevokeRequest",
      response: "WalletPassWire",
      typeImports: [
        {
          from: "./modules/wallet/services/wire.service",
          names: ["RevokeRequest", "WalletPassWire"],
        },
      ],
      handler: { file: "./modules/wallet/services/passes.service", export: "revokePassHandler" },
    },
  ],
  handWritten: {
    endpoints: [
      { export: "issuePass", file: "./modules/wallet/actions/issue.action" },
      { export: "issueOwnPass", file: "./modules/wallet/actions/issue.action" },
      { export: "resolvePass", file: "./modules/wallet/actions/resolve.action" },
    ],
  },
});
