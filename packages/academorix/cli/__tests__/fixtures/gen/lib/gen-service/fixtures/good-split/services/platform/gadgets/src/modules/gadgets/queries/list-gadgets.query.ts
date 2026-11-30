import { defineQuery } from "../../../../../../platform/service-kit/kit/declaration";

export const listGadgets = defineQuery({
  key: "gadgets.list",
  doc: null,
  endpoint: { method: "GET", path: "/gadgets" },
  permission: {
    key: "structure.view",
    scope: { from: { file: "../../../gadgets", export: "gadgetRoot" } },
  },
  prepare: { file: "../../../gadgets", export: "prepareGadgetKey" },
  input: "ListGadgetsRequest",
  output: "{ items: GadgetWire[] }",
  typeImports: [{ from: "../../../wire", names: ["GadgetWire", "ListGadgetsRequest"] }],
  handler: { file: "../../../gadgets", export: "listGadgetsHandler" },
});
