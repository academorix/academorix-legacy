import { defineAction } from "../../../../../../platform/service-kit/kit/declaration";

export const removeGadget = defineAction({
  key: "remove_gadget.run",
  doc: "`DELETE /gadgets/:id` — remove a gadget.",
  endpoint: { method: "DELETE", path: "/gadgets/:id" },
  permission: { key: "structure.edit", scope: null },
  idempotency: { op: "removeGadget" },
  audit: { action: "gadget.removed" },
  input: "Idem & { id: string }",
  output: "{ removed: boolean }",
  typeImports: [],
  handler: { file: "../../../gadgets", export: "removeGadgetHandler" },
});
