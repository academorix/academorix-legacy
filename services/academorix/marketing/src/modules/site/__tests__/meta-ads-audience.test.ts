import { readdirSync, readFileSync } from "node:fs";
import { basename, join, sep } from "node:path";

import { describe, expect, it } from "vitest";

/*
 * Boost's audience guard (ACA-1521 round 2, CTO ruling 29 Nov): member lists and custom audiences
 * built from Academorix data are NEVER uploaded to Meta. An advert's audience is one of the server's
 * two (`guardians_nearby | adults_18_plus`), Meta's own targeting inside the venue radius.
 *
 * Meta's Graph API makes an audience from people's data only through its audience edges (a custom
 * audience, its `/users` upload, a lookalike or a saved audience) or the targeting keys that point at
 * one. This test reads this service's source and fails when any file names one of them, or when a
 * file other than the Graph adapter (meta-ads-graph.ts) calls Meta. boost.test.ts checks every Graph
 * call a run makes the same way. Pure: reads the source, runs without the Encore runtime.
 */

/** Graph's audience edges and the targeting keys that carry an audience made from people's data. */
const AUDIENCE_UPLOAD = [
  /customaudiences/i,
  /custom_audiences/i,
  /saved_audiences/i,
  /lookalike_spec/i,
  /lookalike_audience/i,
  /usersofanyaudience/i,
  /customer_file_source/i,
  /\/users["'`]/,
  /\bpayload\b.*\bschema\b/i,
];

/** The service folder (encore.service.ts and src/), four levels above this __tests__ folder. */
const SERVICE_ROOT = join(__dirname, "../../../..");

/** This service's code (tests aside), every folder of it, by file name. */
function sources(): { file: string; text: string }[] {
  return readdirSync(SERVICE_ROOT, { recursive: true, encoding: "utf8" })
    .filter(
      (f) =>
        f.endsWith(".ts") &&
        !f.endsWith(".test.ts") &&
        !f.split(sep).some((d) => d === "__tests__" || d === "node_modules"),
    )
    .map((f) => ({ file: basename(f), text: readFileSync(join(SERVICE_ROOT, f), "utf8") }));
}

describe("no member list or custom audience is ever uploaded to Meta", () => {
  it("no file of this service names a Graph audience edge or an audience targeting key", () => {
    const found: string[] = [];
    for (const { file, text } of sources())
      for (const pattern of AUDIENCE_UPLOAD)
        if (pattern.test(text)) found.push(`${file}: ${String(pattern)}`);
    expect(found).toEqual([]);
  });

  it("only the Graph adapter talks to Meta (metaFetch), and it builds targeting in one place", () => {
    const callers = sources()
      .filter(({ text }) => /\bmetaFetch\s*\(/.test(text))
      .map(({ file }) => file)
      .sort();
    // meta-ads-config.ts defines it (`export const metaFetch: FetchLike = …`); meta-ads-graph.ts is
    // the one file that calls Meta.
    expect(callers).toEqual(["meta-ads-graph.ts"]);
    const graph = readFileSync(join(__dirname, "../actions/meta-ads-graph.ts"), "utf8");
    const targetingParams = graph.match(/\btargeting:/g) ?? [];
    expect(targetingParams).toHaveLength(1);
    expect(graph).toContain("JSON.stringify(targeting)");
    expect(graph).toMatch(/metaTargeting\(spec\.area, spec\.audience\)/);
    expect(graph).toMatch(
      /if \(!metaTargetingSafe\(targeting\)\) throw new MetaTargetingRefused\(\)/,
    );
  });

  it("a guard pattern catches what it is meant to (so a clean pass means something)", () => {
    const planted = [
      'call("POST", `/${accountId}/customaudiences`, token, {})',
      'call("POST", `/${audienceId}/users`, token, { payload: JSON.stringify({ schema: ["EMAIL_SHA256"] }) })',
      "targeting: { custom_audiences: [{ id }] }",
      "lookalike_spec: JSON.stringify({ origin })",
    ];
    for (const text of planted)
      expect(AUDIENCE_UPLOAD.some((pattern) => pattern.test(text))).toBe(true);
  });
});
