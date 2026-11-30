import { defineQuery } from "../../../lib/kit/declaration";

export const listCustomRoles = defineQuery({
  key: "custom_roles.list",
  doc: "`GET /iam/custom-roles` — the academy's custom roles. `iam.grants.view`.",
  endpoint: { method: "GET", path: "/iam/custom-roles" },
  permission: { key: "iam.grants.view", scope: null },
  input: null,
  output: "{ items: CustomRoleWire[] }",
  typeImports: [{ from: "../custom-roles", names: ["CustomRoleWire"] }],
  handler: { file: "../custom-roles", export: "listCustomRolesHandler" },
  meta: { risk: "L1", app: null, sensitive: false },
});
