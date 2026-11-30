import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/*
 * The privacy rules are shared with `services/oversight` (ADR 0010), so the module stays pure and
 * dependency-free: its code imports only its own files and the contract's types, and reads no
 * clock, no random and no environment.
 */

const dir = new URL("../", import.meta.url).pathname;
const code = readdirSync(dir).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"));

describe("the privacy module", () => {
  it("has the four rule files and an index", () => {
    expect(code.sort()).toEqual([
      "exportable.ts",
      "index.ts",
      "person-in-text.ts",
      "reach.ts",
      "suppression.ts",
    ]);
  });

  it("imports only its own files, and the contract's types", () => {
    for (const file of code) {
      const text = readFileSync(join(dir, file), "utf8");
      for (const m of text.matchAll(/^(import|export)\s[^;]*?from\s+"([^"]+)"/gm)) {
        const [statement, , from] = m as unknown as [string, string, string];
        const own = from.startsWith("./");
        const typesOnly = from.startsWith("../../contracts/") && /^import type\b/.test(statement);
        expect(own || typesOnly, `${file}: ${statement}`).toBe(true);
      }
    }
  });

  it("is the package's `./privacy` export, with nothing of the fixture, the hooks or the HTTP adapter", async () => {
    const entry = await import("@academorix/oversight-api/privacy");
    expect(Object.keys(entry).sort()).toEqual([
      "ExportViolation",
      "PERSON_IN_TEXT",
      "PRODUCT_MIN_COUNT",
      "areaInReach",
      "areasInReach",
      "assertExportable",
      "exportViolationOf",
      "holdsAPerson",
      "inReach",
      "officesInReach",
      "personInTextRefusal",
      "privacyFor",
      "reachGrantOf",
      "refuseAPerson",
      "resolveReach",
      "sportInReach",
    ]);
  });

  it("reads no clock, no random and no environment", () => {
    for (const file of code) {
      const text = readFileSync(join(dir, file), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
      expect(text, file).not.toMatch(
        /Date\.now|new Date\(|Math\.random|process\.env|globalThis|fetch\(/,
      );
    }
  });
});
