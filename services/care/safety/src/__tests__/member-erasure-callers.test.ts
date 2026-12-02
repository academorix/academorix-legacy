import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

/*
 * Who may call safety's `memberErasureLinks` (ACA-2020, item 4). The endpoint answers, for any
 * user id, how that user is linked to athletes in every academy: ids only, but it is the key to
 * "whose adult athlete is this". Encore does not tell an endpoint which service called it, so the
 * allow-list is enforced here, in the source: only the account-erased handlers listed below call
 * it, and only safety defines it. A new caller fails this test until it is argued for in the PR
 * and added to the list below, with the reason.
 */
const ROOT = fileURLToPath(new URL("../../../..", import.meta.url));
const ALLOWED = new Set([
  "care/safety/src/modules/read_model/actions/member-erasure.action.ts", // the definition
  "care/medical/src/modules/medical/listeners/member-erasure.listener.ts", // which athlete is the erased user themself
  // ACA-2104 (186565ebac): reports masks an erased adult athlete's own `rpt_athletes` row (name,
  // photo) and needs the same link; it uses ids and ages only, from its account-erased handler.
  "academorix/reports/src/modules/reports/listeners/member-erasure.listener.ts",
]);
/** The callers (everything allowed but the definition): each is an account-erased handler. */
const CALLERS = [...ALLOWED].filter(
  (f) => f !== "care/safety/src/modules/read_model/actions/member-erasure.action.ts",
);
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
  it("only the account-erased handlers read it, and only safety defines it", () => {
    const found = sources(ROOT)
      .filter((f) => /\bmemberErasureLinks\b/.test(readFileSync(f, "utf8")))
      .map((f) => relative(ROOT, f).split("\\").join("/"))
      .sort();
    expect(found).toEqual([...ALLOWED].sort());
  });

  it.each(CALLERS)(
    "%s calls it once, from its account-erased handler, never a request path",
    (f) => {
      const src = readFileSync(join(ROOT, f), "utf8");
      expect(src.match(/memberErasureLinks\(/g)).toHaveLength(1);
      expect(src).toContain("new Subscription(accountErased");
      // No `api(` / `api<` / `api.` call (an import path such as "../actions/api.action" is not one).
      expect(src).not.toMatch(/(?<![\w./-])api\s*[(<.]/);
    },
  );
});
