// node --test packages/academorix/cli/__tests__/structure/tidy.test.mjs  (pnpm academorix test structure)
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  deadLinkFindings,
  emptyPlaceholderFindings,
  leftOverFindings,
  relativeLinks,
  unreferencedScriptFindings,
} from "../../src/core/scripts/structure/tidy.script.mjs";

test("left-over names: backups, editor files and copies are found, real files are not", () => {
  const files = [
    "a/tasks.md.bak",
    "a/x.orig",
    "b/.DS_Store",
    "c/logo 2.png",
    "c/logo copy.png",
    "c/report-old.md",
    "c/photo(1).jpg",
    "c/old-plan.md",
    "c/gold.md",
    "src/index.ts",
  ];
  assert.deepEqual(
    leftOverFindings(files).map((f) => f.path),
    [
      "a/tasks.md.bak",
      "a/x.orig",
      "b/.DS_Store",
      "c/logo 2.png",
      "c/logo copy.png",
      "c/report-old.md",
      "c/photo(1).jpg",
    ],
  );
});

test("an empty .gitkeep is flagged only when its folder holds other tracked files", () => {
  const files = ["a/.gitkeep", "a/real.ts", "b/.gitkeep", "c/.gitkeep", "c/other.ts"];
  const size = (p) => (p === "c/.gitkeep" ? 4 : 0);
  assert.deepEqual(
    emptyPlaceholderFindings(files, size).map((f) => f.path),
    ["a/.gitkeep"],
  );
});

test("links: relative targets only, anchors stripped, code and fences skipped", () => {
  const text = [
    "[a](./one.md) [b](https://x.test/y) [c](#top) [d](two.md#part) [e](mailto:x@y.z)",
    "`[not](code.md)`",
    "```",
    "[fenced](nope.md)",
    "```",
    "[f](../up/three.md?x=1)",
  ].join("\n");
  assert.deepEqual(relativeLinks(text), [
    { target: "./one.md", line: 1 },
    { target: "two.md", line: 1 },
    { target: "../up/three.md", line: 6 },
  ]);
});

test("dead links are resolved against the file's folder and the tracked set", () => {
  const tracked = new Set(["docs/one.md", "docs/sub", "docs/up/three.md"]);
  const exists = (p) => tracked.has(p);
  const text = "[a](one.md) [b](sub/) [c](missing.md) [d](../up/three.md)";
  const found = deadLinkFindings("docs/x/page.md", text, exists);
  assert.deepEqual(
    found.map((f) => f.message),
    [
      "The link to one.md points at nothing tracked.",
      "The link to sub/ points at nothing tracked.",
      "The link to missing.md points at nothing tracked.",
    ],
  );
  // 'docs/x/page.md' links are relative to docs/x, so one.md and sub/ are missing there; '../up' resolves to docs/up.
  assert.equal(deadLinkFindings("docs/page.md", "[a](one.md) [b](sub/)", exists).length, 0);
  assert.ok(
    found.every(
      (f) => f.rule === "dead-markdown-link" && f.severity === "warn" && f.blocking === false,
    ),
  );
});

test("a script nothing mentions is reported; its own test and a mention clear it", () => {
  const files = [
    "tools/scripts/used.mjs",
    "tools/scripts/used.test.mjs",
    "tools/scripts/lonely.mjs",
    "tools/scripts/lonely.test.mjs",
    "tools/ci/run.mjs",
  ];
  const corpus = [
    {
      path: "package.json",
      text: '"x": "node tools/scripts/used.mjs", "run": "node tools/ci/run.mjs"',
    },
    { path: "tools/scripts/lonely.test.mjs", text: 'import "./lonely.mjs"' },
  ];
  assert.deepEqual(
    unreferencedScriptFindings(files, corpus).map((f) => f.path),
    ["tools/scripts/lonely.mjs"],
  );
});
