import { defineAction } from "../../../../../../platform/service-kit/kit/declaration";

export const registerRoster = defineAction({
  key: "roster.register",
  doc: "Register a roster: the input is judged before the permission.",
  endpoint: { method: "POST", path: "/rosters" },
  permission: { key: "structure.edit", scope: "anyGranted" },
  idempotency: { op: "registerRoster" },
  audit: { action: "roster.registered" },
  prepare: { file: "../../../rosters", export: "prepareRegisterRoster", phase: "beforePermission" },
  input: "RegisterRosterRequest",
  output: "{ id: string; created: boolean }",
  typeImports: [{ from: "../../../wire", names: ["RegisterRosterRequest"] }],
  handler: { file: "../../../rosters", export: "registerRosterHandler" },
});
