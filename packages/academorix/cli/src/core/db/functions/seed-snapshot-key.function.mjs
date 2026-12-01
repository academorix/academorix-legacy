// Academorix file contract:
// Purpose: the key of a local seed snapshot: one SHA-256 over every service migration, every seeder and demo-data file, and the local seed script, so a snapshot is reused only while none of them changed.
// Boundary: reads file names and contents under services/ and nothing else; never connects to a database. It is a cache key, not a security control.
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

/** Bump when the snapshot's layout or how it is made changes: every older snapshot is then a miss. */
export const SNAPSHOT_FORMAT = 1;

const SKIP = new Set(["node_modules", "encore.gen", "__tests__"]);

/**
 * Whether a file under services/ decides what a seeded world holds: a SQL migration, a seeder, the
 * shared seed folder, or a file named for seed or demo data. Tests are never part of it.
 * @param {string} rel - the path relative to the repository root, with "/" separators.
 */
export function shapesSeededWorld(rel) {
  if (/\.(test|spec)\.[cm]?tsx?$/.test(rel)) return false;
  if (/\/migrations\/[^/]+\.sql$/.test(rel)) return true;
  if (!/\.[cm]?tsx?$/.test(rel) && !rel.startsWith("services/platform/service-kit/seed/"))
    return rel === "services/scripts/seed-dev.mjs";
  const base = rel.slice(rel.lastIndexOf("/") + 1);
  return /\/(seeders|seed)\//.test(rel) || /seed|demo/i.test(base);
}

/**
 * The files the key covers, sorted by path.
 * @param {string} repoRoot
 * @returns {string[]} repository-relative paths with "/" separators.
 */
export function seedWorldFiles(repoRoot) {
  const found = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir)) {
      if (SKIP.has(entry) || entry.startsWith(".")) continue;
      const path = join(dir, entry);
      let info;
      try {
        info = statSync(path);
      } catch {
        continue; // a dangling symlink shapes nothing
      }
      if (info.isDirectory()) walk(path);
      else {
        const rel = relative(repoRoot, path).split(sep).join("/");
        if (shapesSeededWorld(rel)) found.push(rel);
      }
    }
  };
  walk(join(repoRoot, "services"));
  return found.sort();
}

/**
 * @param {string} repoRoot
 * @returns {{ key: string, files: number }} the first 16 hex characters of the hash, and how many files it covers.
 */
export function snapshotKey(repoRoot) {
  const files = seedWorldFiles(repoRoot);
  const hash = createHash("sha256").update(`format:${SNAPSHOT_FORMAT}\n`);
  for (const rel of files)
    hash
      .update(rel)
      .update("\0")
      .update(readFileSync(join(repoRoot, rel)))
      .update("\0");
  return { key: hash.digest("hex").slice(0, 16), files: files.length };
}
