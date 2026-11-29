import { defineQuery } from "../../../../../../lib/kit/declaration";

export const athleteNotes = defineQuery({
  key: "athlete_notes.get",
  doc: `One athlete's notes: staff covering a note's team see every note on it; the athlete's
guardians and the athlete see \`family\` notes only. Anyone else: not found.`,
  endpoint: { method: "GET", path: "/development/athletes/:athleteId/notes" },
  permission: "member",
  input: "NoteListQuery & { athleteId: string }",
  output: "CoachNoteListWire",
  typeImports: [
    { from: "./wire", names: ["CoachNoteListWire"] },
    { from: "../actions/api-notes", names: ["NoteListQuery"] },
  ],
  handler: { file: "../actions/api-notes", export: "athleteNotesHandler" },
  meta: { risk: "L0", app: null, sensitive: false },
});
