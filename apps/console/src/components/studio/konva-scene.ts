import "konva/lib/Core";
import { Container } from "konva/lib/Container";
import { Group, type GroupConfig } from "konva/lib/Group";
import type { KonvaEventObject, Node, NodeConfig } from "konva/lib/Node";
import { Arc, type ArcConfig } from "konva/lib/shapes/Arc";
import { Arrow, type ArrowConfig } from "konva/lib/shapes/Arrow";
import { Circle, type CircleConfig } from "konva/lib/shapes/Circle";
import { Ellipse, type EllipseConfig } from "konva/lib/shapes/Ellipse";
import { Label, Tag, type LabelConfig, type TagConfig } from "konva/lib/shapes/Label";
import { Line, type LineConfig } from "konva/lib/shapes/Line";
import { Path, type PathConfig } from "konva/lib/shapes/Path";
import { Rect, type RectConfig } from "konva/lib/shapes/Rect";
import { RegularPolygon, type RegularPolygonConfig } from "konva/lib/shapes/RegularPolygon";
import { Text, type TextConfig } from "konva/lib/shapes/Text";

/*
 * The Studio board's scene, driven imperatively (budget audit A2, 28 Nov 2026). The canvas used to
 * go through react-konva, whose React reconciler alone was about 37 KiB gzip of the board editor.
 * Now board-canvas.tsx builds a plain description of what to draw on every render (`scene.Rect`,
 * `scene.Group` ...) and `syncChildren` brings the Konva nodes in line with it, the way react-konva
 * did:
 *
 *   create    a new key (or a key whose type changed) makes the node, sets its attributes, then
 *             binds its handlers, and adds it to the container
 *   update    only what changed since the last description is set (not what the node holds
 *             now: a node Konva is dragging keeps its position until the board says otherwise);
 *             an attribute no longer described is unset; a handler that changed is re-bound
 *   destroy   a key no longer described releases its handlers (and its children's) and is
 *             destroyed
 *   order     children are kept in description order (z-order)
 *
 * Keys follow React's rules: a child's slot, and inside a list its `key` (else its index), so a
 * reordered list moves nodes instead of re-creating them. A description object passed again
 * unchanged (memoised, like the realistic pitch) is skipped with its whole subtree. Only the
 * shapes the board draws exist here (konva core plus eleven shapes, no filters).
 */

/** The namespace every handler is bound under, so release never touches Konva's own listeners. */
export const SCENE_EVENTS = ".studio-scene";

export type SceneHandler<E> = (e: KonvaEventObject<E>) => void;

/** The Konva events the board listens to. */
export interface SceneHandlers {
  onMouseDown?: SceneHandler<MouseEvent>;
  onMouseMove?: SceneHandler<MouseEvent>;
  onMouseUp?: SceneHandler<MouseEvent>;
  onMouseLeave?: SceneHandler<MouseEvent>;
  onContextMenu?: SceneHandler<MouseEvent>;
  onTouchStart?: SceneHandler<TouchEvent>;
  onTouchMove?: SceneHandler<TouchEvent>;
  onTouchEnd?: SceneHandler<TouchEvent>;
  onTap?: SceneHandler<MouseEvent | TouchEvent>;
  onWheel?: SceneHandler<WheelEvent>;
  onDragStart?: SceneHandler<DragEvent>;
  onDragMove?: SceneHandler<DragEvent>;
  onDragEnd?: SceneHandler<DragEvent>;
  onTransformEnd?: SceneHandler<Event>;
}

const HANDLERS: readonly (readonly [keyof SceneHandlers, string])[] = [
  ["onMouseDown", "mousedown"],
  ["onMouseMove", "mousemove"],
  ["onMouseUp", "mouseup"],
  ["onMouseLeave", "mouseleave"],
  ["onContextMenu", "contextmenu"],
  ["onTouchStart", "touchstart"],
  ["onTouchMove", "touchmove"],
  ["onTouchEnd", "touchend"],
  ["onTap", "tap"],
  ["onWheel", "wheel"],
  ["onDragStart", "dragstart"],
  ["onDragMove", "dragmove"],
  ["onDragEnd", "dragend"],
  ["onTransformEnd", "transformend"],
];

const HANDLER_PROPS: ReadonlySet<string> = new Set(HANDLERS.map(([prop]) => prop));

/** A list item's identity, as React's `key`. Never set on the node. */
interface Keyed {
  key?: string | number;
}

export type SceneProps = NodeConfig & SceneHandlers & Keyed;

export type SceneType =
  | "Group"
  | "Label"
  | "Tag"
  | "Rect"
  | "Circle"
  | "Ellipse"
  | "Line"
  | "Arrow"
  | "Arc"
  | "Path"
  | "RegularPolygon"
  | "Text";

export interface SceneNode {
  type: SceneType;
  props: SceneProps;
  children?: SceneChild[];
}

/** What a container holds: nodes, nothing (`null` / `false`, a slot kept like React's), or lists. */
export type SceneChild = SceneNode | null | false | undefined | SceneChild[];

type Props<C> = C & SceneHandlers & Keyed;

/** Typed builders: each checks its shape's own attributes, as the JSX did. */
export const scene = {
  Group: (props: Props<GroupConfig>, children: SceneChild[] = []): SceneNode => ({
    type: "Group",
    props,
    children,
  }),
  Label: (props: Props<LabelConfig>, children: SceneChild[] = []): SceneNode => ({
    type: "Label",
    props,
    children,
  }),
  Tag: (props: Props<TagConfig>): SceneNode => ({ type: "Tag", props }),
  Rect: (props: Props<RectConfig>): SceneNode => ({ type: "Rect", props }),
  Circle: (props: Props<CircleConfig>): SceneNode => ({ type: "Circle", props }),
  Ellipse: (props: Props<EllipseConfig>): SceneNode => ({ type: "Ellipse", props }),
  Line: (props: Props<LineConfig>): SceneNode => ({ type: "Line", props }),
  Arrow: (props: Props<ArrowConfig>): SceneNode => ({ type: "Arrow", props }),
  Arc: (props: Props<ArcConfig>): SceneNode => ({ type: "Arc", props }),
  Path: (props: Props<PathConfig>): SceneNode => ({ type: "Path", props }),
  RegularPolygon: (props: Props<RegularPolygonConfig>): SceneNode => ({
    type: "RegularPolygon",
    props,
  }),
  Text: (props: Props<TextConfig>): SceneNode => ({ type: "Text", props }),
};

const MAKE: Record<SceneType, () => Node> = {
  Group: () => new Group(),
  Label: () => new Label(),
  Tag: () => new Tag(),
  Rect: () => new Rect(),
  Circle: () => new Circle(),
  Ellipse: () => new Ellipse(),
  Line: () => new Line(),
  Arrow: () => new Arrow(),
  Arc: () => new Arc(),
  Path: () => new Path(),
  RegularPolygon: () => new RegularPolygon(),
  Text: () => new Text(),
};

const NO_PROPS: SceneProps = {};

/**
 * Set what changed between two descriptions of one node: attributes first, then handlers (setting
 * `draggable` adds Konva's own listeners, which the board's must follow).
 */
export function applyProps(node: Node, props: SceneProps, previous: SceneProps = NO_PROPS): void {
  const changed: NodeConfig = {};
  let dirty = false;
  for (const key of Object.keys(previous)) {
    if (key === "key" || HANDLER_PROPS.has(key) || Object.hasOwn(props, key)) continue;
    changed[key] = undefined;
    dirty = true;
  }
  for (const [key, value] of Object.entries(props)) {
    if (key === "key" || HANDLER_PROPS.has(key) || value === previous[key]) continue;
    changed[key] = value;
    dirty = true;
  }
  if (dirty) node.setAttrs(changed);
  for (const [prop, event] of HANDLERS) {
    const handler = props[prop];
    if (handler === previous[prop]) continue;
    node.off(event + SCENE_EVENTS);
    if (handler) node.on(event + SCENE_EVENTS, handler);
  }
}

interface Mounted {
  node: Node;
  desc: SceneNode;
}

const mounted = new WeakMap<Node, Map<string, Mounted>>();

function flatten(children: readonly SceneChild[], out: [string, SceneNode][]): void {
  children.forEach((child, slot) => {
    if (Array.isArray(child)) flattenList(child, `${slot}.`, out);
    else if (child) out.push([`${slot}:${child.props.key ?? ""}`, child]);
  });
}

function flattenList(items: readonly SceneChild[], prefix: string, out: [string, SceneNode][]) {
  items.forEach((item, index) => {
    if (Array.isArray(item)) flattenList(item, `${prefix}${index}.`, out);
    else if (item) out.push([`${prefix}${item.props.key ?? `#${index}`}`, item]);
  });
}

/** Release the board's handlers on `node` and everything under it. */
function release(node: Node): void {
  node.off(SCENE_EVENTS);
  if (node instanceof Container) for (const child of node.getChildren()) release(child);
  mounted.delete(node);
}

/** Bring `container`'s children in line with `children` (see the file comment). */
export function syncChildren(container: Container, children: readonly SceneChild[]): void {
  const previous = mounted.get(container) ?? new Map<string, Mounted>();
  const next = new Map<string, Mounted>();
  const order: Node[] = [];
  const described: [string, SceneNode][] = [];
  flatten(children, described);
  for (const [describedKey, desc] of described) {
    // A repeated key (React warns) still gets its own node instead of losing the first one.
    let key = describedKey;
    while (next.has(key)) key += "'";
    const was = previous.get(key);
    let node: Node;
    if (was && was.desc.type === desc.type) {
      previous.delete(key);
      node = was.node;
      if (was.desc !== desc) {
        applyProps(node, desc.props, was.desc.props);
        if (node instanceof Container) syncChildren(node, desc.children ?? []);
      }
    } else {
      node = MAKE[desc.type]();
      applyProps(node, desc.props);
      container.add(node);
      if (node instanceof Container) syncChildren(node, desc.children ?? []);
    }
    next.set(key, { node, desc });
    order.push(node);
  }
  for (const gone of previous.values()) {
    release(gone.node);
    gone.node.destroy();
  }
  order.forEach((node, index) => {
    if (container.children[index] !== node) node.setZIndex(index);
  });
  mounted.set(container, next);
}

/** Destroy everything the scene put in `container` and release its handlers (unmount). */
export function clearScene(container: Container): void {
  for (const child of container.getChildren()) release(child);
  mounted.delete(container);
  container.destroyChildren();
}
