// repo-check adapter: the generated typed public ids match ID_PREFIX in ids.ts (F6).
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { OUTPUT_PATH, SOURCE_PATH, build } from "../../scripts/gen/id-types.script.mjs";
import { finding } from "./findings.function.mjs";

export async function run({ root }) {
  const source = join(root, SOURCE_PATH);
  if (!existsSync(source)) return [];
  let expected;
  try {
    expected = build(readFileSync(source, "utf8"));
  } catch (error) {
    return [
      finding({
        check: "id-types",
        rule: "table-unreadable",
        severity: "error",
        path: SOURCE_PATH,
        message: String(error.message),
        fix: 'Keep ID_PREFIX a plain object of `kind: "prefix"` entries, each prefix used once.',
      }),
    ];
  }
  const target = join(root, OUTPUT_PATH);
  if (existsSync(target) && readFileSync(target, "utf8") === expected) return [];
  return [
    finding({
      check: "id-types",
      rule: "stale",
      severity: "warn",
      path: OUTPUT_PATH,
      message: existsSync(target)
        ? "The generated id types do not match ID_PREFIX in ids.ts."
        : "The generated id types file does not exist yet.",
      fix: "Run `pnpm academorix gen id-types` and commit the file.",
      fixable: true,
    }),
  ];
}
