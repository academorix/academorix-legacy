#!/usr/bin/env node
/*
 * Sign-out forgets the academy's brand: every stored theme and the active pointer are removed
 * (the light / dark preference stays), the inline academy variables and the theme hash leave
 * :root, and the Academorix baseline is applied again. Also the storage `clearAll` it rests on.
 */
import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

import assert from "node:assert/strict";
import { test } from "node:test";

const { createThemeStorage, MANAGED_VARS } =
  await import("../../../../../packages/figentra/theming/src/core/web/index.ts");
const { resetAcademyBrand, mayStoreBrand, onAuthHost } =
  await import("../../src/functions/theme-reset.function.ts");
const { readFileSync } = await import("node:fs");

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

test("clearAll without key enumeration still drops the active academy's record", () => {
  const m = new Map([
    ["academorix.theme.active", "ten_a"],
    ["academorix.theme.ten_a", "{}"],
    ["academorix.console.theme", "light"],
  ]);
  const kv = {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
  };
  createThemeStorage("academorix", kv).clearAll();
  assert.deepEqual([...m.keys()], ["academorix.console.theme"]);
});

test("the sign-in host never stores an academy's brand; console and workspace hosts do", () => {
  const base = {
    tenantId: "ten_a",
    preview: false,
    apex: "academorix.com",
    ownsPointer: false,
    active: null,
  };
  assert.equal(mayStoreBrand({ ...base, host: "auth.academorix.com" }), false);
  assert.equal(mayStoreBrand({ ...base, host: "console.academorix.com" }), true);
  assert.equal(mayStoreBrand({ ...base, host: "elite.academorix.com" }), true);
  assert.equal(onAuthHost("AUTH.academorix.com", "academorix.com"), true);
  assert.equal(onAuthHost("auth.academorix.com", ""), false);
});

test("no store for a preview, after reset (no tenant), or after another tab cleared the pointer", () => {
  const base = {
    tenantId: "ten_a",
    preview: false,
    host: "console.academorix.com",
    apex: "academorix.com",
    ownsPointer: true,
    active: "ten_a",
  };
  assert.equal(mayStoreBrand(base), true);
  assert.equal(mayStoreBrand({ ...base, preview: true }), false);
  assert.equal(mayStoreBrand({ ...base, tenantId: null }), false);
  assert.equal(mayStoreBrand({ ...base, active: null }), false);
});

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");

test("the provider drops the tenant id on a brand reset, so a mode toggle cannot re-store it", () => {
  const code = read("../../src/components/theme/theme.tsx");
  const on = code.slice(
    code.indexOf("const on = (e: Event)"),
    code.indexOf("BRAND_RESET_EVENT, on)"),
  );
  assert.match(on, /setTenantId\(null\)/);
});

test("session call sites reset the brand: sign-out, expiry, signed-out cold start, sign-in", () => {
  const code = read("../../src/components/console-session/console-session.tsx");
  assert.match(code, /setEnded\("signed_out"\);\s*clearAcademyBrand\(\)/);
  assert.match(code, /setEnded\("expired"\);[\s\S]*?clearAcademyBrand\(\)/);
  // A signed-out cold start also clears the search recents (follow-up 34), so it is a block.
  assert.match(
    code,
    /if \(state === "signed_out"\) \{[\s\S]*?clearAcademyBrand\(\{ keepLive: false \}\);[\s\S]*?clearRecents\(\);[\s\S]*?\}/,
  );
  assert.match(code, /clearAcademyBrand\(\{ keepLive: true \}\)/);
});

test("the venue editor's browser data ends with an explicit sign-out and when another person signs in, never at expiry", () => {
  const code = read("../../src/components/console-session/console-session.tsx");
  // explicit sign-out: cleared
  assert.match(
    code,
    /setEnded\("signed_out"\);\s*clearAcademyBrand\(\);[\s\S]*?await forgetVenueLocalData\(\);\s*clear\(\);/,
  );
  // ...and the sign-out WAITS for it (F38): the clearing returns a promise that never rejects
  assert.match(code, /const forgetVenueLocalData = \(\): Promise<void> =>/);
  assert.match(code, /const forgetVenueLocalData = [\s\S]*?\.catch\(\(\) => undefined\);/);
  // a person signing in: whatever belongs to anybody else goes, this person's own stays (ACA-3091:
  // the person is the `me` read, or the session's user when an invited official has no academy yet)
  assert.match(
    code,
    /forgetOthersVenueLocalData\(\s*landing\.kind === "enter" \? landing\.me\.user\.id : outcome\.session\.userId,?\s*\)/,
  );
  assert.match(code, /m\.purgeOthersLocalStores\(PRODUCT_LOCAL_STORES\.venue, userId\)/);
  // expiry (the gate's effect): the tracing picture goes (the sensitive item), the unsaved drafts stay: the only copy
  const expiry = code.slice(
    code.indexOf("rememberExpiredEmail(lastEmail)"),
    code.indexOf("clear(end.serverSignOut)", code.indexOf('setEnded("expired")')),
  );
  assert.match(expiry, /forgetVenueUnderlays\(\);\s*setEnded\("expired"\)/);
  assert.doesNotMatch(expiry, /forgetVenueLocalData|forgetOthersVenueLocalData/);
  assert.match(code, /m\.purgeOthersUnderlays\(PRODUCT_LOCAL_STORES\.venue, null\)/);
  // the underlay purge touches the picture store only: the drafts stay (the console imports no Venue code, ADR 0079)
  const underlays = code.slice(code.indexOf("const forgetVenueUnderlays"));
  assert.doesNotMatch(
    underlays.slice(0, underlays.indexOf("};")),
    /purgeOthersDrafts|purgeOthersLocalStores/,
  );
  const cold = code.slice(
    code.indexOf('if (state === "signed_out") {'),
    code.indexOf("setSignedIn(state"),
  );
  assert.match(cold, /clearAcademyBrand\(\{ keepLive: false \}\)/);
  assert.doesNotMatch(cold, /forgetVenueLocalData|forgetOthersVenueLocalData/);
  // the full clear is called once: at the explicit sign-out
  assert.equal((code.match(/forgetVenueLocalData\(\)/g) ?? []).length, 1);
});

test("the venue editor no longer clears its data on a brand reset (which also fires at expiry)", () => {
  const code = read("../../../venue/src/components/editor/local-data.ts");
  assert.doesNotMatch(code, /BRAND_RESET_EVENT|clearVenueLocalData\(\)/);
  assert.match(code, /purgeOthersLocalData\(userId\)/);
});

test("the console gate drops a stored brand that is not the session's academy", () => {
  const code = read("../../src/app/root.tsx");
  assert.match(code, /stored && stored !== activeTenant\) clearAcademyBrand\(\)/);
});
