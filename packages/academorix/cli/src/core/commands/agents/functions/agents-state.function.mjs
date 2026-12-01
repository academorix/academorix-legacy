// Academorix file contract:
// Purpose: one call that computes the full sync state for the three `agents` commands.
// Boundary: reads only.
// Runtime: node
// Governing contract: .agents/README.md
import { buildOutputs } from "../../../agents/functions/outputs.function.mjs";
import { compare, findStray } from "../../../agents/functions/reconcile.function.mjs";
import { roleStatuses } from "../../../agents/functions/roles.function.mjs";

export function agentsState(root) {
  const outputs = buildOutputs(root);
  const results = compare(root, outputs);
  const stray = findStray(root, outputs);
  const roles = roleStatuses(root);
  const failures = [
    ...results
      .filter((r) => r.state !== "same")
      .map((r) => `${r.state} ${r.path}${r.message ? ` (${r.message})` : ""}`),
    ...stray.map((s) => `${s.state} ${s.path}`),
    ...roles
      .filter((r) => r.state === "no-file" || r.state === "bad-status")
      .map(
        (r) =>
          `role-status ${r.role} (${r.state === "no-file" ? "no role file" : `status ${r.status ?? "missing"}`})`,
      ),
  ];
  return { outputs, results, stray, roles, failures };
}
