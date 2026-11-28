import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

/*
 * Oversight tripwire (CTO ruling a, 28 Nov 2026). A record that names a person opens only after a
 * fresh single sign-on confirmation (board AuthRealmStates F), and the server is what refuses:
 * lib/step-up.ts `requireFreshSsoStepUp`. The Oversight service (`services/oversight`) is not on
 * this base yet, so no endpoint can call it today. This test PASSES while `services/oversight` is
 * absent, and FAILS as soon as it exists and any of its named-record endpoints does not call
 * `requireFreshSsoStepUp`.
 *
 * How it finds the named-record paths: the Oversight contract is the source of truth. Its route
 * table (packages/academorix/oversight-api/src/http/routes.ts, `OVERSIGHT_ROUTES`) gives every
 * method a block `<method>: { verb, path, …, stepUp, …, service }`. Every block with
 * `stepUp: "named_record"` and `service: "oversight"` is a named-record path (today
 * `getRequestView`, `openRequestView`, `openEvidenceDocument`, `openAcademyDocument` and the one
 * before them). The test reads those blocks as text (no import, so it needs no package build), then
 * looks through every `.ts` file under services/oversight (tests and generated files left out) for
 * an Encore endpoint declaring that exact `path: "<route path>"`. The file that declares it must
 * call `requireFreshSsoStepUp(` itself. When services/oversight exists but declares none of the
 * named-record paths, the test fails too: either the paths changed shape (update this test) or the
 * endpoints are not built yet (then they are built without the guard by definition of done).
 */

const repo = path.resolve(import.meta.dirname, "../..");
const ROUTES = path.join(repo, "packages/academorix/oversight-api/src/http/routes.ts");
const SERVICE = path.join(repo, "services/oversight");

/** The named-record routes of the Oversight contract: method and path. */
function namedRecordRoutes(routesSource: string): { method: string; path: string }[] {
  const out: { method: string; path: string }[] = [];
  // One block per method: `  name: {` at two spaces, up to the next such line.
  const starts = [...routesSource.matchAll(/^ {2}([A-Za-z][A-Za-z0-9]*): \{$/gm)];
  starts.forEach((m, i) => {
    const from = m.index ?? 0;
    const to = starts[i + 1]?.index ?? routesSource.length;
    const block = routesSource.slice(from, to);
    const route = /\n {4}path: "([^"]+)"/.exec(block)?.[1];
    if (
      route &&
      /\n {4}stepUp: "named_record"/.test(block) &&
      /\n {4}service: "oversight"/.test(block)
    )
      out.push({ method: m[1] ?? "", path: route });
  });
  return out;
}

/** Every service source file under `dir` (tests and generated files left out). */
function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "encore.gen") continue;
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) out.push(...sourceFiles(full));
    else if (name.endsWith(".ts") && !name.endsWith(".test.ts") && !name.endsWith(".d.ts"))
      out.push(full);
  }
  return out;
}

/** The named-record paths a service declares, and whether each declaring file calls the guard. */
function unguardedNamedRecordPaths(
  routes: readonly { method: string; path: string }[],
  files: readonly { file: string; source: string }[],
): { found: string[]; unguarded: string[] } {
  const found: string[] = [];
  const unguarded: string[] = [];
  for (const r of routes)
    for (const f of files)
      if (f.source.includes(`path: "${r.path}"`)) {
        found.push(r.path);
        if (!/\brequireFreshSsoStepUp\s*\(/.test(f.source)) unguarded.push(`${r.path} (${f.file})`);
      }
  return { found, unguarded };
}

describe("Oversight tripwire: named records call requireFreshSsoStepUp", () => {
  const routes = namedRecordRoutes(readFileSync(ROUTES, "utf8"));

  it("reads the named-record paths from the Oversight contract", () => {
    expect(routes.map((r) => r.method)).toEqual(
      expect.arrayContaining([
        "getRequestView",
        "openRequestView",
        "openEvidenceDocument",
        "openAcademyDocument",
      ]),
    );
    for (const r of routes) expect(r.path.startsWith("/oversight/")).toBe(true);
  });

  it("passes while services/oversight is absent; once it exists, every named-record path is guarded", () => {
    if (!existsSync(SERVICE)) return;
    const files = sourceFiles(SERVICE).map((file) => ({
      file: path.relative(repo, file),
      source: readFileSync(file, "utf8"),
    }));
    const { found, unguarded } = unguardedNamedRecordPaths(routes, files);
    expect(
      found.length,
      "services/oversight declares none of the named-record paths",
    ).toBeGreaterThan(0);
    expect(unguarded).toEqual([]);
  });

  it("the detector itself: a declaring file without the guard is caught, one with it is not", () => {
    const r = [{ method: "getRequestView", path: "/oversight/requests/:requestId/view" }];
    const bare = `export const v = api({ method: "GET", path: "/oversight/requests/:requestId/view" }, f);`;
    const guarded = `${bare}\nrequireFreshSsoStepUp(a);`;
    expect(unguardedNamedRecordPaths(r, [{ file: "a.ts", source: bare }]).unguarded).toHaveLength(
      1,
    );
    expect(unguardedNamedRecordPaths(r, [{ file: "b.ts", source: guarded }])).toEqual({
      found: ["/oversight/requests/:requestId/view"],
      unguarded: [],
    });
    expect(unguardedNamedRecordPaths(r, [{ file: "c.ts", source: "nothing here" }]).found).toEqual(
      [],
    );
  });
});
