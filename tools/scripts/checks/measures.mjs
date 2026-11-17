// repo-check adapter: the measures file is fresh (F30) and nothing went unmeasured. Report-only:
// the unmeasured finding is an error severity with blocking: false, so it never fails the run.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  MEASURES_PATH,
  buildFromDisk,
  render,
  staleFinding,
  unmeasuredFinding,
  unmeasuredProblem,
} from "../measure.mjs";

export async function run({ root }) {
  const target = join(root, MEASURES_PATH);
  const doc = buildFromDisk(root);
  const findings = [];
  if (!existsSync(target) || readFileSync(target, "utf8") !== render(doc))
    findings.push(staleFinding());
  if (unmeasuredProblem(doc)) findings.push(unmeasuredFinding(doc.handlers.unmeasured));
  return findings;
}
