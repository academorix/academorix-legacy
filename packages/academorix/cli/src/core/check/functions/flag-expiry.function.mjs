// repo-check adapter: every feature flag has an owner and an expiry or a reason to stay (F8).
import { filesExist, checkFromDisk } from "../../scripts/check/flag-expiry.script.mjs";
import { finding } from "./findings.function.mjs";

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
        fix: "Keep flags.ts and flags.meta.ts in the shapes packages/academorix/cli/src/core/scripts/check/flag-expiry.script.mjs reads.",
      }),
    ];
  }
}
