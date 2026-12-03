/**
 * Safety writes protect a child (release at pickup, a concern, an incident, an emergency answer): they
 * are always tried, never paused by a connection guess (F40). A paused mutation would wait instead of
 * failing out loud once an app wires its connection state into React Query's online manager.
 *
 * ACA-183: the writes are generated; `safety.tsx` passes `{ networkMode: "always" }` to every one of
 * them, and the generated write runtime turns that into "always, never retried".
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const dir = fileURLToPath(new URL(".", import.meta.url));
const source = readFileSync(join(dir, "../safety.tsx"), "utf8");
const runtime = readFileSync(join(dir, "../endpoint-hooks.ts"), "utf8");

describe("safety writes network mode (F40)", () => {
  it("the shared options set networkMode always", () => {
    expect(source).toContain('const always: EndpointMutationOptions = { networkMode: "always" };');
  });

  it("every safety write is a generated write opened with those options", () => {
    const writes = [
      ...source.matchAll(/export const (use\w+) = \(\) => (use\w+Mutation)\(always\);/g),
    ];
    expect(writes).toHaveLength(25);
    for (const [, hook, generated] of writes) expect(generated).toBe(`${hook}Mutation`);
    // no write is built by hand but the family consent's and the paper consent form's, on the
    // shared useIdempotentWrite (the paper form, f4ca088c98, has no endpoint registry entry; stale
    // since the structure transplant b7bd9e3c13 merged it into this file)
    expect(source.match(/useMutation\(/g) ?? []).toHaveLength(0);
    expect(source.match(/useIdempotentWrite\(/g) ?? []).toHaveLength(2);
  });

  it("the family consent write is always tried and never retried by the library", () => {
    const hook = source.slice(source.indexOf("function useFamilyConsentWrite"));
    expect(hook.slice(0, 400)).toContain('networkMode: "always"');
    expect(hook.slice(0, 400)).toContain("retry: false");
  });

  it("the paper consent form write is always tried and never retried by the library", () => {
    const hook = source.slice(source.indexOf("export const useRecordPaperConsentForm"));
    expect(hook.slice(0, 300)).toContain('networkMode: "always"');
    expect(hook.slice(0, 300)).toContain("retry: false");
  });

  it("a write with a network mode is never retried by the library", () => {
    expect(runtime).toMatch(/networkMode \? \{ networkMode, retry: false \} : \{\}/);
  });
});
