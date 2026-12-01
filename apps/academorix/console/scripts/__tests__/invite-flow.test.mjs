#!/usr/bin/env node
/*
 * #17 + ACA-2144: the invite link is read once. Its code (or an older email's token) leaves the
 * address bar at boot, lives in memory only, never in storage, the history or `?next=`; this tab
 * keeps a flag only.
 */
import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";

import {
  captureInviteLink,
  dropHeldInvite,
  forgetInvite,
  heldInvite,
  INVITE_PATH,
  inviteFromLocation,
  pendingInvite,
  rememberInvite,
} from "../../src/functions/invite-flow.function.ts";
import { safeNext } from "../../src/functions/safe-next.function.ts";

function memoryStorage() {
  const m = new Map();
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
const TOKEN = "ten_fakefakefakefakefakefakefa.fake-invite-token-1234567890";
const g = globalThis;

function bootAt(href) {
  const url = new URL(href);
  const w = {
    location: { pathname: url.pathname, search: url.search },
    replaced: [],
    history: {
      replaceState(_state, _unused, to) {
        w.replaced.push(to);
        const next = new URL(to, url.origin);
        w.location = { pathname: next.pathname, search: next.search };
      },
    },
  };
  const took = captureInviteLink(w);
  return { w, took };
}

describe("invite link, read once (ACA-2144)", () => {
  beforeEach(() => {
    g.localStorage = memoryStorage();
    g.sessionStorage = memoryStorage();
    forgetInvite();
  });

  it("finds the code in /i/<code> and an older email's token, nothing else", () => {
    assert.deepEqual(inviteFromLocation("/i/K7QM-4XPA", ""), { code: "K7QM-4XPA" });
    assert.deepEqual(inviteFromLocation("/i/k7qm4xpa/", ""), { code: "k7qm4xpa" });
    assert.deepEqual(inviteFromLocation("/invite/accept", `?token=${TOKEN}`), { token: TOKEN });
    assert.equal(inviteFromLocation("/invite/accept", ""), null);
    assert.equal(inviteFromLocation("/invite/accept", "?token=<script>"), null);
    assert.equal(inviteFromLocation("/teams", `?token=${TOKEN}`), null);
    assert.equal(inviteFromLocation("/i/", ""), null);
    // ACA-2952: the emailed form, the code (or an older token) in the fragment.
    assert.deepEqual(inviteFromLocation("/invite/accept", "", "#code=K7QM-4XPA"), {
      code: "K7QM-4XPA",
    });
    assert.deepEqual(inviteFromLocation("/invite/accept", "", `#token=${TOKEN}`), { token: TOKEN });
    assert.equal(inviteFromLocation("/invite/accept", "", "#code=<x>"), null);
    assert.equal(inviteFromLocation("/teams", "", "#code=K7QM-4XPA"), null);
  });

  it("the fragment form leaves the address the same way (ACA-2952)", () => {
    const url = new URL("https://console.academorix.com/invite/accept#code=K7QM-4XPA");
    const w = {
      location: { pathname: url.pathname, search: url.search, hash: url.hash },
      replaced: [],
      history: { replaceState: (_s, _u, to) => void w.replaced.push(to) },
    };
    assert.equal(captureInviteLink(w), true);
    assert.deepEqual(w.replaced, [INVITE_PATH]);
    assert.deepEqual(heldInvite(), { code: "K7QM-4XPA" });
  });

  it("after load the address has no code: it is replaced, held in memory, and only a flag is stored", () => {
    const { w, took } = bootAt("https://console.academorix.com/i/K7QM-4XPA");
    assert.equal(took, true);
    assert.deepEqual(w.replaced, [INVITE_PATH]);
    assert.equal(w.location.pathname, "/invite/accept");
    assert.equal(w.location.search, "");
    assert.deepEqual(heldInvite(), { code: "K7QM-4XPA" });
    assert.equal(g.sessionStorage.getItem(KEY), "1");
    assert.equal(g.localStorage.getItem(KEY), null);
    const stored = [...Array(g.sessionStorage.length).keys()].map((i) =>
      g.sessionStorage.getItem(g.sessionStorage.key(i)),
    );
    assert.ok(!JSON.stringify(stored).includes("K7QM"));
  });

  it("an older link's token leaves the address the same way", () => {
    const { w } = bootAt(`https://console.academorix.com/invite/accept?token=${TOKEN}#x`);
    assert.equal(w.location.search, "");
    assert.deepEqual(w.replaced, [INVITE_PATH]);
    assert.deepEqual(heldInvite(), { token: TOKEN });
    assert.ok(!JSON.stringify(w.replaced).includes(TOKEN));
  });

  it("any other page is left alone, and a token stored by an older build is dropped", () => {
    g.sessionStorage.setItem(KEY, TOKEN);
    g.localStorage.setItem(KEY, TOKEN);
    const { w, took } = bootAt("https://console.academorix.com/teams?tab=1");
    assert.equal(took, false);
    assert.deepEqual(w.replaced, []);
    assert.equal(g.sessionStorage.getItem(KEY), null);
    assert.equal(g.localStorage.getItem(KEY), null);
    assert.equal(heldInvite(), null);
  });

  it("the flag carries no secret, and forgetting clears memory and storage", () => {
    rememberInvite();
    assert.equal(pendingInvite(), true);
    bootAt("https://console.academorix.com/i/K7QM-4XPA");
    dropHeldInvite();
    assert.equal(heldInvite(), null);
    assert.equal(pendingInvite(), true);
    forgetInvite();
    assert.equal(pendingInvite(), false);
    assert.equal(g.sessionStorage.getItem(KEY), null);
  });

  it("?next never carries the invite: the bare page passes, a token is refused", () => {
    assert.equal(safeNext("/invite/accept"), "/invite/accept");
    assert.equal(safeNext(`/invite/accept?token=${TOKEN}`), "/");
    assert.equal(safeNext("/i/K7QM-4XPA"), "/");
    assert.equal(safeNext("/I/k7qm4xpa/"), "/");
    assert.equal(safeNext("/teams"), "/teams");
  });
});
