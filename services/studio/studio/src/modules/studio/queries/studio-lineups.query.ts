import { defineQuery } from "#lib/kit/declaration";

export const studioLineups = defineQuery({
  key: "studio_lineups.get",
  doc: "Lineups of the teams the caller can read.",
  endpoint: { method: "GET", path: "/studio/lineups" },
  permission: "member",
  prepare: {
    file: "../../planning/actions/lineups.action",
    export: "prepareStudioLineups",
    caller: true,
    async: true,
  },
  input: '{ teamId?: Query<"teamId"> }',
  output: "{ lineups: StudioLineupSummaryWire[] }",
  typeImports: [{ from: "../functions/wire.function", names: ["StudioLineupSummaryWire"] }],
  handler: { file: "../../planning/actions/lineups.action", export: "studioLineupsHandler" },
  meta: { risk: "L0", app: null, sensitive: false },
});
