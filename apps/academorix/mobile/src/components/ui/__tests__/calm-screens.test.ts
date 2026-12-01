/*
 * Calm routes never take the poster or the motion pieces (cbc6fc6270:docs/plans/mobile-revamp-map-2026-11-16.md
 * section 6: "Safeguarding, medical, incident and account-deletion screens take no poster and no
 * motion beyond loading and the success tick"). A prop is not enough, so the routes and their
 * component folders are listed here and this test fails if any file in them imports `HeroPoster`,
 * `ToneGlow`, `Rise` or `CountUp`. A plain text scan, no parsing.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { describe, expect, it } from "vitest";

const ROOT = join(__dirname, "..", "..", "..", "..");

/** The calm routes and their component folders, relative to `apps/academorix/mobile`. A folder covers every file below it. */
const CALM_PATHS = [
  "src/app/safety",
  "src/app/medical",
  "src/app/cases",
  "src/app/documents/sign",
  "src/app/account-deletion.tsx",
  "src/app/security",
  "src/app/suspended.tsx",
  "src/app/staff/(incidents)",
  "src/app/staff/(desk)/pickup.tsx",
  // The work phone, the clock and an inspector's visit (ACA-2486): the phone's own Face ID check.
  "src/app/staff/(me)/work-phone.tsx",
  "src/app/staff/(me)/clock.tsx",
  "src/app/staff/(me)/inspector-visit.tsx",
  "components/workforce",
  "components/safety",
  "components/care",
  "components/security",
] as const;

/** The pieces a calm route must not use (file names without extension). */
const BANNED = ["hero-poster", "tone-glow", "rise", "count-up"] as const;

/** Source files only: a test file may name a banned piece to check for it. */
const isSource = (name: string) => /\.(tsx?|jsx?)$/.test(name) && !/\.test\.[tj]sx?$/.test(name);

function filesUnder(path: string): string[] {
  let stat;
  try {
    stat = statSync(path);
  } catch {
    return [];
  }
  if (stat.isFile()) return isSource(path) ? [path] : [];
  return readdirSync(path).flatMap((entry) => filesUnder(join(path, entry)));
}

/**
 * The banned pieces a source text imports, re-exports or requires: any module specifier whose last
 * segment is the piece (`@/src/components/ui/rise`, `./rise`, `../ui/count-up`). `rise-delay` is a
 * different file and is not matched.
 */
function bannedImports(source: string): string[] {
  const specifiers = [
    ...source.matchAll(/\bfrom\s*["']([^"']+)["']/g),
    ...source.matchAll(/\bimport\s*\(\s*["']([^"']+)["']\s*\)/g),
    ...source.matchAll(/\brequire\s*\(\s*["']([^"']+)["']\s*\)/g),
    ...source.matchAll(/^\s*import\s+["']([^"']+)["']/gm),
  ].map((m) => m[1] ?? "");
  return specifiers.filter((spec) => {
    const last =
      spec
        .replace(/\.(tsx?|jsx?)$/, "")
        .split("/")
        .pop() ?? "";
    return (BANNED as readonly string[]).includes(last);
  });
}

describe("calm routes", () => {
  it("the scan catches each banned piece and ignores its neighbours", () => {
    expect(bannedImports(`import { Rise } from "@/src/components/ui/rise";`)).toHaveLength(1);
    expect(bannedImports(`import { CountUp } from "../ui/count-up";`)).toHaveLength(1);
    expect(
      bannedImports(`import { HeroPoster } from "@/src/components/ui/hero-poster";`),
    ).toHaveLength(1);
    expect(bannedImports(`export { ToneGlow } from "./tone-glow";`)).toHaveLength(1);
    expect(bannedImports(`const m = await import("./rise");`)).toHaveLength(1);
    expect(bannedImports(`import { riseDelayMs } from "./rise-delay";`)).toHaveLength(0);
    expect(bannedImports(`import { Screen } from "@/src/components/ui/screen";`)).toHaveLength(0);
  });

  it("the listed paths exist, so a rename cannot empty the check", () => {
    const found = CALM_PATHS.map((p) => filesUnder(join(ROOT, p)).length);
    // The folders that hold files today must still be found.
    expect(found.filter((n) => n > 0).length).toBeGreaterThanOrEqual(8);
  });

  for (const path of CALM_PATHS) {
    it(`${path} imports no poster, tone pool, rise or count-up`, () => {
      const offenders = filesUnder(join(ROOT, path))
        .filter((file) => bannedImports(readFileSync(file, "utf8")).length > 0)
        .map((file) => relative(ROOT, file));
      expect(offenders).toEqual([]);
    });
  }
});
