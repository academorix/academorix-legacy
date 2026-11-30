import { defineQuery } from "#lib/kit/declaration";

export const studioProps = defineQuery({
  key: "studio_props.get",
  doc: "The academy's props, by name. Archived props are left out.",
  endpoint: { method: "GET", path: "/studio/props" },
  permission: "member",
  prepare: { file: "../../props/actions/props.action", export: "prepareStudioProps", caller: true },
  input: null,
  output: "{ props: StudioPropWire[] }",
  typeImports: [{ from: "../functions/wire.function", names: ["StudioPropWire"] }],
  handler: { file: "../../props/actions/props.action", export: "studioPropsHandler" },
  meta: { module: "studio", risk: "L0", app: null, sensitive: false },
});
