import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { parse } from "yaml";
import { findRepoRoot } from "../../../src/core/functions/repo-root.function.mjs";

const root = findRepoRoot(import.meta.dirname);
const hooks = parse(readFileSync(join(root, ".agents/hooks/hooks.yaml"), "utf8")).hooks;

test("every hook in hooks.yaml names a script that exists, a real event, and a reason when it is off", () => {
  const events = ["SessionStart", "UserPromptSubmit", "PreToolUse", "PostToolUse", "Stop"];
  for (const h of hooks) {
    assert.ok(existsSync(join(root, ".agents/hooks", h.script)), `${h.script} exists`);
    assert.ok(events.includes(h.event), `${h.script}: event ${h.event}`);
    if (h.enabled === false) assert.ok(h.why, `${h.script} is off and says why`);
  }
});

test("every executable script in .agents/hooks is listed (a hook, or the shared helper)", () => {
  const listed = new Set(hooks.map((h) => h.script));
  const helpers = new Set(["_io.mjs"]);
  for (const file of readdirSync(join(root, ".agents/hooks")).filter((n) => n.endsWith(".mjs")))
    assert.ok(listed.has(file) || helpers.has(file), `${file} is wired or a known helper`);
});
