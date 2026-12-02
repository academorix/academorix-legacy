import { defineQuery } from "#lib/kit/declaration";

export const coachNotes = defineQuery({
  key: "coach_notes.get",
  doc: "The coach's feed: notes on the teams the caller's grants cover (optionally one team).",
  endpoint: { method: "GET", path: "/development/notes" },
  permission: "member",
  input: "NoteListQuery & { teamId?: Query<string> }",
  output: "CoachNoteListWire",
  typeImports: [
    { from: "../functions/wire.function", names: ["CoachNoteListWire"] },
    { from: "../actions/api-notes.action", names: ["NoteListQuery"] },
  ],
  handler: { file: "../actions/api-notes.action", export: "coachNotesHandler" },
  meta: { risk: "L0", app: null, sensitive: false },
});
