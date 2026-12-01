#!/usr/bin/env node
// Chained onto `pnpm --filter @academorix/console build`, so the CI `build` check fails on any fixture marker.
// Console bundle fixture check. Run after `pnpm --filter @academorix/console build`.
//
//   node packages/academorix/cli/bin/academorix.mjs check console-no-fixtures [--dist <dir>]...
//
// Scans built output directories for fixture and demo markers that must not ship.
// Exit 0 on clean, 1 when a marker is found, 2 when a directory is missing.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, basename, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

// Markers that indicate fixture/demo code that must not ship in production.
const MARKERS = [
  "__academorix_fixture_adapter__", // FIXTURE_SENTINEL: a fixture adapter must export this string (survives minifying, unlike its name)
  "__recorded__", // recorded fixture data
  "contract-scenarios", // contract test scenarios
  "demoPassword", // demo account password
];

const FIXTURE_FILE_PATTERN = /fixture/i;

function parseDistArgs(args) {
  const { values } = parseArgs({
    args,
    options: { dist: { multiple: true, type: "string" } },
    strict: false,
  });
  return values.dist?.length > 0 ? values.dist : ["apps/academorix/console/dist"];
}

function scanFile(filePath) {
  const name = basename(filePath);

  // Skip source maps
  if (name.endsWith(".map")) return null;

  const hits = [];

  // Check filename for fixture pattern
  if (FIXTURE_FILE_PATTERN.test(name)) {
    hits.push({ marker: "fixture (filename)", file: filePath });
  }

  // Read file as buffer (works for text and binary like .hbc)
  const buf = readFileSync(filePath);
  const content = buf.toString("utf8");

  // Check content for markers
  for (const marker of MARKERS) {
    if (content.includes(marker)) {
      hits.push({ marker, file: filePath });
    }
  }

  return hits.length > 0 ? hits : null;
}

function walkDir(dir) {
  const files = [];
  const entries = readdirSync(dir, { withFileTypes: true });

  for (const entry of entries) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...walkDir(fullPath));
    } else if (entry.isFile()) {
      files.push(fullPath);
    }
  }

  return files;
}

function detectBaseDir() {
  // Try to find package.json to determine monorepo root
  let dir = dirname(fileURLToPath(import.meta.url));
  // packages/academorix/cli/src/core/scripts/check -> the monorepo/worktree root
  dir = join(dir, "..", "..", "..", "..", "..", "..", "..");
  return dir;
}

function main() {
  const dirs = parseDistArgs(process.argv.slice(2));
  const baseDir = detectBaseDir();

  // Resolve directories: use absolute paths as-is, join relative paths to base
  const absDirs = dirs.map((d) => (d.startsWith("/") ? d : join(baseDir, d)));

  // Validate all directories exist before scanning
  for (const absDir of absDirs) {
    if (!existsSync(absDir)) {
      const displayDir = absDir.startsWith(baseDir) ? absDir.slice(baseDir.length + 1) : absDir;
      console.error(`Missing: ${displayDir}`);
      process.exit(2);
    }
  }

  let fileCount = 0;
  const findings = [];

  for (const absDir of absDirs) {
    const files = walkDir(absDir);

    for (const file of files) {
      fileCount++;
      const hits = scanFile(file);
      if (hits) {
        findings.push(...hits);
      }
    }
  }

  // Report findings (exit 1 on first hit)
  for (const { file, marker } of findings) {
    const relFile = file.startsWith(baseDir) ? file.slice(baseDir.length + 1) : file;
    console.log(`${relFile}: ${marker}`);
  }

  if (findings.length > 0) {
    process.exit(1);
  }

  console.log(`no-fixtures: ok (${fileCount} files scanned)`);
}

main();
