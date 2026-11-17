import { defineQuery } from "../../../../../../lib/kit/declaration";

/** The caller's academy's requests (requester side). */
export const sentLinks = defineQuery({
  key: "sent_links.get",
  doc: "The caller's academy's requests (requester side).",
  endpoint: { method: "GET", path: "/person-registry/link-requests/sent" },
  permission: { key: "person_links.view", scope: "anyGranted" },
  input: null,
  output: "{ links: LinkRequestWire[] }",
  typeImports: [{ from: "../../../../wire", names: ["LinkRequestWire"] }],
  handler: { file: "../services/link-handlers.service", export: "sentLinksHandler" },
});
