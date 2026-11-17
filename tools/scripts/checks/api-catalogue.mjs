// repo-check adapter: the action catalogue is fresh, and what it says about the code (F1).
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { CATALOGUE_PATH, buildFromDisk, catalogueFindings, render } from "../action-catalogue.mjs";
import { finding } from "../lib/findings.mjs";

export async function run({ root }) {
  const doc = buildFromDisk(root);
  const target = join(root, CATALOGUE_PATH);
  // Report-only: an unread handler count comes back as an error finding (rule handler-unread)
  // with blocking: false, from catalogueFindings. The build lane decides when it blocks.
  const out = catalogueFindings(doc);
  if (!existsSync(target) || readFileSync(target, "utf8") !== render(doc))
    out.push(
      finding({
        check: "api-catalogue",
        rule: "stale",
        severity: "error",
        path: CATALOGUE_PATH,
        message: "The committed action catalogue does not match the code.",
        fix: "Run `pnpm api:catalogue` and commit the file.",
        fixable: true,
      }),
    );
  return out;
}
