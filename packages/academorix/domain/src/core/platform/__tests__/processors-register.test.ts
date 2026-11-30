import { describe, expect, it } from "vitest";

import register from "../../../../../../../apps/academorix/docs/src/internal/policies/processor-register.md?raw";

import { PROCESSOR_CATALOGUE, processorEntry, processorRegisterCells } from "../processors";

/*
 * apps/academorix/docs/src/internal/policies/processor-register.md is the readable copy of `PROCESSOR_CATALOGUE`: the same rows, in the same order,
 * with the same words. A row changed on one side only is a finding: change the catalogue, then the file.
 */

const START = "<!-- processor-register:start -->";
const END = "<!-- processor-register:end -->";

/** The register table's body rows as trimmed cells (header and separator dropped). */
function registerRows(md: string): string[][] {
  const from = md.indexOf(START);
  const to = md.indexOf(END);
  if (from < 0 || to < from) throw new Error("processor-register.md: register markers not found");
  return md
    .slice(from + START.length, to)
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.startsWith("|"))
    .slice(2)
    .map((l) =>
      l
        .slice(1, -1)
        .split(/(?<!\\)\|/)
        .map((c) => c.trim().replaceAll("\\|", "|")),
    );
}

describe("the sub-processor register (apps/academorix/docs/src/internal/policies/processor-register.md)", () => {
  it("lists every catalogue row, in order, as the catalogue says it", () => {
    expect(registerRows(register)).toEqual(
      PROCESSOR_CATALOGUE.map((p) => [...processorRegisterCells(p)]),
    );
  });

  it("names UAE PASS: run in the UAE, off until its keys are set, the Emirates ID number never kept", () => {
    const u = processorEntry("uaePass")!;
    expect(u.where).toBe("uae");
    expect(u.location).toBe("id.uaepass.ae");
    expect(u.status).toBe("when_configured");
    expect(u.note).toMatch(/Emirates ID number is never read or kept/);
    expect(registerRows(register).find((r) => r[0] === "UAE PASS")?.[2]).toBe(
      "UAE (id.uaepass.ae)",
    );
    expect(register).toMatch(/^## UAE PASS$/m);
  });
});
