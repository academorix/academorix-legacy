#!/usr/bin/env node
/* #17: the invite token (a bearer secret) never sits in localStorage. */
import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";

import { forgetInvite, pendingInvite, rememberInvite } from "../src/lib/invite-flow.ts";

function memoryStorage() {
  const m = new Map<string, string>();
  return {
    get length() {
      return m.size;
    },
    clear: () => m.clear(),
    getItem: (k) => m.get(k) ?? null,
    key: (i) => [...m.keys()][i] ?? null,
    removeItem: (k) => void m.delete(k),
    setItem: (k, v) => void m.set(k, String(v)),
  };
}

const KEY = "academorix.console.invite";
const g = globalThis;

describe("invite flow storage (#17)", () => {
  beforeEach(() => {
    g.localStorage = memoryStorage();
    g.sessionStorage = memoryStorage();
  });

  it("keeps the token in sessionStorage only, never localStorage", () => {
    g.localStorage.setItem(KEY, "ten_old.legacytoken");
    rememberInvite("ten_1.abcdefghijk");
    assert.equal(g.localStorage.getItem(KEY), null);
    assert.equal(g.sessionStorage.getItem(KEY), "ten_1.abcdefghijk");
    assert.equal(pendingInvite(), "ten_1.abcdefghijk");
  });

  it("forgets it from both stores", () => {
    rememberInvite("ten_1.abcdefghijk");
    g.localStorage.setItem(KEY, "ten_old.legacytoken");
    forgetInvite();
    assert.equal(pendingInvite(), null);
    assert.equal(g.localStorage.getItem(KEY), null);
  });

  it("ignores malformed tokens", () => {
    rememberInvite("<script>");
    assert.equal(pendingInvite(), null);
  });
});
