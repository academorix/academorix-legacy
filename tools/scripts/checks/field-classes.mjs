// repo-check adapter: field classes are fresh, and what they say against audit, exports, erasure
// and the AI allow-lists (F7, wave 1, report-only).
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { CHECK_ID, FIELD_CLASSES_PATH, analyse, floorProblem, render } from "../field-classes.mjs";
import { finding } from "../lib/findings.mjs";

export async function run({ root }) {
  const { doc, findings } = await analyse(root);
  const belowFloor = floorProblem(doc);
  if (belowFloor)
    findings.push(
      finding({
        check: CHECK_ID,
        rule: "below-floor",
        severity: "error",
        path: "tools/scripts/field-classes.mjs",
        message: belowFloor,
        fix: "Find which service's entity files moved and teach discovery about them.",
        blocking: false,
      }),
    );
  const target = join(root, FIELD_CLASSES_PATH);
  if (!existsSync(target) || readFileSync(target, "utf8") !== render(doc))
    findings.push(
      finding({
        check: CHECK_ID,
        rule: "stale",
        severity: "error",
        path: FIELD_CLASSES_PATH,
        message: "The committed field classes do not match the side files.",
        fix: "Run `pnpm privacy:field-classes` and commit the file.",
        fixable: true,
      }),
    );
  return findings;
}
