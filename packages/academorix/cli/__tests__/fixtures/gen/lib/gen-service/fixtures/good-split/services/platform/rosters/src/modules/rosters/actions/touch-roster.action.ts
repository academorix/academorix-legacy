import { defineAction } from "../../../../../../platform/service-kit/kit/declaration";

export const touchRoster = defineAction({
  key: "touch_roster.run",
  doc: null,
  endpoint: { method: "PUT", path: "/rosters/:id/touch" },
  permission: "member",
  idempotency: { op: "touchRoster:{req.id}" },
  audit: null,
  input: "Idem & { id: string }",
  output: "RosterWire",
  typeImports: [{ from: "../../../wire", names: ["RosterWire"] }],
  handler: { file: "../../../rosters", export: "touchRosterHandler" },
});
