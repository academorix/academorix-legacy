// Academorix file contract:
// Purpose: The `PUT /wallet/passes/:id/revoke` action (key `pass.revoke`).
// Boundary: what revoke-pass.action declares and nothing the rest of the wallet module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import { defineAction } from "../../../../../../lib/kit/declaration";

/** The `PUT /wallet/passes/:id/revoke` action (key `pass.revoke`). */
export const revokePass = defineAction({
  key: "pass.revoke",
  doc: null,
  endpoint: { method: "PUT", path: "/wallet/passes/:id/revoke" },
  permission: "member",
  idempotency: { op: "revoke:{req.id}" },
  audit: { action: "wallet_pass.revoked" },
  prepare: { file: "../../../../passes", export: "prepareRevokePass" },
  input: "RevokeRequest",
  output: "WalletPassWire",
  typeImports: [{ from: "../../../../wire", names: ["RevokeRequest", "WalletPassWire"] }],
  handler: { file: "../../../../passes", export: "revokePassHandler" },
});
