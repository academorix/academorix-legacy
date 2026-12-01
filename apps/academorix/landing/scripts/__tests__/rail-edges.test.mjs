/*
 * Behaviour pin for the rail's arrows (src/components/land/kit/rail-client.tsx). The row's ends decide
 * which arrow is off. It used to be set on the DOM nodes (`prev.disabled = atStart`,
 * `next.disabled = atEnd`); with library buttons the flag is `isDisabled`, driven by state, so a
 * disabled arrow works again once the row moves. The old sequence is replayed against the new one.
 */
import assert from "node:assert/strict";
import test from "node:test";

const { nextEdges, RAIL_START } = await import(
  new URL("../../src/components/land/kit/rail-edges.ts", import.meta.url).href
);

// each step is what the end observer reports: [atStart, atEnd]
const STEPS = [
  [true, false],
  [true, false],
  [false, false],
  [false, true],
  [false, false],
  [true, false],
  [true, true],
  [false, true],
];

test("state-driven arrows match the old imperative flags at every step", () => {
  const old = { prev: true, next: false }; // initial: prev disabled, next enabled
  let edges = RAIL_START;
  assert.deepEqual({ prev: edges.start, next: edges.end }, old);
  for (const [atStart, atEnd] of STEPS) {
    old.prev = atStart;
    old.next = atEnd;
    edges = nextEdges(edges, atStart, atEnd);
    assert.deepEqual({ prev: edges.start, next: edges.end }, old);
  }
});

test("a disabled arrow is enabled again after the row moves", () => {
  let edges = nextEdges(RAIL_START, true, false);
  assert.equal(edges.start, true);
  edges = nextEdges(edges, false, false);
  assert.equal(edges.start, false);
});

test("an unchanged report keeps the same object (no re-render)", () => {
  const edges = nextEdges(RAIL_START, true, false);
  assert.equal(edges, RAIL_START);
});
