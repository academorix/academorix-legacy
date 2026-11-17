import { defineAction } from "../../../../../../lib/kit/declaration";

/** The family approves (a subset) or declines. */
export const decideLinkRequest = defineAction({
  key: "link_request.decide",
  doc: "The family approves (a subset) or declines. Only the home academy's deciders can.",
  endpoint: { method: "POST", path: "/person-registry/link-requests/:id/decide" },
  permission: "member",
  idempotency: { op: "decideLink:{req.id}" },
  audit: { action: "person_link.decided" },
  prepare: { file: "../services/link-handlers.service", export: "prepareLinkId" },
  input: "DecideRequest",
  output: "LinkRequestWire",
  typeImports: [{ from: "../../../../wire", names: ["DecideRequest", "LinkRequestWire"] }],
  handler: { file: "../services/link-handlers.service", export: "decideLinkRequestHandler" },
});
