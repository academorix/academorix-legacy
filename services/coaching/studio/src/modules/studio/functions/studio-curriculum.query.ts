import { defineQuery } from "../../../../../../lib/kit/declaration";

export const studioCurriculum = defineQuery({
  key: "studio_curriculum.get",
  doc: null,
  endpoint: { method: "GET", path: "/studio/curricula/:id" },
  permission: "member",
  prepare: {
    file: "../../library/actions/curricula",
    export: "prepareStudioCurriculum",
    caller: true,
  },
  input: "{ id: string }",
  output: "CurriculumViewWire",
  typeImports: [{ from: "./wire", names: ["CurriculumViewWire"] }],
  handler: { file: "../../library/actions/curricula", export: "studioCurriculumHandler" },
  meta: { module: "studio", risk: "L0", app: null, sensitive: false },
});
