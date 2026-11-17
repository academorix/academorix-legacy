import { defineAction } from "../../../../../../lib/kit/declaration";

/** The family revokes, or the requesting academy withdraws / ends. */
export const endLinkRequest = defineAction({
  key: "link_request.end",
  doc: "The family revokes, or the requesting academy withdraws / ends.",
  endpoint: { method: "POST", path: "/person-registry/link-requests/:id/end" },
  permission: "member",
  idempotency: { op: "endLink:{req.id}" },
  audit: { action: "person_link.ended" },
  prepare: { file: "../services/link-handlers.service", export: "prepareLinkId" },
  input: '{ idempotencyKey?: Header<"Idempotency-Key">; id: string }',
  output: "LinkRequestWire",
  typeImports: [{ from: "../../../../wire", names: ["LinkRequestWire"] }],
  handler: { file: "../services/link-handlers.service", export: "endLinkRequestHandler" },
});
