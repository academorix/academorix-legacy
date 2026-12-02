import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

/*
 * Every read the coach and family checks make goes to the owning service AS THE CALLER (22d r5b,
 * ACA-2630). `fixtureCoachedBy` read the fixture team's node from `scheduling.teamsInfo` without
 * `{ authData: a }` (ACA-2649), so it borrowed the auth of whatever request was running: a direct
 * call with no request behind it (a workflow step, a job, the video suites' `coachedFixture`)
 * answered "endpoint requires auth but none provided" (11 failures in Lukas's 22d r4 stack run),
 * and a call made for one person inside another's request would read as the wrong one. Pure: the
 * source is read as text, nothing runs against Encore.
 */

const source = readFileSync(
  path.join(import.meta.dirname, "../modules/match_analysis/services/access.service.ts"),
  "utf8",
);

/** The source of `async function <name>(` up to its closing brace at column 0. */
function functionBody(text: string, name: string): string {
  const start = text.search(new RegExp(`async function ${name}\\(`));
  if (start < 0) return "";
  const end = text.indexOf("\n}\n", start);
  return end < 0 ? text.slice(start) : text.slice(start, end);
}

/** Each call of another service's client in `body`, with its full argument list. */
function clientCalls(body: string): string[] {
  const calls: string[] = [];
  for (const m of body.matchAll(/\b(competition|scheduling|safety|config)\.\w+\(/g)) {
    const open = (m.index ?? 0) + m[0].length - 1;
    let depth = 0;
    for (let i = open; i < body.length; i++) {
      if (body[i] === "(") depth++;
      else if (body[i] === ")" && --depth === 0) {
        calls.push(body.slice(m.index, i + 1));
        break;
      }
    }
  }
  return calls;
}

/** The functions that check a person: each takes the caller `a` and asks as `a`. */
const AS_CALLER: readonly string[] = [
  "requireVideoOn",
  "calibrationOn",
  "playerStatsOn",
  "studioMomentOn",
  "fixtureCoachedBy",
  "recordFamilyAccessLines",
  "consentedAthletes",
  "familyAthletes",
];

describe("video access asks every owning service as the caller", () => {
  it("finds each checked function and at least one client call in it", () => {
    for (const name of AS_CALLER) {
      expect(functionBody(source, name), name).not.toBe("");
      expect(clientCalls(functionBody(source, name)).length, name).toBeGreaterThan(0);
    }
  });

  it("passes { authData: a } on every client call of a checked function", () => {
    for (const name of AS_CALLER)
      for (const call of clientCalls(functionBody(source, name)))
        expect(call, `${name}: ${call}`).toMatch(/\{ authData: a \}\)$/);
  });

  it("reads the fixture team's node as the caller (the ACA-2649 read)", () => {
    const calls = clientCalls(functionBody(source, "fixtureCoachedBy"));
    expect(calls).toContain("scheduling.teamsInfo({ teamIds: [f.team.id] }, { authData: a })");
    expect(calls).toContain("competition.fixture({ id: fixtureId }, { authData: a })");
  });

  it("the call finder sees a call without the caller (the rule can fail)", () => {
    const bare = "async function x(a) {\n  await scheduling.teamsInfo({ teamIds: [id] });\n}\n";
    const [call] = clientCalls(functionBody(bare, "x"));
    expect(call).toBe("scheduling.teamsInfo({ teamIds: [id] })");
    expect(call).not.toMatch(/\{ authData: a \}\)$/);
  });
});
