import { defineQuery } from "#lib/kit/declaration";

export const studioPlans = defineQuery({
  key: "studio_plans.get",
  doc: "Session plans the caller can read (optionally one team's).",
  endpoint: { method: "GET", path: "/studio/plans" },
  permission: "member",
  prepare: {
    file: "../../planning/actions/plans.action",
    export: "prepareStudioPlans",
    caller: true,
    async: true,
  },
  input: '{ teamId?: Query<"teamId"> }',
  output: "{ plans: StudioPlanSummaryWire[] }",
  typeImports: [{ from: "../functions/wire.function", names: ["StudioPlanSummaryWire"] }],
  handler: { file: "../../planning/actions/plans.action", export: "studioPlansHandler" },
  meta: { module: "studio", risk: "L0", app: null, sensitive: false, public: true },
});
