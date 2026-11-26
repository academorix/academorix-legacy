import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

/*
 * Who may call safety's `memberErasureLinks` (ACA-2020, item 4). The endpoint answers, for any
 * user id, how that user is linked to athletes in every academy: ids only, but it is the key to
 * "whose adult athlete is this". Encore does not tell an endpoint which service called it, so the
 * allow-list is enforced here, in the source: only medical's erasure handler calls it, and only
 * safety defines it. A new caller fails this test until it is argued for in the PR and added to
 * the list below, with the reason.
 */
const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const ALLOWED = new Set([
  "care/safety/member-erasure.ts", // the definition
  "care/medical/member-erasure.ts", // the one caller: which athlete is the erased user themself
]);
const SKIP_DIRS = new Set(["node_modules", "encore.gen", ".encore", "dist", ".turbo"]);

function sources(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) {
      if (!SKIP_DIRS.has(e.name)) sources(join(dir, e.name), out);
    } else if (/\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)) out.push(join(dir, e.name));
  }
  return out;
}

describe("memberErasureLinks callers", () => {
  it("only medical's erasure handler reads it, and only safety defines it", () => {
    const found = sources(ROOT)
      .filter((f) => /\bmemberErasureLinks\b/.test(readFileSync(f, "utf8")))
      .map((f) => relative(ROOT, f).split("\\").join("/"))
      .sort();
    expect(found).toEqual([...ALLOWED].sort());
  });

  it("the one caller is the account-erased handler, never a request path", () => {
    const medical = readFileSync(join(ROOT, "care/medical/member-erasure.ts"), "utf8");
    expect(medical.match(/memberErasureLinks\(/g)).toHaveLength(1);
    expect(medical).toContain("new Subscription(accountErased");
  });
});
