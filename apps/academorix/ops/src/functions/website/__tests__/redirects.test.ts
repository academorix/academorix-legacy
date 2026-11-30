import assert from "node:assert/strict";
import { test } from "node:test";

import type { WebsiteRedirectLiveCheck } from "@academorix/api";

import {
  canSaveRedirect,
  checkLook,
  importFileProblem,
  liveLines,
  loopText,
  redirectsCsv,
  redirectsQuery,
} from "../redirects.function.ts";

const live = (over: Partial<WebsiteRedirectLiveCheck> = {}): WebsiteRedirectLiveCheck => ({
  valid: true,
  invalid: [],
  blocked: false,
  loop: false,
  loopPath: [],
  chain: false,
  hops: 1,
  finalTarget: null,
  suggestedTo: null,
  targetPublished: true,
  duplicateOf: null,
  closesLoopWith: null,
  ...over,
});

test("redirectsQuery sends only what is set", () => {
  assert.deepEqual(redirectsQuery("all", "", null), { limit: 25 });
  assert.deepEqual(redirectsQuery("problems", " /old ", "25"), {
    filter: "problems",
    q: "/old",
    limit: 25,
    cursor: "25",
  });
});

test("only a loop is an error; a chain or an unpublished target warns", () => {
  assert.equal(checkLook("clean").tone, "success");
  assert.equal(checkLook("chain").tone, "warning");
  assert.equal(checkLook("target_not_published").tone, "warning");
  assert.equal(checkLook("loop").tone, "danger");
});

test("the live check blocks a loop and a repeat, and only warns on a chain", () => {
  const lines = liveLines(live({ loop: true, blocked: true, chain: true, hops: 2 }));
  assert.equal(lines.find((l) => l.id === "loop")?.level, "block");
  assert.equal(lines.find((l) => l.id === "chain")?.level, "warn");
  const ok = liveLines(live());
  assert.ok(ok.every((l) => l.level === "ok"));
  const dup = liveLines(live({ duplicateOf: { id: "r1", from: "/a", to: "/b" }, blocked: true }));
  assert.equal(dup.find((l) => l.id === "duplicate")?.level, "block");
});

test("save needs both paths and a check the server does not block", () => {
  assert.equal(canSaveRedirect("/a", "/b", live()), true);
  assert.equal(canSaveRedirect("/a", "", live()), false);
  assert.equal(canSaveRedirect("/a", "/b", undefined), false);
  assert.equal(canSaveRedirect("/a", "/b", live({ blocked: true })), false);
});

test("a loop reads as a circle of paths", () => {
  assert.equal(loopText(["/a", "/b", "/a"]), "/a → /b → /a");
});

test("export quotes cells that need it and starts with a header", () => {
  const csv = redirectsCsv([
    { from: "/a", to: "/b,c", kind: "permanent" },
    { from: "/d", to: "/e", kind: "temporary" },
  ]);
  assert.equal(csv, 'from,to,type\n/a,"/b,c",permanent\n/d,/e,temporary');
});

test("an import file that is too big or not text is refused", () => {
  assert.equal(importFileProblem({ size: 10, name: "a.csv" }), null);
  assert.equal(importFileProblem({ size: 10, name: "a.pdf" }), "type");
  assert.equal(importFileProblem({ size: 10 ** 7, name: "a.csv" }), "big");
});
