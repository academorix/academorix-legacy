// repo-check adapter: every feature flag has an owner and an expiry or a reason to stay (F8).
import { filesExist, checkFromDisk } from "../flag-expiry.mjs";
import { finding } from "../lib/findings.mjs";

export async function run({ root }) {
  if (!filesExist(root)) return [];
  try {
    return checkFromDisk({ root }).findings;
  } catch (error) {
    return [
      finding({
        check: "flag-expiry",
        rule: "unreadable",
        severity: "error",
        message: String(error.message),
        fix: "Keep flags.ts and flags.meta.ts in the shapes tools/scripts/flag-expiry.mjs reads.",
      }),
    ];
  }
}
