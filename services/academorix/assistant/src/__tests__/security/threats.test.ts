import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { THREATS, type ThreatId } from "../../modules/ai_consent/functions/security/threats";

/*
 * ACA-2754 done-when: each threat has its control and a test. The register (threats.ts) is
 * checked against the code and the threat model document, so neither can drift on its own.
 */

/** `services/academorix/assistant/src`: the threat register names its modules and tests from here. */
const assistant = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
/** The repository root (src, assistant, academorix, services, root). */
const root = resolve(assistant, "../../../..");
const doc = readFileSync(
  resolve(root, "apps/academorix/docs/src/internal/security/threat-model-ai-surface.md"),
  "utf8",
);

const REQUIRED: readonly ThreatId[] = ["PI", "EX", "CD", "SA", "CS", "RP", "TI", "SL", "RS", "CN"];

describe("the AI surface threat register", () => {
  it("names every threat of the brief once", () => {
    expect(THREATS.map((t) => t.id).sort()).toEqual([...REQUIRED].sort());
  });

  it.each(THREATS)("$id has controls that exist", async (t) => {
    expect(t.controls.length).toBeGreaterThan(0);
    for (const c of t.controls) {
      const file = resolve(assistant, `${c.module}.ts`);
      expect(existsSync(file), c.module).toBe(true);
      const mod: Record<string, unknown> = await import(file);
      expect(Object.keys(mod), `${c.module}#${c.export}`).toContain(c.export);
    }
  });

  it.each(THREATS)("$id has tests that exist", (t) => {
    expect(t.tests.length).toBeGreaterThan(0);
    for (const f of t.tests) expect(existsSync(resolve(assistant, f)), f).toBe(true);
  });

  it.each(THREATS)("$id is applied where the register says", (t) => {
    for (const m of t.wiredIn) {
      const src = readFileSync(resolve(assistant, `${m}.ts`), "utf8");
      const used = t.controls.some((c) => src.includes(c.export));
      expect(used, `${t.id} control used in ${m}`).toBe(true);
    }
    for (const issue of t.nextIn) expect(issue).toMatch(/^ACA-27\d\d$/);
  });

  it("the threat model document states every threat and names every control", () => {
    for (const t of THREATS) {
      expect(doc, t.id).toContain(`### ${t.id}.`);
      for (const c of t.controls) expect(doc, `${t.id} ${c.export}`).toContain(c.export);
    }
  });
});
