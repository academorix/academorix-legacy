#!/usr/bin/env node
// Copy the team's role files into Claude Code's folder (team plan, 19 Nov).
//
//   node tools/scripts/agents-sync.mjs --list             what would happen, per role
//   node tools/scripts/agents-sync.mjs --check            exit 1 when a copied file differs from its source
//   node tools/scripts/agents-sync.mjs --write            write missing and drifted copies
//   node tools/scripts/agents-sync.mjs --write --adopt a,b  also replace the hand-written files named a, b
//
// A hand-written file in .claude/agents is never overwritten unless it is named in --adopt. No lane
// switches to its role file before the base's first green run: until then --write is not run.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { TARGET_DIR, plan } from "./lib/agents-sync.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

export function summarise(entries) {
  return entries.map((e) => `${e.state.padEnd(8)} ${e.file}${e.message ? `  (${e.message})` : ""}`);
}

export function apply(entries, { rootDir = root, adopt = [] } = {}) {
  const written = [];
  for (const e of entries) {
    const adopted = e.state === "clash" && adopt.includes(e.file.replace(/\.md$/, ""));
    if (e.state !== "missing" && e.state !== "drift" && !adopted) continue;
    const target = join(rootDir, TARGET_DIR, e.file);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, e.text);
    written.push(e.file);
  }
  return written;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  const i = argv.indexOf("--adopt");
  const adopt = i >= 0 && argv[i + 1] ? argv[i + 1].split(",") : [];
  const entries = plan(root);
  if (argv.includes("--write")) {
    const written = apply(entries, { adopt });
    for (const f of written) console.log(`wrote    ${f}`);
    for (const e of entries)
      if (e.state === "clash" && !written.includes(e.file))
        console.log(`kept     ${e.file}  (hand-written; name it in --adopt to replace it)`);
    process.exit(entries.some((e) => e.state === "error") ? 1 : 0);
  }
  for (const line of summarise(entries)) console.log(line);
  const bad = entries.filter(
    (e) => e.state === "drift" || e.state === "error" || e.state === "orphan",
  );
  if (argv.includes("--check") && bad.length) process.exit(1);
}
