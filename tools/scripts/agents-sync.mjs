#!/usr/bin/env node
// File contract:
// Purpose: generates .opencode/agents/<name>.md from .claude/agents/<name>.md (ADR-0001 section 3): same body,
//          opencode frontmatter (subagent, Bedrock GLM-5, no web, no sub-agents). `--check` exits non-zero on
//          drift. A no-op with a message while .claude/agents does not exist.
// Scope: tools/scripts (node, no build step). Secrets: forbidden
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("../..", import.meta.url)));
const src = resolve(root, ".claude/agents");
const dst = resolve(root, ".opencode/agents");
const check = process.argv.includes("--check");

if (!existsSync(src)) {
  console.log("agents-sync: no .claude/agents folder yet, nothing to sync (no-op)");
  process.exit(0);
}

const files = readdirSync(src).filter((f) => f.endsWith(".md"));
if (!check) mkdirSync(dst, { recursive: true });
let stale = 0;
for (const file of files) {
  const text = readFileSync(resolve(src, file), "utf8");
  const fm = /^---\n([\s\S]*?)\n---\n/.exec(text);
  const body = fm ? text.slice(fm[0].length) : text;
  const description =
    (fm && /^description:\s*(.*)$/m.exec(fm[1])?.[1]) ?? file.replace(/\.md$/, "");
  const twin = `---
description: ${JSON.stringify(description.replace(/^["']|["']$/g, ""))}
mode: subagent
model: "amazon-bedrock/zai.glm-5"
permissions:
  - action: "webfetch"
    resource: "*"
    effect: deny
  - action: "websearch"
    resource: "*"
    effect: deny
  - action: "subagent"
    resource: "*"
    effect: deny
---

<!-- generated from .claude/agents/${file} by tools/scripts/agents-sync.mjs - edit the source, not this file -->

${body.trimStart()}`;
  const target = resolve(dst, file);
  const current = existsSync(target) ? readFileSync(target, "utf8") : "";
  if (current !== twin) {
    stale += 1;
    if (!check) writeFileSync(target, twin);
  }
}
if (check && stale) {
  console.error(`agents-sync: ${stale} stale twin(s) under .opencode/agents; run pnpm agents:sync`);
  process.exit(1);
}
console.log(check ? "agents-sync: in sync" : `agents-sync: ${stale} file(s) written`);
