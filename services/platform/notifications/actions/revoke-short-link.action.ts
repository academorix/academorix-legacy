import { defineAction } from "../../../lib/kit/declaration";

export const revokeShortLink = defineAction({
  key: "short_link.revoke",
  doc: "`PUT /notifications/short-links/:code/revoke` — stops a link; a second call is a no-op.",
  endpoint: { method: "PUT", path: "/notifications/short-links/:code/revoke" },
  permission: { key: "marketing.manage", scope: null },
  idempotency: { op: "revokeShortLink" },
  audit: null,
  prepare: { file: "../short-links", export: "prepareRevokeShortLink" },
  input: "Idem & { code: string; }",
  output: "{ revoked: true; }",
  typeImports: [],
  handler: { file: "../short-links", export: "revokeShortLinkHandler" },
  meta: { risk: "L3", app: null, live: false, sensitive: false },
});
