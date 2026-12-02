import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { reachedFiles } from "../../../scripts/chunk-reach.mjs";

describe("the files of a build that something refers to", () => {
  const texts = new Map([
    ["assets/index-A1.js", 'import"./vendor-B2.js";const r=()=>import("./screen-C3.js")'],
    ["assets/vendor-B2.js", "export const v=1"],
    ["assets/screen-C3.js", 'import"./shared-D4.js"'],
    ["assets/shared-D4.js", "export const s=1"],
    ["assets/fixture-E5.js", 'import"./shared-D4.js";export const f=1'],
    ["assets/worker-F6.js", "export const w=1"],
    ["assets/index-G7.css", ".a{}"],
    ["assets/orphan-H8.css", ".b{}"],
  ]);

  it("keeps what the entry, the page and what they load refer to", () => {
    const reached = reachedFiles(
      texts,
      ["assets/index-A1.js"],
      ['<script src="/assets/index-A1.js"></script><link href="/assets/index-G7.css">'],
    );
    assert.deepEqual([...reached].sort(), [
      "assets/index-A1.js",
      "assets/index-G7.css",
      "assets/screen-C3.js",
      "assets/shared-D4.js",
      "assets/vendor-B2.js",
    ]);
  });

  it("leaves out a chunk that only imports shared code and a style nothing links", () => {
    const reached = reachedFiles(
      texts,
      ["assets/index-A1.js"],
      ['<script src="/assets/index-A1.js">'],
    );
    assert.ok(!reached.has("assets/fixture-E5.js"));
    assert.ok(!reached.has("assets/orphan-H8.css"));
  });

  it("keeps an entry chunk nothing names (a worker the page starts by URL)", () => {
    const reached = reachedFiles(texts, ["assets/index-A1.js", "assets/worker-F6.js"]);
    assert.ok(reached.has("assets/worker-F6.js"));
  });

  it("keeps a file named inside a preload list, the way a dynamic import is wired", () => {
    const withMap = new Map(texts);
    withMap.set("assets/index-A1.js", 'const d=["assets/fixture-E5.js"];import"./vendor-B2.js"');
    assert.ok(reachedFiles(withMap, ["assets/index-A1.js"]).has("assets/fixture-E5.js"));
  });
});
