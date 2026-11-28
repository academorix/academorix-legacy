import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

import * as shared from "./checklist";
import * as fixtureEntry from "./fixture/index";
import * as root from "./index";
import * as demo from "./fixture/demo-proofs";

/*
 * Lead fix O3: a demo-grade proof (a device signature anyone can write, a keyless handshake or place code) is
 * never reachable from a shared entry or from a server. It lives in `fixture/demo-proofs.ts`, behind the one
 * subpath `@academorix/oversight-api/demo-proofs`.
 */

const DEMO = ["demoAssertionOf", "handshakeCodeOf", "handshakeCodeMatches"] as const;
const here = import.meta.dirname;
const repo = join(here, "../../../..");

function sources(dir: string, keep: (file: string) => boolean): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "dist" || name.startsWith(".")) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...sources(path, keep));
    else if (/\.(ts|tsx|mjs)$/.test(name) && keep(path)) out.push(path);
  }
  return out;
}

describe("demo-grade proofs", () => {
  it("exist in the demo module", () => {
    for (const name of DEMO)
      expect(typeof (demo as Record<string, unknown>)[name]).toBe("function");
  });

  it("are exported by no shared entry: not the shared rules, not the root, not the fixture's own entry", () => {
    for (const entry of [shared, root, fixtureEntry])
      for (const name of DEMO) expect(Object.keys(entry)).not.toContain(name);
  });

  it("are defined nowhere in the shared rules folder", () => {
    const files = [
      ...sources(join(here, "checklist"), (f) => !/\.test\./.test(f)),
      ...sources(join(here, "enforcement"), (f) => !/\.test\./.test(f)),
    ];
    expect(files.length).toBeGreaterThan(3);
    for (const file of files) {
      const text = readFileSync(file, "utf8");
      for (const name of DEMO)
        expect(text, `${relative(here, file)} must not define ${name}`).not.toMatch(
          new RegExp(`(export )?(const|function) ${name}\\b`),
        );
    }
  });

  it("have one subpath, and it points into the fixture folder", () => {
    const pkg = JSON.parse(readFileSync(join(here, "../package.json"), "utf8")) as {
      exports: Record<string, { "academorix-source"?: string }>;
    };
    expect(pkg.exports["./demo-proofs"]?.["academorix-source"]).toBe(
      "./src/fixture/demo-proofs.ts",
    );
    for (const key of [".", "./checklist", "./enforcement", "./privacy", "./approvals", "./react"])
      expect(pkg.exports[key]?.["academorix-source"]).not.toMatch(/demo-proofs/);
  });

  it("are imported by no service", () => {
    const offenders = sources(join(repo, "services"), () => true)
      .filter((file) => /oversight-api\/(demo-proofs|fixture)/.test(readFileSync(file, "utf8")))
      .map((file) => relative(repo, file));
    expect(offenders).toEqual([]);
  });

  it("are imported in the app only by the demo's own file (src/demo/device-proofs.ts) and by tests", () => {
    const allowed = new Set(["src/demo/device-proofs.ts"]);
    const app = join(repo, "apps/oversight");
    const files = sources(join(app, "src"), (f) => !/\.test\./.test(f));
    expect(files.length).toBeGreaterThan(100);
    const offenders = files
      .filter((file) => /oversight-api\/demo-proofs/.test(readFileSync(file, "utf8")))
      .map((file) => relative(app, file))
      .filter((rel) => !allowed.has(rel));
    expect(offenders).toEqual([]);
  });
});
