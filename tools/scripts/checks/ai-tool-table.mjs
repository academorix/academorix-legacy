// repo-check adapter: the AI tool table is fresh, and no tool breaks the policy (F18).
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { TABLE_PATH, buildFromDisk } from "../gen-tool-table.mjs";
import { finding } from "../lib/findings.mjs";

/** Pure: the findings of a build (`{ findings, text }`) against the committed text. */
export function checkFindings({ findings, text, committed }) {
  const out = [...findings];
  if (committed !== text)
    out.push(
      finding({
        check: "ai-tool-table",
        rule: "stale",
        severity: "error",
        path: TABLE_PATH,
        message: "The committed AI tool table does not match the action catalogue.",
        fix: "Run `pnpm ai:tool-table` and commit the file.",
        fixable: true,
      }),
    );
  return out;
}

export async function run({ root }) {
  const built = buildFromDisk(root);
  const target = join(root, TABLE_PATH);
  return checkFindings({
    ...built,
    committed: existsSync(target) ? readFileSync(target, "utf8") : null,
  });
}
