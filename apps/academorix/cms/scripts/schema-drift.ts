/**
 * The net under the landing's move to generated content types.
 *
 * The Studio schema is the source and `apps/academorix/landing/src/types/sanity/sanity.types.type.ts` is generated from it,
 * but the landing still reads its content through hand-written types in
 * `apps/academorix/landing/src/constants/marketing/content/schema/`. Until the last of those is replaced, every `_type` the
 * hand-written model names must exist in the generated file, so a section cannot be renamed or
 * dropped in the Studio while the page still expects it.
 *
 *   pnpm --filter @academorix/cms schema:drift
 *
 * KNOWN_DRIFT lists what is missing today. An entry that is no longer missing fails the check, so
 * the list can only shrink: when the landing replaces a hand-written type, delete its entry.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

const web = resolve(import.meta.dirname, "..", "..", "web", "lib");
const handWritten = join(web, "marketing", "content", "schema");
const generated = readFileSync(join(web, "sanity", "sanity.types.ts"), "utf8");

const KNOWN_DRIFT = new Set([
  // A web section with no Studio schema: add the type to the Studio or drop it from the model.
  "playerCardHolo",
]);

const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : path.endsWith(".ts") ? [path] : [];
  });

const types = new Set<string>();
for (const file of files(handWritten)) {
  for (const m of readFileSync(file, "utf8").matchAll(/_type: "([A-Za-z0-9]+)"/g)) types.add(m[1]);
}

const missing = [...types].filter((t) => !generated.includes(`_type: "${t}"`)).sort();
const unexpected = missing.filter((t) => !KNOWN_DRIFT.has(t));
const fixed = [...KNOWN_DRIFT].filter((t) => !missing.includes(t));

if (unexpected.length > 0) {
  console.error(
    `schema:drift: the hand-written content model names types the Studio schema does not have:\n  ${unexpected.join("\n  ")}`,
  );
}
if (fixed.length > 0) {
  console.error(
    `schema:drift: no longer missing, remove from KNOWN_DRIFT:\n  ${fixed.join("\n  ")}`,
  );
}
if (unexpected.length > 0 || fixed.length > 0) process.exit(1);
console.log(
  `schema:drift: ${types.size} hand-written types; ${types.size - missing.length} are in the generated file, ${missing.length} known exception.`,
);
