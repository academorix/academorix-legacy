import { defineQuery } from "#lib/kit/declaration";

export const studioCurricula = defineQuery({
  key: "studio_curricula.get",
  doc: `Curricula, published first. \`teamId\` keeps only those meant for that team (same sport, and
the level / age group when set); drafts are listed for academy editors only.`,
  endpoint: { method: "GET", path: "/studio/curricula" },
  permission: "member",
  prepare: {
    file: "../../library/actions/curricula.action",
    export: "prepareStudioCurricula",
    caller: true,
    async: true,
  },
  input: `{
    sportKey?: Query<"sportKey">;
    teamId?: Query<"teamId">;
  }`,
  output: "{ curricula: CurriculumSummaryWire[] }",
  typeImports: [{ from: "../functions/wire.function", names: ["CurriculumSummaryWire"] }],
  handler: { file: "../../library/actions/curricula.action", export: "studioCurriculaHandler" },
  meta: { module: "studio", risk: "L0", app: null, sensitive: false, public: true },
});
