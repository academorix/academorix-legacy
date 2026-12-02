import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

/*
 * The states of the shared pressable (apps/academorix/docs/src/internal/standards/ui.md "Every interactive element has every state"):
 * rest, hover, pressed, focus visible, selected, disabled, loading. The component sets the attributes
 * React Aria does not (`data-selected`, a pending spinner) and `styles.css` keys every look on them, so this
 * reads both files as text and fails when a look loses a state. It is a guard on the source, not a browser
 * look: the rendered states are seen in the final pass.
 */

const css = readFileSync(new URL("../../styles/styles.css", import.meta.url), "utf8");
const source = readFileSync(
  new URL("../../components/pressable/pressable.tsx", import.meta.url),
  "utf8",
);

/**
 * The text of the rule that starts at `head`, up to the next look's head. The look rules are the LAST
 * occurrence (an earlier one is the table-cell variant); the base is the FIRST (a later `.phone-tabbar`
 * rule ends in the same words).
 */
function ruleFrom(head: string, until: string, first = false): string {
  const at = first ? css.indexOf(head) : css.lastIndexOf(head);
  assert.ok(at >= 0, `styles.css has no rule "${head}"`);
  const end = css.indexOf(until, at + head.length);
  return css.slice(at, end === -1 ? undefined : end);
}

const BASE = ".pressable.pressable.pressable {";
const TEXT = ".pressable.pressable.pressable.pressable--text {";
const ACTION = ".pressable.pressable.pressable.pressable--action {";
const CARD = ".pressable.pressable.pressable.pressable--card {";

const has = (rule: string, attribute: string, what: string) =>
  assert.ok(rule.includes(`[data-${attribute}="true"]`), what);

test("every look the component offers has its own rule in the stylesheet", () => {
  const looks = [...source.matchAll(/^\s*\| "([a-z]+)";?$/gm)].map((m) => m[1]!);
  assert.deepEqual(looks, ["bare", "text", "action", "card"]);
  for (const look of looks.filter((l) => l !== "bare"))
    assert.ok(css.includes(`.pressable--${look}`), `no rule for the "${look}" look`);
});

test("the base carries focus visible, disabled and loading for every look", () => {
  const base = ruleFrom(BASE, TEXT, true);
  has(base, "focus-visible", "the base has no focus-visible ring");
  has(base, "disabled", "the base has no disabled state");
  has(base, "pending", "the base has no loading state");
  assert.match(base, /outline/, "the focus ring is an outline");
});

test("text, action and card each have hover and pressed", () => {
  const rules: [string, string][] = [
    ["text", ruleFrom(TEXT, ACTION)],
    ["action", ruleFrom(ACTION, CARD)],
    ["card", ruleFrom(CARD, "\n  }\n")],
  ];
  for (const [name, rule] of rules) {
    has(rule, "hovered", `${name} has no hover`);
    has(rule, "pressed", `${name} has no pressed`);
  }
});

test("what can be chosen has a selected look that is not the hover look", () => {
  for (const [name, rule] of [
    ["text", ruleFrom(TEXT, ACTION)],
    ["card", ruleFrom(CARD, "\n  }\n")],
  ] as const)
    has(rule, "selected", `${name} has no selected look`);
  // A selected card under the pointer is its own state, not the hover one.
  const card = ruleFrom(CARD, "\n  }\n");
  assert.ok(
    card.includes('[data-selected="true"][data-hovered="true"]'),
    "a selected card has no state of its own under the pointer",
  );
});

test("an action link says focus the way it says hover, and a card scales only when motion is allowed", () => {
  has(ruleFrom(ACTION, CARD), "focus-visible", "the action link has no focus look");
  const card = ruleFrom(CARD, "\n  }\n");
  assert.ok(
    card.includes("prefers-reduced-motion: no-preference"),
    "the card scales under reduced motion",
  );
  assert.ok(card.includes("--press-scale"), "the card's press scale is not a token");
});

test("the component sets what React Aria does not, and passes disabled, loading and hover through", () => {
  assert.match(source, /data-selected=\{isSelected \? "true" : undefined\}/);
  assert.match(source, /isDisabled=\{isDisabled\}/);
  assert.match(source, /isPending=\{isPending\}/);
  assert.match(source, /onHoverChange=\{onHoverChange\}/);
  assert.match(source, /onFocusChange=\{onFocusChange\}/);
  // A button that is chosen is a pressed toggle for assistive technology; a link is the current page.
  assert.match(source, /aria-pressed=/);
  assert.match(source, /aria-current=\{isSelected \? "page" : undefined\}/);
  // The spinner replaces nothing: the content stays, so the size does not change.
  assert.match(source, /pressable__spinner/);
});
