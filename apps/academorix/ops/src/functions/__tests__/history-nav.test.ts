import assert from "node:assert/strict";
import { test } from "node:test";

import {
  backEntry,
  canBack,
  canForward,
  emptyTrack,
  entryPath,
  forwardEntry,
  historyIndex,
  historyShortcut,
  visit,
} from "../history-nav.ts";

test("react-router's position is read from history.state, anything else is 0", () => {
  assert.equal(historyIndex({ idx: 3, key: "x" }), 3);
  assert.equal(historyIndex(null), 0);
  assert.equal(historyIndex(undefined), 0);
  assert.equal(historyIndex("3"), 0);
  assert.equal(historyIndex({ idx: "3" }), 0);
  assert.equal(historyIndex({ idx: -1 }), 0);
  assert.equal(historyIndex({ idx: 1.5 }), 0);
  assert.equal(historyIndex({}), 0);
});

test("the first page has no Back and no Forward", () => {
  const t = visit(emptyTrack, { idx: 0, entry: "/", action: "POP" });
  assert.equal(canBack(t), false);
  assert.equal(canForward(t), false);
  assert.equal(backEntry(t), null);
  assert.equal(forwardEntry(t), null);
});

test("pushing pages enables Back to the page before; going back enables Forward", () => {
  let t = visit(emptyTrack, { idx: 0, entry: "/", action: "POP" });
  t = visit(t, { idx: 1, entry: "/tenants", action: "PUSH" });
  t = visit(t, { idx: 2, entry: "/tenants/a1", action: "PUSH" });
  assert.equal(backEntry(t), "/tenants");
  assert.equal(canForward(t), false);
  t = visit(t, { idx: 1, entry: "/tenants", action: "POP" });
  assert.equal(backEntry(t), "/");
  assert.equal(forwardEntry(t), "/tenants/a1");
});

test("a push after going back forgets the pages ahead", () => {
  let t = visit(emptyTrack, { idx: 0, entry: "/", action: "POP" });
  t = visit(t, { idx: 1, entry: "/tenants", action: "PUSH" });
  t = visit(t, { idx: 2, entry: "/support", action: "PUSH" });
  t = visit(t, { idx: 1, entry: "/tenants", action: "POP" });
  t = visit(t, { idx: 2, entry: "/leads", action: "PUSH" });
  assert.equal(canForward(t), false);
  assert.deepEqual(t.entries, ["/", "/tenants", "/leads"]);
});

test("a replace keeps the pages ahead and rewrites the current one", () => {
  let t = visit(emptyTrack, { idx: 0, entry: "/", action: "POP" });
  t = visit(t, { idx: 1, entry: "/tenants", action: "PUSH" });
  t = visit(t, { idx: 0, entry: "/", action: "POP" });
  t = visit(t, { idx: 0, entry: "/?x=1", action: "REPLACE" });
  assert.equal(forwardEntry(t), "/tenants");
  assert.equal(t.entries[0], "/?x=1");
});

test("after a reload the earlier pages exist but are unknown, so Back is on and unnamed", () => {
  const t = visit(emptyTrack, { idx: 4, entry: "/support", action: "POP" });
  assert.equal(canBack(t), true);
  assert.equal(backEntry(t), null);
});

test("the path of an entry drops its search and hash", () => {
  assert.equal(entryPath("/tenants/a1?tab=members"), "/tenants/a1");
  assert.equal(entryPath("/tenants#x"), "/tenants");
  assert.equal(entryPath("/"), "/");
});

test("⌘[ and ⌘] (or Ctrl) are the history keys; other modifiers are not", () => {
  const key = (
    k: string,
    mods: Partial<Record<"metaKey" | "ctrlKey" | "altKey" | "shiftKey", boolean>>,
  ) =>
    historyShortcut({
      key: k,
      metaKey: false,
      ctrlKey: false,
      altKey: false,
      shiftKey: false,
      ...mods,
    });
  assert.equal(key("[", { metaKey: true }), "back");
  assert.equal(key("]", { ctrlKey: true }), "forward");
  assert.equal(key("[", {}), null);
  assert.equal(key("[", { metaKey: true, shiftKey: true }), null);
  assert.equal(key("[", { metaKey: true, altKey: true }), null);
  assert.equal(key("[", { metaKey: true, ctrlKey: true }), null);
  assert.equal(key("k", { metaKey: true }), null);
});
