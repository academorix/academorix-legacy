// Academorix file contract:
// Purpose: test helpers for commands: a captured io object and a throwaway repo folder.
// Boundary: tests only; never imported by a command.
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

/** @returns {{ io: { out(l: string): void, err(l: string): void }, out: string[], err: string[] }} */
export function captureIo() {
  const out = [];
  const err = [];
  return { io: { out: (l) => out.push(l), err: (l) => err.push(l) }, out, err };
}

/** A temp folder that looks like a repo root; `files` maps relative path to content. */
export function tempRepo(files = {}) {
  const root = mkdtempSync(join(tmpdir(), "academorix-cli-"));
  writeFileSync(join(root, "pnpm-workspace.yaml"), "packages: []\n");
  for (const [rel, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), content);
  }
  return root;
}
