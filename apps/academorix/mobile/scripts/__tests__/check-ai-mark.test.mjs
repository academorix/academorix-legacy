/* The AI look: a stock sparkle in a mobile AI component fails lint (check-ai-mark.mjs). */
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { findSparkles, isAiComponent } from "../check-ai-mark.mjs";

const script = fileURLToPath(new URL("../check-ai-mark.mjs", import.meta.url));

describe("check-ai-mark (mobile)", () => {
  it("finds a lucide sparkle, the SF symbol and the Material symbol", () => {
    expect(findSparkles(`import { Send, Sparkles } from "lucide-react-native";`)).toHaveLength(1);
    expect(findSparkles(`    sf: "sparkles",`)).toHaveLength(1);
    expect(findSparkles(`name="auto_awesome"`)).toHaveLength(1);
    expect(findSparkles(`import { AiMark } from "@/src/components/ui/ai-mark";`)).toEqual([]);
  });

  it("recognises the AI components", () => {
    expect(isAiComponent("src/components/ai/chat/chat-turn.tsx")).toBe(true);
    expect(isAiComponent("src/components/ui/ai-action.tsx")).toBe(true);
    expect(isAiComponent("src/components/header-toolbar/header-toolbar.tsx")).toBe(true);
    expect(isAiComponent("src/app/whats-new.tsx")).toBe(false);
  });

  it("passes on the app tree", () => {
    const r = spawnSync(process.execPath, [script], { encoding: "utf8" });
    expect(r.status, r.stderr).toBe(0);
  });

  it("fails on a planted sparkle", () => {
    const root = mkdtempSync(join(tmpdir(), "ai-mark-m-"));
    mkdirSync(join(root, "components/ai"), { recursive: true });
    writeFileSync(
      join(root, "components/ai/planted.tsx"),
      `import { Sparkles } from "lucide-react-native";\nexport const X = () => <Sparkles />;\n`,
    );
    const r = spawnSync(process.execPath, [script, "--root", root], { encoding: "utf8" });
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/planted\.tsx:1 Sparkles icon import/);
  });
});
