import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { AGENT_TOOL_NAMES } from "./tools/names";

/*
 * The chat agent's tool list is closed (docs/plans/ai-assistant-phases-2026-11-11.md item 1
 * safety): no tool, and no builder a tool uses, reads medical records, message text or
 * safeguarding — safety is called only for the AI consent check. Checked on the source, so a
 * new import fails here before review.
 */

const here = dirname(fileURLToPath(import.meta.url));
const files = [
  ...readdirSync(join(here, "tools"))
    .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"))
    .map((f) => join(here, "tools", f)),
  join(here, "ask-options.ts"),
  join(here, "..", "context.ts"),
];

describe("agent tools", () => {
  it("never import medical or messaging, and use safety only for AI consent", () => {
    for (const f of files) {
      const src = readFileSync(f, "utf8");
      const clients = src.match(/import\s*{([^}]*)}\s*from\s*"~encore\/clients"/)?.[1] ?? "";
      const names = clients.split(",").map((s) => s.trim());
      expect(names, f).not.toContain("medical");
      expect(names, f).not.toContain("messaging");
      expect(names, f).not.toContain("safety");
      expect(src, f).not.toMatch(/\bsafety\.(?!aiConsents)/);
    }
  });

  it("the tool names are the documented closed set", () => {
    const src = files.map((f) => readFileSync(f, "utf8")).join("\n");
    const declared = [...src.matchAll(/name:\s*"([a-z_]+)"/g)].map((m) => m[1]);
    for (const n of declared) expect(AGENT_TOOL_NAMES).toContain(n);
  });
});
