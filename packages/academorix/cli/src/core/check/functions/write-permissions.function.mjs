// repo-check adapter: every exposed write declares a permission or a written reason (ACA-2006).
import {
  readCatalogue,
  readLedger,
  writePermissionFindings,
} from "#core/scripts/api/write-permissions.script.mjs";

export async function run({ root }) {
  return writePermissionFindings(readCatalogue(root), readLedger(root));
}
