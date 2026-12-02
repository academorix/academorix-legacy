import { defineQuery } from "#lib/kit/declaration";

export const studioDrills = defineQuery({
  key: "studio_drills.get",
  doc: "Drills the caller can see: their own, the academy library, templates.",
  endpoint: { method: "GET", path: "/studio/drills" },
  permission: "member",
  prepare: {
    file: "../../library/actions/drills.action",
    export: "prepareStudioDrills",
    caller: true,
  },
  input: `{
    q?: Query<"q">;
    sportKey?: Query<"sportKey">;
    category?: Query<"category">;
    source?: Query<"source">;
  }`,
  output: "{ drills: StudioDrillViewWire[] }",
  typeImports: [{ from: "../functions/wire.function", names: ["StudioDrillViewWire"] }],
  handler: { file: "../../library/actions/drills.action", export: "studioDrillsHandler" },
  meta: { module: "studio", risk: "L0", app: null, sensitive: false, public: true },
});
