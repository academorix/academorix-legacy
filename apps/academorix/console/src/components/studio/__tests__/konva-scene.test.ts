import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { Group } from "konva/lib/Group";
import type { Node } from "konva/lib/Node";

import { realisticSurface } from "../pitch/realistic-surface";
import {
  SCENE_EVENTS,
  applyProps,
  clearScene,
  scene,
  syncChildren,
  type SceneChild,
} from "../konva-scene";

/*
 * The board's imperative Konva layer (konva-scene.ts): what react-konva's reconciler used to do,
 * driven by plain descriptions. Konva's core runs without a DOM; Text needs a canvas to measure,
 * so these boards use shapes only.
 */

const NAMESPACE = SCENE_EVENTS.slice(1);

/** A container's children as plain nodes (Konva types them as a union of incompatible shapes). */
const kids = (group: Group): Node[] => group.getChildren();

/** The board's handlers bound on `node` for `event` (Konva's own listeners are not counted). */
function sceneListeners(node: Node, event: string): number {
  return (node.eventListeners[event] ?? []).filter((l) => l.name === NAMESPACE).length;
}

/** Every handler the board left on `node` or under it. */
function leftover(node: Node): number {
  let n = 0;
  for (const list of Object.values(node.eventListeners))
    n += list.filter((l) => l.name === NAMESPACE).length;
  if (node instanceof Group) for (const child of kids(node)) n += leftover(child);
  return n;
}

const tokens = (ids: readonly string[], x = 0): SceneChild[] => [
  ids.map((id, i) => scene.Circle({ key: id, id, radius: 1, x: x + i, y: 0 })),
];

describe("konva scene", () => {
  it("creates the described nodes in order, with their attributes and handlers", () => {
    const root = new Group();
    let pressed = 0;
    syncChildren(root, [
      scene.Rect({ name: "ground", width: 10, height: 5 }),
      scene.Group({ key: "t1", x: 2, y: 3, onMouseDown: () => (pressed += 1) }, [
        scene.Circle({ radius: 1, fill: "#ffffff" }),
      ]),
    ]);
    assert.equal(root.children.length, 2);
    const [ground, token] = kids(root);
    assert.equal(ground?.getClassName(), "Rect");
    assert.equal(ground?.name(), "ground");
    assert.equal(token?.getClassName(), "Group");
    assert.equal(token?.x(), 2);
    // The list key is the scene's, never a Konva attribute.
    assert.equal(token?.getAttr("key"), undefined);
    assert.ok(token instanceof Group);
    assert.equal(token.children.length, 1);
    token.fire("mousedown", { evt: {} });
    assert.equal(pressed, 1);
  });

  it("sets only what changed since the last description, so a dragged node keeps its place", () => {
    const root = new Group();
    const board = (x: number) => [scene.Group({ key: "t1", x, y: 0, draggable: true })];
    syncChildren(root, board(1));
    const token = kids(root)[0];
    assert.ok(token);
    // Konva moves the node during a drag; the board re-renders with the same position.
    token.x(7);
    syncChildren(root, board(1));
    assert.equal(token.x(), 7);
    // The board moves it: the new position is set.
    syncChildren(root, board(3));
    assert.equal(token.x(), 3);
    assert.equal(kids(root)[0], token);
  });

  it("unsets an attribute that is no longer described", () => {
    const root = new Group();
    syncChildren(root, [scene.Circle({ radius: 1, dash: [0.3, 0.2] })]);
    const ring = kids(root)[0];
    assert.deepEqual(ring?.getAttr("dash"), [0.3, 0.2]);
    syncChildren(root, [scene.Circle({ radius: 1 })]);
    assert.equal(ring?.getAttr("dash"), undefined);
  });

  it("re-binds a changed handler without stacking listeners", () => {
    const root = new Group();
    const calls: number[] = [];
    for (let render = 0; render < 5; render += 1)
      syncChildren(root, [scene.Rect({ width: 1, height: 1, onTap: () => calls.push(render) })]);
    const rect = kids(root)[0];
    assert.ok(rect);
    assert.equal(sceneListeners(rect, "tap"), 1);
    rect.fire("tap", { evt: {} });
    assert.deepEqual(calls, [4]);
    // A handler no longer described is removed.
    syncChildren(root, [scene.Rect({ width: 1, height: 1 })]);
    assert.equal(sceneListeners(rect, "tap"), 0);
  });

  it("moves keyed nodes when the list is reordered, and keeps z-order", () => {
    const root = new Group();
    syncChildren(root, tokens(["a", "b", "c"]));
    const [a, b, c] = kids(root);
    syncChildren(root, tokens(["c", "a", "b"]));
    assert.deepEqual(kids(root), [c, a, b]);
    assert.deepEqual(
      kids(root).map((n) => n.id()),
      ["c", "a", "b"],
    );
  });

  it("destroys a removed node and releases its handlers", () => {
    const root = new Group();
    const board = (ids: readonly string[]) => [
      ids.map((id) =>
        scene.Group({ key: id, onDragEnd: () => undefined, onMouseDown: () => undefined }, [
          scene.Circle({ radius: 1, onTap: () => undefined }),
        ]),
      ),
    ];
    syncChildren(root, board(["a", "b"]));
    const gone = kids(root)[1];
    assert.ok(gone);
    assert.equal(leftover(gone), 3);
    syncChildren(root, board(["a"]));
    assert.equal(root.children.length, 1);
    assert.equal(gone.getParent(), null);
    assert.equal(leftover(gone), 0);
  });

  it("re-creates a node whose type changed at the same place", () => {
    const root = new Group();
    syncChildren(root, [scene.Group({ key: "eq" }, [scene.Rect({ width: 1, height: 1 })])]);
    const holder = kids(root)[0];
    assert.ok(holder instanceof Group);
    const before = kids(holder)[0];
    syncChildren(root, [scene.Group({ key: "eq" }, [scene.Circle({ radius: 1 })])]);
    assert.equal(kids(root)[0], holder);
    assert.equal(holder.children.length, 1);
    assert.equal(kids(holder)[0]?.getClassName(), "Circle");
    assert.equal(before?.getParent(), null);
  });

  it("keeps a slot for an absent child, so a conditional ring does not shift its siblings", () => {
    const root = new Group();
    const token = (selected: boolean) => [
      scene.Group({ key: "t" }, [
        selected ? scene.Circle({ radius: 2, name: "ring" }) : null,
        scene.Circle({ radius: 1, name: "body" }),
      ]),
    ];
    syncChildren(root, token(false));
    const group = kids(root)[0];
    assert.ok(group instanceof Group);
    const body = kids(group)[0];
    syncChildren(root, token(true));
    assert.equal(group.children.length, 2);
    assert.equal(kids(group)[1], body);
    assert.equal(kids(group)[0]?.name(), "ring");
  });

  it("skips a description passed again unchanged (the memoised pitch)", () => {
    const root = new Group();
    const pitch = realisticSurface("football-11");
    syncChildren(root, [pitch, scene.Rect({ width: 1, height: 1 })]);
    const ground = kids(root)[0];
    assert.ok(ground instanceof Group);
    assert.equal(ground.name(), "ground");
    const drawn = ground.children.length;
    assert.ok(drawn > 5);
    kids(ground)[0]?.x(99);
    syncChildren(root, [pitch, scene.Rect({ width: 2, height: 1 })]);
    assert.equal(ground.children.length, drawn);
    assert.equal(kids(ground)[0]?.x(), 99);
  });

  it("binds handlers on the stage the same way (attributes untouched)", () => {
    const stageLike = new Group();
    let moves = 0;
    const first = { onMouseMove: () => (moves += 1) };
    applyProps(stageLike, first);
    const second = { onMouseMove: () => (moves += 10) };
    applyProps(stageLike, second, first);
    assert.equal(sceneListeners(stageLike, "mousemove"), 1);
    stageLike.fire("mousemove", { evt: {} });
    assert.equal(moves, 10);
  });

  it("leaves no handler behind on unmount", () => {
    const root = new Group();
    syncChildren(root, [
      tokens(["a", "b"]),
      scene.Group({ key: "x", draggable: true, onDragMove: () => undefined }, [
        scene.Rect({ width: 1, height: 1, onMouseDown: () => undefined }),
      ]),
    ]);
    const created = kids(root);
    assert.ok(leftover(root) > 0);
    clearScene(root);
    assert.equal(root.children.length, 0);
    for (const node of created) {
      assert.equal(leftover(node), 0);
      assert.equal(node.getParent(), null);
    }
    // A new scene in the same container starts from nothing.
    syncChildren(root, tokens(["a"]));
    assert.equal(root.children.length, 1);
  });
});
