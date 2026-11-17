import { defineAction } from "../../../../../../lib/kit/declaration";

/** The home academy issues an ID for one of its athletes (idempotent per athlete). */
export const registerPerson = defineAction({
  key: "person.register",
  doc: "The home academy issues an ID for one of its athletes (idempotent per athlete).",
  endpoint: { method: "POST", path: "/person-registry/persons" },
  permission: { key: "athletes.edit", scope: "anyGranted" },
  idempotency: { op: "registerPerson" },
  audit: { action: "global_person.registered" },
  prepare: {
    file: "../services/link-handlers.service",
    export: "prepareRegisterPerson",
    phase: "beforePermission",
  },
  input: "RegisterRequest",
  output: "{ academorixId: string; created: boolean }",
  typeImports: [{ from: "../../../../wire", names: ["RegisterRequest"] }],
  handler: { file: "../services/link-handlers.service", export: "registerPersonHandler" },
});
