// repo-check adapter: every module the clients can hide is refused by the server too (ACA-2583).
import { checkFromDisk, filesExist } from "../module-gates.mjs";
import { finding } from "../lib/findings.mjs";

export async function run({ root }) {
  if (!filesExist(root)) return [];
  try {
    return await checkFromDisk({ root });
  } catch (error) {
    return [
      finding({
        check: "module-gates",
        rule: "unreadable",
        severity: "error",
        message: String(error.message),
        fix: "Keep flags.ts and flags.gates.ts in the shapes tools/scripts/module-gates.mjs reads.",
      }),
    ];
  }
}
