// Academorix file contract:
// Purpose: lists the Encore databases declared under services/ by what the code declares (`new SQLDatabase("name"`), wherever the file sits, so the RLS audit, the restore drill and the structure inventory keep finding every database when a service's files move.
// Boundary: reads source text only; never connects to a database and never prints a connection value. Resource declarations must stay literal for Encore, so a name is only counted when it is a string literal.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md (section 8, decision 1: silent guards are fixed first)
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * The fewest databases the repository may declare. It was 41 when the floor was set (17 Nov 2026);
 * a count under it means a tool stopped seeing a database (a file renamed away from what it looked
 * for) and the run must fail instead of reporting "0 failed" on fewer databases.
 */
export const MIN_DATABASES = 41;

const DECLARATION = /new\s+SQLDatabase\s*\(\s*"([\w-]+)"/g;
const SKIP = new Set(["node_modules", "encore.gen", ".encore"]);

/**
 * Names and files of every `new SQLDatabase("name", ...)` under `<root>/services`, sorted by name.
 * @param root - repository root.
 * @param options - `floor` is the fewest databases accepted (default MIN_DATABASES; 0 disables it for fixtures).
 * @throws when fewer than `floor` databases are found.
 */
export function declaredDatabases(root, { floor = MIN_DATABASES } = {}) {
  const found = new Map();
  const walk = (dir) => {
    for (const entry of readdirSync(dir)) {
      if (SKIP.has(entry) || entry.startsWith(".")) continue;
      const path = join(dir, entry);
      let info;
      try {
        info = statSync(path);
      } catch {
        continue; // a dangling symlink declares nothing
      }
      if (info.isDirectory()) walk(path);
      else if (/\.[cm]?tsx?$/.test(entry) && !/\.(test|spec)\.[cm]?tsx?$/.test(entry)) {
        for (const m of readFileSync(path, "utf8").matchAll(DECLARATION)) {
          if (!found.has(m[1])) found.set(m[1], path);
        }
      }
    }
  };
  walk(join(root, "services"));
  if (found.size < floor) {
    throw new Error(
      `found ${found.size} Encore databases under services/, fewer than the floor of ${floor}: a database declaration is no longer seen`,
    );
  }
  return [...found]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([name, file]) => ({ name, file }));
}

/** Only the names of declaredDatabases(), sorted. */
export function databaseNames(root, options) {
  return declaredDatabases(root, options).map((d) => d.name);
}
