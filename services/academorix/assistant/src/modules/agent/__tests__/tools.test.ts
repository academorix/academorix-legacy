import { serviceSources } from "#lib/source-tree";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { AGENT_TOOL_NAMES, PERSONA_TOOL_NAMES } from "../functions/names.function";

/*
 * The chat agent's tool list is closed (cbc6fc6270:docs/plans/ai-assistant-phases-2026-11-11.md item 1
 * safety): no tool, and no builder a tool uses, reads medical records, message text or
 * safeguarding. Safety is called only for the AI consent check and the family access-log line
 * (ai-access-log.service.ts); messaging only to list who the caller may message, preview who a note
 * reaches and send the note the person approved (coach.function.ts) — never the inbox, a thread or search.
 * Checked on the source, so a new import fails here before review.
 */

const here = dirname(fileURLToPath(import.meta.url));
const files = [
  ...serviceSources(here).filter((f) => f.includes("/src/modules/agent/")),
  join(here, "../../assistant/functions/context.function.ts"),
  join(here, "../../assistant/services/ai-access-log.service.ts"),
];

const MESSAGING_ALLOWED = new Set(["messageContacts", "previewThread", "startThread"]);

describe("agent tools", () => {
  it("never import medical; use safety only for AI consent and the access-log line", () => {
    for (const f of files) {
      const src = readFileSync(f, "utf8");
      const clients = src.match(/import\s*{([^}]*)}\s*from\s*"~encore\/clients"/)?.[1] ?? "";
      const names = clients.split(",").map((s) => s.trim());
      expect(names, f).not.toContain("medical");
      expect(src, f).not.toMatch(/\bsafety\.(?!aiConsents\b|recordAiAccess\b)/);
      for (const name of f.endsWith("ai-access-log.service.ts") ? [] : ["safety"])
        expect(names, f).not.toContain(name);
    }
  });

  it("messaging is used only to send what the person approved, never to read message text", () => {
    for (const f of files) {
      const src = readFileSync(f, "utf8");
      const clients = src.match(/import\s*{([^}]*)}\s*from\s*"~encore\/clients"/)?.[1] ?? "";
      if (
        !clients
          .split(",")
          .map((s) => s.trim())
          .includes("messaging")
      )
        continue;
      expect(f.endsWith("coach.function.ts"), f).toBe(true);
      const used = [...src.matchAll(/\bmessaging\.([A-Za-z]+)/g)].map((m) => m[1]!);
      expect(used.length).toBeGreaterThan(0);
      for (const u of used) expect(MESSAGING_ALLOWED.has(u), `messaging.${u}`).toBe(true);
    }
  });

  it("the tool names are the documented closed set", () => {
    const src = files.map((f) => readFileSync(f, "utf8")).join("\n");
    const declared = [...src.matchAll(/name:\s*"([a-z_]+)"/g)].map((m) => m[1]);
    for (const n of declared) expect(AGENT_TOOL_NAMES).toContain(n);
    for (const list of Object.values(PERSONA_TOOL_NAMES))
      for (const n of list) expect(src, n).toContain(`name: "${n}"`);
  });
});
