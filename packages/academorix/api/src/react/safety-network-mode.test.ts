/**
 * Safety writes protect a child (release at pickup, a concern, an incident, an emergency answer): they
 * are always tried, never paused by a connection guess (F40). A paused mutation would wait instead of
 * failing out loud once an app wires its connection state into React Query's online manager.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const source = readFileSync(
  join(fileURLToPath(new URL(".", import.meta.url)), "safety.tsx"),
  "utf8",
);

describe("safety writes network mode (F40)", () => {
  it("the one safety write hook sets networkMode always", () => {
    const hook = source.slice(source.indexOf("function useSafetyWrite"));
    expect(hook.slice(0, 700)).toContain('networkMode: "always"');
  });

  it("every safety write goes through that hook", () => {
    const direct = source.match(/useMutation\(/g) ?? [];
    expect(direct).toHaveLength(1);
  });
});
