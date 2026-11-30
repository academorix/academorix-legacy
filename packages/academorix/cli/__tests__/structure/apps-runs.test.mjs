import assert from "node:assert/strict";
import { test } from "node:test";
import { rewriteSegmentRuns } from "../../src/core/structure/functions/apps-apply.function.mjs";

const same = new Map([
  ["src/functions/edge-request.ts", "src/functions/edge-request.function.ts"],
  ["app/[locale]/layout.tsx", "src/app/[locale]/layout.tsx"],
]);
const cross = new Map([["mobile/app/share.tsx", "mobile/src/app/share.tsx"]]);

test("the tail of a run of string arguments that spells a moved file is written with its new path", () => {
  const a = rewriteSegmentRuns('join(root, "src", "functions", "edge-request.ts")', same, cross);
  assert.equal(a.text, 'join(root, "src", "functions", "edge-request.function.ts")');
  assert.equal(a.count, 1);
  const b = rewriteSegmentRuns(
    "for (const f of [['app', '[locale]', 'layout.tsx']]) read(...f);",
    same,
    cross,
  );
  assert.equal(b.text, "for (const f of [['src', 'app', '[locale]', 'layout.tsx']]) read(...f);");
});

test("another app's file is named with its app folder, from any file", () => {
  const r = rewriteSegmentRuns('read(WEB, "..", "mobile", "app", "share.tsx")', null, cross);
  assert.equal(r.text, 'read(WEB, "..", "mobile", "src", "app", "share.tsx")');
});

test("a run that does not end at a moved file, a single string and a second run change nothing", () => {
  const t = 'join(root, "src", "functions", "other.ts"); read("src/functions/edge-request.ts");';
  assert.equal(rewriteSegmentRuns(t, same, cross).count, 0);
  const done = rewriteSegmentRuns(
    'join("src", "functions", "edge-request.function.ts")',
    same,
    cross,
  );
  assert.equal(done.count, 0);
  // a file of another unit reads only the cross table
  assert.equal(
    rewriteSegmentRuns('join("src", "functions", "edge-request.ts")', null, cross).count,
    0,
  );
});
