// repo-check adapter: the event catalogue is fresh, and what it says about the code (F3).
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  CATALOGUE_PATH,
  buildFromDisk,
  catalogueFindings,
  render,
} from "../../scripts/event-catalogue/event-catalogue.script.mjs";
import { finding } from "./findings.function.mjs";

export async function run({ root }) {
  const doc = buildFromDisk(root);
  const target = join(root, CATALOGUE_PATH);
  const out = catalogueFindings(doc);
  if (!existsSync(target) || readFileSync(target, "utf8") !== render(doc))
    out.push(
      finding({
        check: "events-catalogue",
        rule: "stale",
        severity: "error",
        path: CATALOGUE_PATH,
        message: "The committed event catalogue does not match the code.",
        fix: "Run `pnpm academorix events catalogue` and commit the file.",
        fixable: true,
      }),
    );
  return out;
}
