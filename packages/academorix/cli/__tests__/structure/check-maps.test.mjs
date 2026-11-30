// Academorix file contract:
// Purpose: proves the map check calls a map ready only when it is reviewed and valid, and names the reason otherwise.
// Boundary: builds a throwaway repository under the OS temp directory; never reads a real service.
// Runtime: node
// Governing contract: apps/docs/src/internal/standards/member-standard-2026-11.md (section 5, rule 3)
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { checkMap } from "../../src/core/scripts/structure/check-maps.script.mjs";

const repo = mkdtempSync(join(tmpdir(), "check-maps-"));
after(() => rmSync(repo, { recursive: true, force: true }));
const put = (rel, text) => {
  mkdirSync(dirname(join(repo, rel)), { recursive: true });
  writeFileSync(join(repo, rel), text);
};
put("services/care/demo/encore.service.ts", "export default {};\n");
put("services/care/demo/rules.ts", "export const r = 1;\n");
put("services/lib/uses.ts", 'import { r } from "../care/demo/rules";\nexport const u = r;\n');

const write = (map) => {
  const file = join(
    repo,
    "apps/academorix/docs/src/internal/standards/member-standard-maps/care-demo.json",
  );
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(map));
  return file;
};
const GOOD = {
  reviewed: { by: "x" },
  modules: [{ name: "demo" }],
  moves: [{ from: "rules.ts", to: "src/modules/demo/functions/rules.function.ts" }],
  keep: ["encore.service.ts"],
};

test("a reviewed, valid map is ready", () => {
  const r = checkMap({ repo, file: write(GOOD) });
  assert.equal(r.ready, true);
  assert.equal(r.moved, 1);
});

test("an unreviewed map is not ready", () => {
  const r = checkMap({ repo, file: write({ ...GOOD, reviewed: null }) });
  assert.equal(r.ready, false);
  assert.deepEqual(r.problems, ["not reviewed"]);
});

test("a map that no longer covers the files on disk is refused with the file named", () => {
  put("services/care/demo/new-file.ts", "export {};\n");
  const r = checkMap({ repo, file: write(GOOD) });
  assert.equal(r.ready, false);
  assert.match(r.problems.join(), /unmapped file: new-file\.ts/);
});

test("a stub nobody needs is reported", () => {
  rmSync(join(repo, "services/care/demo/new-file.ts"));
  const r = checkMap({ repo, file: write({ ...GOOD, stubs: ["rules.ts"] }) });
  assert.match(r.problems.join(), /stubs listed but no reader needs one/);
});

test("a map marked applied is history: ready, never refused, even when its files are gone", () => {
  rmSync(join(repo, "services/care/demo/rules.ts"));
  const r = checkMap({ repo, file: write({ ...GOOD, applied: { on: "2026-11-17" } }) });
  assert.equal(r.ready, true);
  assert.equal(r.applied, true);
  const stale = checkMap({ repo, file: write(GOOD) });
  assert.equal(stale.ready, false); // the same map without the mark is refused: its source is gone
});

test("a valid map nobody reviewed is a draft, not an error", () => {
  put("services/care/demo/rules.ts", "export const r = 1;\n");
  const r = checkMap({ repo, file: write({ ...GOOD, reviewed: null }) });
  assert.equal(r.draft, true);
  assert.equal(r.ready, false);
});

test("an app map is checked against its own unit, not services/<file name>", () => {
  put("apps/demo/lib/copy.ts", "export const c = 1;\n");
  put("apps/demo/app/page.tsx", 'import { c } from "@/lib/copy";\nexport default () => c;\n');
  const file = join(
    repo,
    "apps/academorix/docs/src/internal/standards/member-standard-maps/apps-demo.json",
  );
  writeFileSync(
    file,
    JSON.stringify({
      unit: "apps/demo",
      reviewed: { by: "x" },
      aliases: [{ prefix: "@/", root: "." }],
      modules: [{ name: "site" }],
      moves: [{ from: "lib/copy.ts", to: "src/modules/site/functions/copy.function.ts" }],
      keepPatterns: ["app/**"],
    }),
  );
  const r = checkMap({ repo, file });
  assert.equal(r.service, "apps/demo");
  assert.deepEqual(r.problems, []);
  assert.equal(r.ready, true);
  assert.equal(r.filesEdited, 2); // the moved file gains a header; the page's alias import is rewritten
});
