/**
 * The announcement bar never shows on the page its own link points at (owner, 2026-11-16: the
 * founding bar is hidden on /founding, /ar/founding and /ru/founding), and still shows elsewhere.
 * Run: `pnpm --filter @academorix/landing test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const { linkPath, linksToPage, pageOf } =
  await import("../../src/components/land/shell/announcement-path.ts");

test("the page path drops the language prefix and the trailing slash", () => {
  assert.equal(pageOf("/founding"), "/founding");
  assert.equal(pageOf("/ar/founding"), "/founding");
  assert.equal(pageOf("/ru/founding/"), "/founding");
  assert.equal(pageOf("/ar"), "/");
  assert.equal(pageOf(null), "/");
});

test("a link path is read from a site address, never from an external one", () => {
  assert.equal(linkPath("/ar/founding?x=1#top"), "/founding");
  assert.equal(linkPath("https://example.com/founding"), null);
  assert.equal(linkPath("//example.com/founding"), null);
});

test("no bar on the page its link targets, in any language", () => {
  for (const [path, href] of [
    ["/founding", "/founding"],
    ["/founding", "/ar/founding"],
    ["/founding", "/ru/founding/"],
    ["/founding", "/founding#places"],
  ])
    assert.equal(linksToPage(path, href), true, `${path} vs ${href}`);
});

test("the bar stays on every other page", () => {
  for (const path of ["/", "/pricing", "/sports", "/founding/terms"])
    assert.equal(linksToPage(path, "/ar/founding"), false, path);
  assert.equal(linksToPage("/founding", "https://example.com/founding"), false);
});
