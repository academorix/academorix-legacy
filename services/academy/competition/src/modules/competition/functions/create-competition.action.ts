import { defineAction } from "../../../../../../lib/kit/declaration";

export const createCompetition = defineAction({
  key: "competition.create",
  doc: `Creates the competition, its entries (seeded in the order given) and the generated fixtures:
round robin for a league / tournament (within each group when a tournament has a group
stage — seeds drawn in snake order), a seeded bracket for a cup, one session for a gala.
Ours are published as \`fixture-changed\` so scheduling adds them as match events.`,
  endpoint: { method: "POST", path: "/competition/competitions" },
  permission: "member",
  idempotency: { op: "createCompetition" },
  audit: { action: "competition.saved" },
  prepare: { file: "../actions/endpoints", export: "prepareCreateCompetition", caller: true },
  before: { file: "../actions/endpoints", export: "beforeCreateCompetition" },
  finish: { file: "../actions/endpoints", export: "finishCreateCompetition", caller: true },
  input: "CreateCompetitionRequest",
  output: "CompetitionDetailWire",
  typeImports: [
    { from: "./wire", names: ["CompetitionDetailWire"] },
    { from: "../actions/endpoints", names: ["CreateCompetitionRequest"] },
  ],
  handler: { file: "../actions/endpoints", export: "createCompetitionHandler" },
  meta: { risk: "L1", app: null, module: "competition", sensitive: false },
});
