import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/*
 * F34 pin: the storage (S3 or the fake, up to 60 s a call) is never talked to inside an open
 * database transaction in the upload and purge modules. The source check finds every call of
 * `completedSize(` and `.remove(` and fails when one sits inside the callback of a `withTenant(`
 * call, the way a later edit would put it back. Read, storage, write: three steps.
 */

const FILES = ["video-upload.ts", "skill-clip.ts"];
const STORAGE_CALLS = [/\.completedSize\(/g, /\bstorage\.remove\(/g];

/** The [start, end) ranges of every `withTenant(` call's argument list (brace and paren matched). */
function withTenantRanges(source: string): [number, number][] {
  const ranges: [number, number][] = [];
  for (const m of source.matchAll(/\bwithTenant\(/g)) {
    const open = m.index! + m[0].length - 1;
    let depth = 0;
    for (let i = open; i < source.length; i++) {
      const c = source[i];
      if (c === "(") depth++;
      else if (c === ")" && --depth === 0) {
        ranges.push([open, i]);
        break;
      }
    }
  }
  return ranges;
}

describe("the storage is never called inside a database transaction", () => {
  for (const file of FILES)
    it(`${file}`, () => {
      const source = readFileSync(join(__dirname, file), "utf8");
      const ranges = withTenantRanges(source);
      expect(ranges.length, "the file opens transactions").toBeGreaterThan(0);
      const inside: string[] = [];
      let calls = 0;
      for (const re of STORAGE_CALLS)
        for (const m of source.matchAll(re)) {
          calls++;
          if (ranges.some(([a, b]) => m.index! > a && m.index! < b))
            inside.push(`${file}:${source.slice(0, m.index).split("\n").length} ${m[0]}`);
        }
      expect(calls, "the file talks to the storage").toBeGreaterThan(0);
      expect(inside).toEqual([]);
    });

  it("the matcher sees a call placed inside a withTenant callback", () => {
    const bad = "await withTenant(orm, a, async (em) => {\n  await storage.remove(k, 1, 1);\n});";
    const range = withTenantRanges(bad)[0];
    const at = bad.indexOf("storage.remove(");
    expect(range && at > range[0] && at < range[1]).toBe(true);
  });
});
