// repo-check adapter: no exposed write is gated by a role name alone (role-gate sweep, 28 Nov).
import { roleGateFindings } from "../role-gate-guard.mjs";
import { readCatalogue, readLedger } from "../write-permissions.mjs";

export async function run({ root }) {
  return roleGateFindings(readCatalogue(root), readLedger(root));
}
