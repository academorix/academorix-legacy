#!/usr/bin/env node
// Migration numbers are unique per service. Encore migrates the WHOLE app at start, and one folder with two
// files of the same number ("27_a.up.sql", "27_b.up.sql") makes it refuse every service's tests and run
// ("duplicate migration identifier"); two lanes adding "the next number" at once, and a merge of both, is how
// it happens. This check lists every `migrations` folder under services/ (41 today) and fails on a duplicate
// number (up files and down files counted apart) or on a file name Encore would not read as `<n>_<name>.up.sql`.
//
//   node packages/academorix/cli/bin/academorix.mjs check migrations [<root>]     (default: the repository; runs in verify's repository checks)
import { existsSync, readdirSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SKIP = new Set(["node_modules", "dist", ".next", ".turbo", "encore.gen", ".git"]);
const NAME = /^(\d+)_[A-Za-z0-9_.-]+\.(up|down)\.sql$/;

/** Every folder called `migrations` under `dir` that holds .sql files. */
export function migrationFolders(dir) {
  const found = [];
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (!e.isDirectory() || SKIP.has(e.name)) continue;
      const p = join(d, e.name);
      if (e.name === "migrations" && readdirSync(p).some((f) => f.endsWith(".sql"))) found.push(p);
      else walk(p);
    }
  };
  walk(dir);
  return found.sort();
}

/** Problems in the folders under `root`: duplicate numbers and unreadable names. */
export function checkMigrations(root) {
  const problems = [];
  const folders = migrationFolders(root);
  for (const folder of folders) {
    const seen = new Map();
    for (const f of readdirSync(folder)
      .filter((n) => n.endsWith(".sql"))
      .sort()) {
      const m = NAME.exec(f);
      if (!m) {
        problems.push(
          `${relative(root, folder)}/${f}: not named <number>_<name>.up.sql / .down.sql`,
        );
        continue;
      }
      const key = `${Number(m[1])}.${m[2]}`;
      if (seen.has(key))
        problems.push(
          `${relative(root, folder)}: number ${Number(m[1])} (${m[2]}) is used twice: ${seen.get(key)} and ${f}`,
        );
      else seen.set(key, f);
    }
  }
  return { folders: folders.length, problems };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = resolve(
    process.argv[2] ?? fileURLToPath(new URL("../../../../../../..", import.meta.url)),
  );
  const services = existsSync(join(root, "services")) ? join(root, "services") : root;
  const { folders, problems } = checkMigrations(services);
  for (const p of problems) console.error(`check-migration-numbers: ${p}`);
  if (problems.length) {
    console.error(
      "Give the newer migration the next free number in its folder (they are unreleased until deployed).",
    );
    process.exit(1);
  }
  console.log(`check-migration-numbers: ok (${folders} migration folders, every number unique)`);
}
