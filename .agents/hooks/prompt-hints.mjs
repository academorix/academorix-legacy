#!/usr/bin/env node
// UserPromptSubmit: one-line pointers keyed on what the prompt is about. Cheap, never blocks.
// Boundary: text only; each hint points at AGENTS.md or apps/academorix/help/src/internal/standards, it does not restate them.
import { readStdin, context } from "./_io.mjs";

const input = await readStdin();
const p = String(input.user_input ?? input.prompt ?? "").toLowerCase();
const hints = [];
const has = (...ws) => ws.some((w) => p.includes(w));

if (has("screen", "component", "page", "console", "mobile", "email", "pdf", "heroui", "design"))
  hints.push(
    "UI: read apps/academorix/help/src/internal/standards/ui.md first. Brand package and theme tokens only; HeroUI / HeroUI Pro on web, HeroUI Native / Native Pro on mobile; platform primitives first (AGENTS.md rules 6, 7, 11).",
  );
if (has("endpoint", "api", "hook", "mutation", "query", "fetch"))
  hints.push(
    "Data: screens use hooks from @academorix/api/react only, never fetch; writes use the use* mutation hooks and surface ApiError in a toast (AGENTS.md rules 1 and 4).",
  );
if (has("tenant", "scope", "academy", "branch", "organization", "permission", "canmanage"))
  hints.push(
    "Tenancy: tenant and scope come from the session, never from client input; persona is presentation, rely on the server's answer (AGENTS.md rules 5 and 10).",
  );
if (has("money", "price", "invoice", "payment", "fee", "refund", "billing"))
  hints.push("Money: integer minor units, displayed with formatMoney, never floats (AGENTS.md rule 3).");
if (has("sport", "football", "terminology", "wording"))
  hints.push("Sport-agnostic: wording and capabilities come from sport(key) / terminology() (AGENTS.md rule 2).");
if (has("secret", "token", "credential", "api key", ".env"))
  hints.push(
    "Secrets: none in the repo; read a secret() only through readAppSecret(); never open .env files or print a value (AGENTS.md rule 8).",
  );
if (has("move", "rename", "layout", "folder", "structure", "reorgani"))
  hints.push(
    "Layout: apps/academorix/help/src/internal/standards/repo-layout.md is the rule. Bulk moves are idempotent scripts (`pnpm academorix structure <area> --plan | --apply`), with no behaviour change.",
  );
if (has("commit", "push", "merge", "branch", "pull request", "rebase"))
  hints.push(
    "Git (AGENTS.md rule 9): stage explicit paths, conventional commits, never force-push, never --no-verify; merges follow the risk policy.",
  );

if (hints.length) context("UserPromptSubmit", `[ACADEMORIX HINTS]\n- ${hints.join("\n- ")}`);
process.exit(0);
