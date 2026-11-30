import { defineAction } from "../../../../../../platform/service-kit/kit/declaration";

export const renameGadget = defineAction({
  key: "rename_gadget.run",
  doc: null,
  endpoint: { method: "PUT", path: "/gadgets/:id/name" },
  permission: "member",
  idempotency: { op: "rename:{a.userID}:{req.id}" },
  audit: { action: "gadget.renamed" },
  prepare: { file: "../../../gadgets", export: "prepareRenameGadget" },
  input: "RenameGadgetRequest",
  output: "GadgetWire",
  typeImports: [{ from: "../../../wire", names: ["GadgetWire", "RenameGadgetRequest"] }],
  handler: { file: "../../../gadgets", export: "renameGadgetHandler" },
});
