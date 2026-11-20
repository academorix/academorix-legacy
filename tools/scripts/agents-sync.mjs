#!/usr/bin/env node
// Copy the team's role files into Claude Code's folder (team plan, 19 Nov).
//
//   node tools/scripts/agents-sync.mjs --list             what would happen, per role
//   node tools/scripts/agents-sync.mjs --check            exit 1 on drift, a missing or orphaned copy, a source that cannot be copied
//   node tools/scripts/agents-sync.mjs --write            write missing and drifted copies
//   node tools/scripts/agents-sync.mjs --write --adopt a,b  also replace the hand-written files named a, b
//
// A hand-written file in .claude/agents is never overwritten unless it is named in --adopt (then take its name out of
// `copy.hand_written` in .agents/roster.yml). No lane switches to its role file before the base's first green run:
// until then --write is not run. Without the yaml package the script fails; it never skips.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const TARGET_DIR = ".claude/agents";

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
  let lib;
  try {
    lib = await import("./lib/agents-sync.mjs");
  } catch (error) {
    console.error(
      `agents-sync: cannot load the yaml package (${String(error.message).split("\n")[0]}). Run pnpm install.`,
    );
    process.exit(1);
  }
  const i = argv.indexOf("--adopt");
  const adopt = i >= 0 && argv[i + 1] ? argv[i + 1].split(",") : [];
  const entries = lib.plan(root);
  if (argv.includes("--write")) {
    const written = apply(entries, { adopt });
    for (const f of written) console.log(`wrote    ${f}`);
    for (const e of entries)
      if (e.state === "clash" && !written.includes(e.file))
        console.log(`kept     ${e.file}  (hand-written; name it in --adopt to replace it)`);
    process.exit(entries.some((e) => e.state === "error") ? 1 : 0);
  }
  for (const line of summarise(entries)) console.log(line);
  if (argv.includes("--check")) {
    const bad = lib.problems(entries);
    for (const { e, rule } of bad)
      console.error(`FAIL ${rule}: ${e.file}${e.message ? ` (${e.message})` : ""}`);
    const roles = lib.roleStatuses(root);
    const badRoles = roles.filter((r) => r.state === "no-file" || r.state === "bad-status");
    for (const r of badRoles)
      console.error(
        `FAIL role-status: ${r.role} (${r.state === "no-file" ? "no role file" : `status ${r.status ?? "missing"}`})`,
      );
    for (const r of roles.filter((x) => x.state === "proposed-in-use"))
      console.error(
        `WARN proposed-in-use: ${r.role} is proposed but running seat ${r.seats.join(", ")} names it`,
      );
    if (bad.length || badRoles.length) process.exit(1);
  }
}
