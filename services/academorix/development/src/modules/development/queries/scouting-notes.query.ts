import { defineQuery } from "#lib/kit/declaration";

export const scoutingNotes = defineQuery({
  key: "scouting_notes.get",
  doc: null,
  endpoint: { method: "GET", path: "/development/scouting/notes" },
  permission: "member",
  input: `{
    kind: Query<"kind">;
    id: Query<"id">;
  }`,
  output: "{ notes: ScoutingNoteViewWire[] }",
  typeImports: [{ from: "../functions/wire.function", names: ["ScoutingNoteViewWire"] }],
  handler: { file: "../actions/api-scouting.action", export: "scoutingNotesHandler" },
  meta: { risk: "L0", app: null, module: "pathways", sensitive: false },
});
