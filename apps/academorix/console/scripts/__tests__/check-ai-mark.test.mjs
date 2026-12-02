/* The AI look: a stock sparkle in an AI component fails lint (check-ai-mark.mjs). */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { findSparkles, isAiComponent } from "../check-ai-mark.mjs";

const script = fileURLToPath(new URL("../check-ai-mark.mjs", import.meta.url));

test("a planted sparkle import is found (gravity and lucide)", () => {
  assert.equal(findSparkles(`import { Sparkles, Xmark } from "@gravity-ui/icons";`).length, 1);
  assert.equal(findSparkles(`import {\n  Check,\n  Sparkles,\n} from "lucide-react";`).length, 1);
  assert.equal(findSparkles(`import { WandSparkles } from "lucide-react-native";`).length, 1);
});

test("SF and Material sparkle symbols are found; comments are not", () => {
  assert.equal(findSparkles(`const sf = "sparkles";`).length, 1);
  assert.equal(findSparkles(`icon: 'auto_awesome',`).length, 1);
  assert.equal(findSparkles(` * the old "sparkles" glyph`).length, 0);
});

test("the AI mark and other icons pass", () => {
  assert.deepEqual(findSparkles(`import { AiMark } from "@/components/platform/ai-mark";`), []);
  assert.deepEqual(findSparkles(`import { Check, Xmark } from "@gravity-ui/icons";`), []);
});

test("AI components are recognised by path", () => {
  assert.equal(isAiComponent("components/dashboard/assistant/assistant-panel.tsx"), true);
  assert.equal(isAiComponent("components/platform/ai-status.tsx"), true);
  assert.equal(isAiComponent("components/studio/studio-ai.tsx"), true);
  assert.equal(isAiComponent("components/dashboard/shell.tsx"), true);
  assert.equal(isAiComponent("components/platform/notice.tsx"), false);
});

test("the shared AI parts in web-ui are recognised and scanned", () => {
  assert.equal(isAiComponent("ai/ai-mark.tsx"), true);
  assert.equal(isAiComponent("ai/ai-errors.ts"), true);
  assert.equal(isAiComponent("states/empty-state.tsx"), false);
  const r = spawnSync(process.execPath, [script], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /AI files, no stock sparkle/);
});

test("the console tree passes", () => {
  const r = spawnSync(process.execPath, [script], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
});

test("a planted sparkle in an AI component fails the check", () => {
  const root = mkdtempSync(join(tmpdir(), "ai-mark-"));
  mkdirSync(join(root, "components/dashboard/assistant"), { recursive: true });
  writeFileSync(
    join(root, "components/dashboard/assistant/planted.tsx"),
    `import { Sparkles } from "@gravity-ui/icons";\nexport const X = () => <Sparkles />;\n`,
  );
  const r = spawnSync(process.execPath, [script, "--root", root], { encoding: "utf8" });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /planted\.tsx:1 Sparkles icon import/);
});
