import { defineAction } from "../../../lib/kit/declaration";

export const createShortLink = defineAction({
  key: "short_link.create",
  doc: "`POST /notifications/short-links` — a short link (e.g. for a printed QR).",
  endpoint: { method: "POST", path: "/notifications/short-links" },
  permission: { key: "marketing.manage", scope: null },
  idempotency: { op: "createShortLink" },
  audit: null,
  prepare: { file: "../short-links", export: "prepareCreateShortLink" },
  input: "CreateShortLinkRequest",
  output: "ShortLinkWire",
  typeImports: [{ from: "../short-links", names: ["CreateShortLinkRequest", "ShortLinkWire"] }],
  handler: { file: "../short-links", export: "createShortLinkHandler" },
  meta: { risk: "L3", app: null, live: false, sensitive: false },
});
