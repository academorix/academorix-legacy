#!/usr/bin/env node
// Claude Code PreToolUse hook for Bash (wired by .agents/hooks/hooks.yaml). It enforces the owner rule (2026-10-21): ALL testing and CI
// runs on the EC2 ci-box, never on the Mac. It also blocks secret reads and owner-only scripts.
// It reuses the single decision function the OpenCode guard used (.agents/hooks/guard/decide.ts;
// Node >= 23.6 strips the types). If the hook itself fails, it allows the command, so a hook bug
// never blocks all work.
import { execFileSync } from "node:child_process";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

let input = "";
for await (const c of process.stdin) input += c;
try {
  const { tool_name, tool_input, cwd } = JSON.parse(input);
  if (tool_name !== "Bash" || !tool_input?.command) process.exit(0);
  let repoRoot = "";
  try { repoRoot = execFileSync("git", ["-C", cwd, "rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim(); } catch {}
  // Academorix only: other projects on this Mac keep their own rules.
  if (!/\/Projects\/academorix(-[\w-]+)?(\/|$)/.test(repoRoot || cwd)) process.exit(0);
  const here = dirname(fileURLToPath(import.meta.url));
  // Stable install (~/.claude/hooks/academorix-ci-guard/) keeps decide.ts next to it; the repo copy imports it from ./guard.
  const local = join(here, "decide.ts");
  const { decideShell } = await import((await import("node:fs")).existsSync(local) ? local : join(here, "guard/decide.ts"));
  const d = decideShell(tool_input.command, { cwd, repoRoot, home: homedir(), platform: process.platform });
  const out = (o) => process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", ...o } }));
  if (d.kind === "deny") out({ permissionDecision: "deny", permissionDecisionReason: d.reason });
  else if (d.kind === "rewrite") out({ permissionDecision: "allow", permissionDecisionReason: d.reason, updatedInput: { ...tool_input, command: d.command } });
} catch { /* fail open */ }
