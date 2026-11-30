// repo-check adapter: no exposed write is gated by a role name alone (role-gate sweep, 28 Nov).
import { roleGateFindings } from "../../scripts/api/role-gate-guard.script.mjs";
import { readCatalogue, readLedger } from "../../scripts/api/write-permissions.script.mjs";

export async function run({ root }) {
  return roleGateFindings(readCatalogue(root), readLedger(root));
}
