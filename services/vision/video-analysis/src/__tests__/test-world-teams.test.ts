import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

/*
 * The video test world's teams are in scheduling (22d r4b w4, ACA-2630). Since ACA-2649,
 * `fixtureCoachedBy` reads the fixture team's scope path from `scheduling.teamsInfo`; the
 * competition world builds its teams from tenancy scope nodes, which publish no team-changed, so
 * scheduling never heard of them and every coach call of the video suites answered not_found
 * (Lukas's 22d phase A: competition.fixture ok, scheduling.teamsInfo ok, then not_found). Pure:
 * the two sources are read as text, nothing runs against Encore.
 */

const here = import.meta.dirname;
const read = (file: string) => readFileSync(path.join(here, file), "utf8");

/** The body of `export async function <name>` up to its closing brace at column 0. */
function functionBody(source: string, name: string): string {
  const start = source.indexOf(`export async function ${name}(`);
  if (start < 0) return "";
  const end = source.indexOf("\n}\n", start);
  return end < 0 ? source.slice(start) : source.slice(start, end);
}

describe("the video test world's teams are in scheduling", () => {
  it("video analysis reads the fixture team's node from scheduling (the dependency)", () => {
    const body = functionBody(
      read("../modules/match_analysis/services/access.service.ts"),
      "fixtureCoachedBy",
    );
    // Asked as the caller (22d r5b, ACA-2630): access-as-caller.test.ts holds that rule.
    expect(body).toMatch(
      /scheduling\.teamsInfo\(\{ teamIds: \[f\.team\.id\] \}, \{ authData: a \}\)/,
    );
    expect(body).toMatch(/if \(\s*!team \|\|/);
  });

  it("the world lists every team the competition world builds", () => {
    const world = read("../../../../competitions/competition/src/__tests__/test-world.ts");
    const built = [...world.matchAll(/const (\w+) = await team\("([^"]+)", "([^"]+)"/g)].map(
      (m) => ({ key: m[1], name: m[2], sportKey: m[3] }),
    );
    expect(built.length).toBeGreaterThan(0);
    const listed = read("test-world.ts");
    for (const t of built)
      expect(listed).toContain(`{ key: "${t.key}", name: "${t.name}", sportKey: "${t.sportKey}" }`);
  });

  it("videoWorld syncs each of them into scheduling before it returns the world", () => {
    const body = functionBody(read("test-world.ts"), "videoWorld");
    const sync = body.indexOf("for (const t of WORLD_TEAMS)");
    expect(sync).toBeGreaterThan(0);
    expect(body.slice(sync)).toMatch(
      /^for \(const t of WORLD_TEAMS\)\s+await scheduling\.syncTeam\(\{ teamId: w\[t\.key\]\.id, name: t\.name, sportKey: t\.sportKey \}, o\);/,
    );
    // Before the first fixture is read (createCompetition), so no suite meets a team-less world.
    expect(sync).toBeLessThan(body.indexOf("competition.createCompetition("));
  });
});
