import { defineQuery } from "#lib/kit/declaration";

export const studioCurriculum = defineQuery({
  key: "studio_curriculum.get",
  doc: null,
  endpoint: { method: "GET", path: "/studio/curricula/:id" },
  permission: "member",
  prepare: {
    file: "../../library/actions/curricula.action",
    export: "prepareStudioCurriculum",
    caller: true,
  },
  input: "{ id: string }",
  output: "CurriculumViewWire",
  typeImports: [{ from: "../functions/wire.function", names: ["CurriculumViewWire"] }],
  handler: { file: "../../library/actions/curricula.action", export: "studioCurriculumHandler" },
  meta: { module: "studio", risk: "L0", app: null, sensitive: false, public: true },
});
