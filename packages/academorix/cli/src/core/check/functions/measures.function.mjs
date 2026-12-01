// repo-check adapter: the measures file is fresh (F30). Measures never fail anything.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  MEASURES_PATH,
  buildFromDisk,
  render,
  staleFinding,
} from "../../scripts/gen/measure.script.mjs";

export async function run({ root }) {
  const target = join(root, MEASURES_PATH);
  const doc = buildFromDisk(root);
  return !existsSync(target) || readFileSync(target, "utf8") !== render(doc)
    ? [staleFinding()]
    : [];
}
