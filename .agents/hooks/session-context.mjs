#!/usr/bin/env node
// SessionStart (startup|resume|compact|clear): re-state the few rules that must survive compaction, plus the branch and the working tree.
// Boundary: text only, reads git state; the rules themselves live in AGENTS.md and apps/academorix/help/src/internal/standards (this repeats their pointers, not their text).
import { execSync } from "node:child_process";
import { existsSync } from "node:fs";
import { readStdin, context } from "./_io.mjs";

const input = await readStdin();
const root = process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd();
const sh = (cmd) => {
  try {
    return execSync(cmd, { cwd: root, stdio: ["ignore", "pipe", "ignore"] })
      .toString()
      .trim();
  } catch {
    return "";
  }
};

const git = existsSync(`${root}/.git`);
const branch = git ? sh("git rev-parse --abbrev-ref HEAD") : "(no git)";
const dirty = git ? sh("git status --short | head -15") : "";

const lines = [
  `[ACADEMORIX SESSION - ${input.source ?? "start"}] branch: ${branch}`,
  "Read AGENTS.md first. The rules that matter most:",
  "1. Layout (apps/academorix/help/src/internal/standards/repo-layout.md): services src/modules/<module>/<group>/<name>.<kind>.ts; apps src/{boot,build,components,constants,functions,stores,types,styles}; packages src/{config,contracts,core,testing}; workers src/{main,constants,functions,interfaces,types}; tests in __tests__; names in lowercase kebab-case. Bulk moves are scripts (`pnpm academorix structure ...`), never by hand.",
  "2. Tenant and scope come from the session, never from client input (AGENTS.md rule 10). Screens use hooks from @academorix/api/react only; writes go through the use* mutation hooks.",
  "3. Sport-agnostic wording through sport(key) and terminology(). Money is integer minor units shown with formatMoney.",
  "4. UI: read apps/academorix/help/src/internal/standards/ui.md before any screen, email or PDF. Brand package and theme tokens only; HeroUI / HeroUI Pro on web, HeroUI Native / Native Pro on mobile.",
  "5. Secrets: none in the repo. Read a secret() only through readAppSecret(). Never read or print .env files, keys or tokens.",
  "6. Git: stage explicit paths, conventional commits, never force-push, never --no-verify. Tests and heavy checks run on the build box, not on the Mac.",
];
if (dirty) lines.push("Working tree:", dirty);
context("SessionStart", lines.join("\n"));
