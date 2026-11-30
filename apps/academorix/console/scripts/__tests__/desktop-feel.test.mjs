#!/usr/bin/env node
/* Desktop shell feel: the rules behind the context menu, dragging and pinch-zoom. */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  allowsSystemMenu,
  blocksDrag,
  isEditable,
  isPinchZoom,
  mouseHistoryDirection,
} from "../../src/functions/desktop-feel-model.function.ts";

const el = (tagName, over = {}) => ({ tagName, ...over });

test("the system menu is for fields and selected text only", () => {
  assert.ok(allowsSystemMenu(el("INPUT", { type: "text" }), false));
  assert.ok(allowsSystemMenu(el("INPUT", { type: "" }), false));
  assert.ok(allowsSystemMenu(el("TEXTAREA"), false));
  assert.ok(allowsSystemMenu(el("DIV", { isContentEditable: true }), false));
  assert.ok(allowsSystemMenu(el("P"), true), "selected text can be copied");
  for (const chrome of [
    el("BUTTON"),
    el("NAV"),
    el("A"),
    el("TH"),
    el("DIV"),
    el("INPUT", { type: "checkbox" }),
    el("INPUT", { type: "file" }),
  ])
    assert.ok(!allowsSystemMenu(chrome, false), chrome.tagName);
});

test("only typing fields count as editable", () => {
  assert.ok(isEditable(el("input", { type: "EMAIL" })));
  assert.ok(!isEditable(el("INPUT", { type: "range" })));
  assert.ok(!isEditable(el("SELECT")));
});

test("images and links are not dragged out; real drag handles are", () => {
  assert.ok(blocksDrag(el("IMG")));
  assert.ok(blocksDrag(el("A")));
  assert.ok(!blocksDrag(el("IMG", { draggable: true })));
  assert.ok(!blocksDrag(el("DIV")));
});

test("pinch-zoom is a wheel with Ctrl; the menu's zoom keys are not", () => {
  assert.ok(isPinchZoom({ ctrlKey: true }));
  assert.ok(!isPinchZoom({ ctrlKey: false }));
  assert.ok(!isPinchZoom({ ctrlKey: true, metaKey: true }));
});

test("the mouse side buttons step through history; the others do nothing", () => {
  assert.equal(mouseHistoryDirection(3), "back");
  assert.equal(mouseHistoryDirection(4), "forward");
  for (const b of [0, 1, 2, 5]) assert.equal(mouseHistoryDirection(b), null, String(b));
});
