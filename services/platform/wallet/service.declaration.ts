import { defineService } from "../../lib/kit/declaration";

/*
 * The declaration of the wallet service: what tools/scripts/gen-service.mjs reads (it never runs this
 * file) to write encore.service.ts and the other boilerplate files, and, with one actions/<name>.action.ts or
 * queries/<name>.query.ts file per endpoint, api.ts. Literals only. Written by
 * tools/scripts/codemods/to-declaration.mjs; 1 of 5 endpoints are generated, 4 stay by hand.
 *
 * The endpoints in handWritten stay where they are, with the reason each could not be generated.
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
  database: { name: "wallet", migrations: "./migrations", entities: ["WalletPassRow"] },
  idempotency: { keyspace: "idempotencyStore", hours: 24 },
  audit: { recorders: ["recordAudit"] },
  erasure: {
    mode: "standard",
    summary: `wallet's part of tenant erasure (docs/policies/tenant-erasure.md): on \`due\`, hard-delete
every tenant-owned table — wallet passes are personal data (a holder's device pass).
\`requested\` / \`cancelled\` change nothing. Idempotent: a redelivery deletes zero rows.`,
  },
  order: ["listPasses"],
  handWritten: {
    endpoints: [
      // the transaction is not `withTenant(await getOrm(), a, async (em) => ...)` (a different orm, a sync callback or a pattern)
      { export: "issuePass", file: "./endpoints" },
      // the transaction is not `withTenant(await getOrm(), a, async (em) => ...)` (a different orm, a sync callback or a pattern)
      { export: "issueOwnPass", file: "./endpoints" },
      // the transaction is not `withTenant(await getOrm(), a, async (em) => ...)` (a different orm, a sync callback or a pattern)
      { export: "revokePass", file: "./endpoints" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "resolvePass", file: "./endpoints" },
    ],
  },
});
