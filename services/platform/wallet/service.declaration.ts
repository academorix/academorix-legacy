// Academorix file contract:
// Purpose: The declaration of the wallet service, the one file encore-gen generates the root files from.
// Boundary: what service.declaration declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import { defineService } from "../../lib/kit/declaration";

/*
 * The declaration of the wallet service: what tools/scripts/gen-service.mjs reads (it never runs
 * this file) to write encore.service.ts, db.ts, orm.ts, cache.ts, audit-publish.ts, erasure.ts
 * and api.ts. Literals only. Texts (summary, request, response) are copied character for
 * character from the source they replace: the typed client names each request type, and the
 * catalogue records each request text. `doc: null` is an endpoint with no JSDoc today (adding one
 * would add a comment to the typed client).
 *
 * Written by hand, listed under handWritten: `issuePass` (it calls people and tenancy before its
 * transaction, records several audit lines of two actions, and builds the answer after the audit
 * with the provider secrets) and `resolvePass` (internal: a POST that reads, called by the desk).
 * `secrets.ts`, `apple.ts` and `google.ts` are not touched by the generator.
 *
 * Both generated writes and reads are for any member of the academy: the rule is on the row (the
 * holder, or an owner / admin), so `permission` is "member" and the rule stays in the handler.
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
    summary: `wallet's part of tenant erasure (docs/policies/tenant-erasure.md): on \`due\`, hard-delete
every tenant-owned table — wallet passes are personal data (a holder's device pass).
\`requested\` / \`cancelled\` change nothing. Idempotent: a redelivery deletes zero rows.`,
  },
  order: ["listPasses", "revokePass"],
  handWritten: {
    endpoints: [
      { export: "issuePass", file: "./issue" },
      { export: "resolvePass", file: "./resolve" },
    ],
  },
});
