import { defineQuery } from "../../../../../../platform/service-kit/kit/declaration";

export const rosterLinks = defineQuery({
  key: "roster_links.get",
  doc: "The rosters the caller's academy asked for.",
  endpoint: { method: "GET", path: "/rosters/links" },
  permission: { key: "structure.view", scope: "anyGranted" },
  input: null,
  output: "{ items: RosterWire[] }",
  typeImports: [{ from: "../../../wire", names: ["RosterWire"] }],
  handler: { file: "../../../rosters", export: "rosterLinksHandler" },
});
