import { defineAction } from "#lib/kit/declaration";

export const forkStudioDrill = defineAction({
  key: "fork_studio_drill.run",
  doc: "Copy a template / academy drill (and its diagram) into the caller's own drills.",
  endpoint: { method: "POST", path: "/studio/drills/:id/fork" },
  permission: "member",
  idempotency: { op: "forkStudioDrill" },
  audit: { action: "drill.saved" },
  prepare: {
    file: "../../library/actions/drills.action",
    export: "prepareForkStudioDrill",
    caller: true,
  },
  finish: {
    file: "../../library/actions/drills.action",
    export: "finishForkStudioDrill",
    caller: true,
  },
  input: `{
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
  }`,
  output: "StudioDrillViewWire",
  typeImports: [{ from: "../functions/wire.function", names: ["StudioDrillViewWire"] }],
  handler: { file: "../../library/actions/drills.action", export: "forkStudioDrillHandler" },
  meta: { module: "studio", risk: "L1", app: null, sensitive: false },
});
