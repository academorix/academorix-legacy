// repo-check adapter: the action catalogue is fresh, and what it says about the code (F1).
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  CATALOGUE_PATH,
  buildFromDisk,
  catalogueFindings,
  render,
} from "../../scripts/api/action-catalogue.script.mjs";
import { finding } from "./findings.function.mjs";

export async function run({ root }) {
  const declarationFindings = [];
  const doc = buildFromDisk(root, { findings: declarationFindings });
  const target = join(root, CATALOGUE_PATH);
  // Report-only: an unread handler count comes back as an error finding (rule handler-unread)
  // with blocking: false, from catalogueFindings. The build lane decides when it blocks.
  // Findings from the declarations (declaration-disagrees, meta-risk-disagrees, ...) are report-only too.
  const out = [...catalogueFindings(doc), ...declarationFindings];
  if (!existsSync(target) || readFileSync(target, "utf8") !== render(doc))
    out.push(
      finding({
        check: "api-catalogue",
        rule: "stale",
        severity: "error",
        path: CATALOGUE_PATH,
        message: "The committed action catalogue does not match the code.",
        fix: "Run `pnpm academorix api catalogue` and commit the file.",
        fixable: true,
      }),
    );
  return out;
}
