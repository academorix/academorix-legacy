import { defineAction } from "../../../../../../platform/service-kit/kit/declaration";

export const noteRoster = defineAction({
  key: "note_roster.run",
  doc: null,
  endpoint: { method: "PUT", path: "/rosters/:id/note" },
  permission: "member",
  idempotency: { op: "noteRoster:{req.id}" },
  audit: null,
  prepare: { file: "../../../rosters", export: "prepareNoteRoster" },
  finish: { file: "../../../rosters", export: "finishNoteRoster" },
  input: '{ idempotencyKey?: Header<"Idempotency-Key">; id: string; note: string }',
  output: "RosterWire",
  typeImports: [{ from: "../../../wire", names: ["RosterWire"] }],
  handler: { file: "../../../rosters", export: "noteRosterHandler" },
});
