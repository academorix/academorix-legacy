// repo-check adapter: files and links that nothing needs (repo tidy, 17 Nov 2026). Report-only.
// Rules: left-over-file, empty-placeholder, dead-markdown-link, unreferenced-script
// (see packages/academorix/cli/src/core/scripts/structure/tidy.script.mjs).
import { finding } from "./findings.function.mjs";
import { run as runTidy } from "#core/scripts/structure/tidy.script.mjs";

export async function run({ root }) {
  try {
    return await runTidy({ root });
  } catch (error) {
    return [
      finding({
        check: "tidy",
        rule: "unreadable",
        severity: "error",
        message: String(error.message),
        fix: "Run the check inside a git checkout.",
      }),
    ];
  }
}
