/*
 * The rules of a list read a cursor page at a time (ACA-1292): the rows of the pages loaded, the
 * foot's state, when the next page is asked for by itself, the list's key and the selection note.
 * Moved with the rules from apps/oversight/oversight/src/functions/__tests__/cursor-list.test.ts.
 */
import { assert, test } from "vitest";

import {
  AUTO_LOAD_PAGES,
  footState,
  inServerOrder,
  listKeyOf,
  selectionNote,
  shouldAutoLoad,
  skeletonRows,
  snapshotOf,
  type PageOf,
} from "../cursor-list";

const row = (id: string) => ({ id });
const page = (ids: string[], total: number, nextCursor?: string): PageOf<{ id: string }> => ({
  items: ids.map(row),
  total,
  nextCursor,
});
const id = (r: { id: string }) => r.id;

test("nothing loaded is no rows, no total and nothing more to ask", () => {
  assert.deepEqual(snapshotOf(undefined, id), {
    rows: [],
    total: undefined,
    pages: 0,
    hasMore: false,
  });
  assert.deepEqual(snapshotOf([], id), { rows: [], total: undefined, pages: 0, hasMore: false });
});

test("pages append in the server's order and the total is the last page's", () => {
  const snap = snapshotOf([page(["a", "b"], 5, "c1"), page(["c", "d"], 5, "c2")], id);
  assert.deepEqual(snap.rows.map(id), ["a", "b", "c", "d"]);
  assert.strictEqual(snap.total, 5);
  assert.strictEqual(snap.pages, 2);
  assert.strictEqual(snap.hasMore, true);
});

test("a row that came twice is kept once, where it first stood", () => {
  const snap = snapshotOf(
    [page(["a", "b"], 4, "c1"), page(["b", "c"], 4, "c2"), page(["d"], 4)],
    id,
  );
  assert.deepEqual(snap.rows.map(id), ["a", "b", "c", "d"]);
  assert.strictEqual(snap.total, 4);
});

test("the end of the list is a last page with no cursor", () => {
  const snap = snapshotOf([page(["a"], 1)], id);
  assert.strictEqual(snap.hasMore, false);
  assert.strictEqual(
    footState({ hasMore: snap.hasMore, fetchingNext: false, nextFailed: false }),
    "end",
  );
});

test("the foot: more, loading, a failed following page, the end", () => {
  assert.strictEqual(footState({ hasMore: true, fetchingNext: false, nextFailed: false }), "more");
  assert.strictEqual(
    footState({ hasMore: true, fetchingNext: true, nextFailed: false }),
    "loading",
  );
  // Loading wins over an old failure: the retry is under way.
  assert.strictEqual(footState({ hasMore: true, fetchingNext: true, nextFailed: true }), "loading");
  assert.strictEqual(footState({ hasMore: true, fetchingNext: false, nextFailed: true }), "error");
  assert.strictEqual(footState({ hasMore: false, fetchingNext: false, nextFailed: false }), "end");
});

test("an error on page two keeps page one's rows and offers the retry", () => {
  // react-query keeps `data.pages` when a following page fails: the snapshot is page one's.
  const snap = snapshotOf([page(["a", "b"], 40, "c1")], id);
  assert.deepEqual(snap.rows.map(id), ["a", "b"]);
  assert.strictEqual(snap.hasMore, true);
  assert.strictEqual(
    footState({ hasMore: snap.hasMore, fetchingNext: false, nextFailed: true }),
    "error",
  );
});

test("the next page is asked for by itself only from the 'more' state, in view, a few pages deep", () => {
  assert.strictEqual(shouldAutoLoad({ foot: "more", inView: true, pages: 1 }), true);
  assert.strictEqual(shouldAutoLoad({ foot: "more", inView: false, pages: 1 }), false);
  assert.strictEqual(shouldAutoLoad({ foot: "loading", inView: true, pages: 1 }), false);
  // A failed page waits for the person; the end has nothing to ask.
  assert.strictEqual(shouldAutoLoad({ foot: "error", inView: true, pages: 1 }), false);
  assert.strictEqual(shouldAutoLoad({ foot: "end", inView: true, pages: 1 }), false);
  assert.strictEqual(shouldAutoLoad({ foot: "more", inView: true, pages: AUTO_LOAD_PAGES }), false);
  assert.strictEqual(
    shouldAutoLoad({ foot: "more", inView: true, pages: AUTO_LOAD_PAGES - 1 }),
    true,
  );
});

test("a changed filter, sort, search or page size is another list; a cursor is not part of it", () => {
  const base = { tab: "open", q: "ace", limit: 20 };
  assert.strictEqual(listKeyOf(base), listKeyOf({ ...base }));
  assert.strictEqual(listKeyOf(base), listKeyOf({ limit: 20, q: "ace", tab: "open" }));
  assert.strictEqual(listKeyOf(base), listKeyOf({ ...base, cursor: "c1.abc" }));
  assert.strictEqual(listKeyOf(base), listKeyOf({ ...base, scope: undefined }));
  for (const changed of [
    { ...base, tab: "closed" },
    { ...base, q: "acf" },
    { ...base, limit: 50 },
    { ...base, sort: "name" },
    { ...base, order: "desc" },
    { ...base, scope: "off_1" },
  ])
    assert.notStrictEqual(listKeyOf(base), listKeyOf(changed));
});

test("selection of loaded rows says so when more match than are loaded", () => {
  assert.deepEqual(selectionNote({ loaded: 20, total: 214, ticked: 20 }), {
    allLoaded: true,
    partial: true,
  });
  assert.deepEqual(selectionNote({ loaded: 20, total: 20, ticked: 20 }), {
    allLoaded: true,
    partial: false,
  });
  assert.deepEqual(selectionNote({ loaded: 20, total: 214, ticked: 3 }), {
    allLoaded: false,
    partial: false,
  });
  assert.deepEqual(selectionNote({ loaded: 0, total: 0, ticked: 0 }), {
    allLoaded: false,
    partial: false,
  });
  assert.deepEqual(selectionNote({ loaded: 5, total: undefined, ticked: 5 }), {
    allLoaded: true,
    partial: false,
  });
});

test("the chosen rows come in the server's order, the ones from an earlier view last", () => {
  const loaded = ["a", "b", "c", "d"].map(row);
  const chosen = new Map([
    ["z", row("z")],
    ["c", row("c")],
    ["a", row("a")],
  ]);
  assert.deepEqual(inServerOrder(chosen, loaded, id).map(id), ["a", "c", "z"]);
  assert.deepEqual(inServerOrder(new Map(), loaded, id), []);
});

test("a denser list draws more skeleton rows", () => {
  assert.ok(skeletonRows("compact") > skeletonRows("comfortable"));
  assert.ok(skeletonRows("dense") > skeletonRows("compact"));
});
