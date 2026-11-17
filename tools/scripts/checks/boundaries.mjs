// repo-check adapter: the import boundaries between core, add-ons, packages and apps (F12).
// Report-only. The rules are in tools/scripts/boundaries.mjs.
import { findingsFromDisk } from "../boundaries.mjs";

export async function run({ root }) {
  return findingsFromDisk(root);
}
