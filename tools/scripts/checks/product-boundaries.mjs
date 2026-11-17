// repo-check adapter: the product boundaries of the restructure (F12 part b). Report-only.
// The rules are in tools/scripts/product-boundaries.mjs.
import { findingsFromDisk } from "../product-boundaries.mjs";

export async function run({ root }) {
  return findingsFromDisk(root);
}
