import { defineAction } from "#lib/kit/declaration";

export const archiveStudioProp = defineAction({
  key: "studio_prop.archive",
  doc: "Archive a prop: it leaves the list. A second call is not_found.",
  endpoint: { method: "PUT", path: "/studio/props/:id/archive" },
  permission: "member",
  idempotency: { op: "archiveStudioProp" },
  audit: { action: "studio_prop.archived" },
  prepare: {
    file: "../../props/actions/props.action",
    export: "prepareArchiveStudioProp",
    caller: true,
  },
  finish: { file: "../../props/actions/props.action", export: "finishArchiveStudioProp" },
  input: `{
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
  }`,
  output: "{ archived: boolean }",
  typeImports: [],
  handler: { file: "../../props/actions/props.action", export: "archiveStudioPropHandler" },
  meta: { module: "studio", risk: "L1", app: null, sensitive: false },
});
