#!/usr/bin/env node
/*
 * Sign-out forgets the academy's brand: every stored theme and the active pointer are removed
 * (the light / dark preference stays), the inline academy variables and the theme hash leave
 * :root, and the Academorix baseline is applied again. Also the storage `clearAll` it rests on.
 */
import "../../../tools/scripts/ts-resolve.mjs";

import assert from "node:assert/strict";
import { test } from "node:test";

const { createThemeStorage, MANAGED_VARS } =
  await import("../../../packages/figentra/theming/src/web/index.ts");
const { resetAcademyBrand } = await import("../src/lib/theme-reset.ts");

function memoryStore(seed) {
  const m = new Map(Object.entries(seed));
  return {
    m,
    kv: {
      getItem: (k) => m.get(k) ?? null,
      setItem: (k, v) => void m.set(k, v),
      removeItem: (k) => void m.delete(k),
      key: (i) => [...m.keys()][i] ?? null,
      get length() {
        return m.size;
      },
    },
  };
}

function fakeRoot() {
  const style = new Map();
  const attrs = new Map();
  const classes = new Set(["light"]);
  return {
    style: {
      setProperty: (n, v) => void style.set(n, v),
      removeProperty: (n) => style.delete(n),
      fontSize: "",
      colorScheme: "",
    },
    classList: {
      add: (...c) => c.forEach((x) => classes.add(x)),
      remove: (...c) => c.forEach((x) => classes.delete(x)),
      contains: (c) => classes.has(c),
    },
    setAttribute: (n, v) => void attrs.set(n, v),
    removeAttribute: (n) => void attrs.delete(n),
    _style: style,
    _attrs: attrs,
    _classes: classes,
  };
}

test("clears every academy's stored theme and the pointer, keeps the mode preference", () => {
  const { m, kv } = memoryStore({
    "academorix.theme.active": "ten_a",
    "academorix.theme.ten_a": "{}",
    "academorix.theme.ten_b": "{}",
    "academorix.console.theme": "dark",
    "academorix.appearance": "{}",
  });
  const root = fakeRoot();
  resetAcademyBrand(createThemeStorage("academorix", kv), root);
  assert.deepEqual([...m.keys()].sort(), ["academorix.appearance", "academorix.console.theme"]);
});

test("removes the inline academy variables and the hash, and re-applies the baseline mode", () => {
  const { kv } = memoryStore({});
  const root = fakeRoot();
  for (const n of MANAGED_VARS) root.style.setProperty(n, "gold");
  root.setAttribute("data-theme-hash", "academy-hash");
  resetAcademyBrand(createThemeStorage("academorix", kv), root);
  assert.equal(root._style.size, 0);
  assert.equal(root._attrs.has("data-theme-hash"), false);
  assert.equal(root._classes.has("light"), true);
});
