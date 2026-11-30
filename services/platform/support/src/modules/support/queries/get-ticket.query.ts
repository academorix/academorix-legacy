import { defineQuery } from "#lib/kit/declaration";

export const getTicket = defineQuery({
  key: "ticket.get",
  doc: null,
  endpoint: { method: "GET", path: "/support/tickets/:id" },
  permission: "member",
  prepare: { file: "../actions/tickets.action", export: "prepareGetTicket", caller: true },
  input: "{ id: string }",
  output: "SupportTicketDetailWire",
  typeImports: [{ from: "../functions/wire.function", names: ["SupportTicketDetailWire"] }],
  handler: { file: "../actions/tickets.action", export: "getTicketHandler" },
  meta: { risk: "L0", app: null, sensitive: false },
});
