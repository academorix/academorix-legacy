// repo-check adapter: field classes are fresh, and what they say against audit, exports, erasure
// and the AI allow-lists (F7, wave 1, report-only).
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  CHECK_ID,
  FIELD_CLASSES_PATH,
  analyse,
  render,
} from "../../scripts/gen/field-classes.script.mjs";
import { finding } from "./findings.function.mjs";

export async function run({ root }) {
  const { doc, findings } = await analyse(root);
  const target = join(root, FIELD_CLASSES_PATH);
  if (!existsSync(target) || readFileSync(target, "utf8") !== render(doc))
    findings.push(
      finding({
        check: CHECK_ID,
        rule: "stale",
        severity: "error",
        path: FIELD_CLASSES_PATH,
        message: "The committed field classes do not match the side files.",
        fix: "Run `pnpm academorix gen field-classes` and commit the file.",
        fixable: true,
      }),
    );
  return findings;
}
