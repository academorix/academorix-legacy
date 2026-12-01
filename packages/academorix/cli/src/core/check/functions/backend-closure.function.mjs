// repo-check adapter: the backend's dependency closure holds no UI package. BLOCKING (hotfix ACA-2850):
// a UI import in a package the backend bundle reaches crashes every service at startup.
import { finding } from "./findings.function.mjs";
import { scanBackendClosure } from "#core/structure/functions/backend-closure.function.mjs";

export async function run({ root }) {
  return scanBackendClosure(root).findings.map((f) =>
    finding({
      check: "backend-closure",
      rule: f.rule,
      severity: "error",
      path: f.path,
      line: f.line,
      message: f.message,
      fix: f.fix,
      blocking: true,
    }),
  );
}
