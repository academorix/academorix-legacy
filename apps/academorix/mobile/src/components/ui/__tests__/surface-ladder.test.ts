/**
 * Source-level guard for the surface ladder (owner rule of 19 Nov, SURFACE-LADDER.md): a chosen
 * or "mine" row is an accent tint, never the grey `surface-secondary`; a table sits inside a
 * surface (one edge, no shadow).
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("../../../..", import.meta.url));

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "node_modules" ? [] : sources(path);
    return path.endsWith(".tsx") ? [path] : [];
  });
}

const files = [
  ...sources(join(root, "src", "app")),
  ...sources(join(root, "src", "components")),
].map((path) => ({
  path: path.slice(root.length),
  text: readFileSync(path, "utf8"),
}));

describe("surface ladder on the phone", () => {
  it("a chosen / current / mine / ours state is never the grey surface-secondary", () => {
    const grey =
      /\b(?:on|current|selected|p\.mine|r\.ours|mine)\s*\?\s*[`"][^`"]*bg-surface-secondary|\$\{(?:on|p\.mine|r\.ours)\s*\?\s*[`"][^`"]*bg-surface-secondary/;
    const offenders = files.filter((f) => grey.test(f.text)).map((f) => f.path);
    expect(offenders).toEqual([]);
  });

  it("the standings table sits in one surface with one edge and no shadow", () => {
    const page = files.find((f) => f.path.includes("competition/table/"));
    expect(page?.text).toMatch(
      /<View className="overflow-hidden rounded-md border border-border bg-surface">\s*<Table /,
    );
    expect(page?.text).not.toContain("shadow");
  });
});
