import { defineQuery } from "#lib/kit/declaration";

export const studioFormations = defineQuery({
  key: "studio_formations.get",
  doc: "The academy's formations for a sport (all sports when omitted).",
  endpoint: { method: "GET", path: "/studio/formations" },
  permission: "member",
  prepare: {
    file: "../../planning/actions/formations.action",
    export: "prepareStudioFormations",
    caller: true,
  },
  input: '{ sportKey?: Query<"sportKey"> }',
  output: "{ formations: StudioFormationWire[] }",
  typeImports: [{ from: "../functions/wire.function", names: ["StudioFormationWire"] }],
  handler: { file: "../../planning/actions/formations.action", export: "studioFormationsHandler" },
  meta: { module: "studio", risk: "L0", app: null, sensitive: false, public: true },
});
