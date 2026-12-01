import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";

import type { CredentialRouter, RouterLocation } from "../link-credentials";

/*
 * ACA-2952: a credential page's value leaves the address at boot (before any third-party script),
 * is held for that page only (memory + this tab's sessionStorage, 30 minutes), and never goes back
 * into an address or `next`. Node has no sessionStorage: a stand-in.
 */
const store = new Map<string, string>();
(globalThis as { sessionStorage?: unknown }).sessionStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
};

const {
  HOLD_MS,
  captureLinkCredentials,
  credentialPageOf,
  credentialSearch,
  dropCredential,
  heldCredential,
  resetHeldCredentials,
  watchNavigatedCredentials,
} = await import("../link-credentials");
const { wasntMeTokenFrom } = await import("../wasnt-me");

function bootAt(href: string, order: string[] = []) {
  const url = new URL(href);
  const w = {
    location: { pathname: url.pathname, search: url.search, hash: url.hash },
    replaced: [] as string[],
    history: {
      replaceState(_s: unknown, _u: string, to?: string | URL | null) {
        order.push("replaceState");
        w.replaced.push(String(to));
        const next = new URL(String(to), url.origin);
        w.location = { pathname: next.pathname, search: next.search, hash: next.hash };
      },
    },
  };
  const took = captureLinkCredentials(w, 1_000);
  return { w, took };
}

describe("link credentials at boot (ACA-2952)", () => {
  beforeEach(() => {
    store.clear();
    resetHeldCredentials();
  });

  it("knows the credential pages and nothing else", () => {
    assert.ok(credentialPageOf("/reset-password"));
    assert.ok(credentialPageOf("/connect/wordpress"));
    assert.equal(credentialPageOf("/connect/"), null);
    assert.equal(credentialPageOf("/auth/callback"), null);
    assert.equal(credentialPageOf("/teams"), null);
  });

  it("takes the fragment out of the address at once and holds it for the page", () => {
    const { w, took } = bootAt("https://console.academorix.com/reset-password#token=abc");
    assert.equal(took, true);
    assert.deepEqual(w.replaced, ["/reset-password"]);
    assert.equal(w.location.hash, "");
    assert.equal(heldCredential("/reset-password", "token", 1_000), "abc");
  });

  it("matches a page in any case, as the router does (v1)", () => {
    const { w, took } = bootAt("https://console.academorix.com/Reset-Password#token=abc");
    assert.equal(took, true);
    assert.equal(w.location.hash, "");
    assert.ok(!w.replaced.join(" ").includes("abc"));
    assert.equal(heldCredential("/reset-password", "token", 1_000), "abc");
  });

  it("keeps the page's other query keys; the approval's control id stays, its signature leaves", () => {
    const { w } = bootAt("https://console.academorix.com/ai/approve?c=ap.123#s=sig");
    assert.deepEqual(w.replaced, ["/ai/approve?c=ap.123"]);
    assert.equal(credentialSearch("/ai/approve", "?c=ap.123", 1_000), "c=ap.123&s=sig");
  });

  it("an old query link that reached the page (no Worker in front) leaves the address too", () => {
    const { w } = bootAt("https://console.academorix.com/ai/brief/stop?t=bs.x");
    assert.deepEqual(w.replaced, ["/ai/brief/stop"]);
    assert.equal(heldCredential("/ai/brief/stop", "t", 1_000), "bs.x");
  });

  it("never touches another page, an OAuth callback's code included", () => {
    for (const href of [
      "https://console.academorix.com/auth/callback?code=abc&state=s",
      "https://console.academorix.com/teams#token=x",
    ]) {
      const { w, took } = bootAt(href);
      assert.equal(took, false, href);
      assert.deepEqual(w.replaced, [], href);
    }
  });

  it("survives the page's sign-in round trip in this tab, then expires and can be dropped", () => {
    bootAt("https://console.academorix.com/security/wasnt-me#token=wm1.a.b");
    resetHeldCredentials(); // a reload: only this tab's storage knows it
    assert.equal(heldCredential("/security/wasnt-me", "token", 2_000), "wm1.a.b");
    assert.equal(heldCredential("/security/wasnt-me", "token", 1_000 + HOLD_MS + 1), null);
    bootAt("https://console.academorix.com/security/wasnt-me#token=wm1.a.b");
    dropCredential("/security/wasnt-me");
    assert.equal(heldCredential("/security/wasnt-me", "token", 1_000), null);
  });

  it("the value is never written back into an address", () => {
    const { w } = bootAt("https://console.academorix.com/connect/shopify#code=c-123");
    assert.ok(!w.replaced.join(" ").includes("c-123"));
  });
});

describe("link credentials after boot: an in-app navigation (ACA-2952 F10)", () => {
  const TOKEN = `wm1.${"a".repeat(96)}.${"b".repeat(43)}`;

  beforeEach(() => {
    store.clear();
    resetHeldCredentials();
  });

  /** A stand-in for the data router: `go` pushes the address, then tells the subscribers. */
  function appAt(href: string) {
    const origin = new URL(href).origin;
    const order: string[] = [];
    const { w } = bootAt(href, order);
    const subscribers: Array<(s: { location: RouterLocation }) => void> = [];
    const navigations: Array<{ to: { pathname: string; search: string; hash: string } }> = [];
    const router: CredentialRouter = {
      subscribe(fn) {
        subscribers.push(fn);
        return () => subscribers.splice(subscribers.indexOf(fn), 1);
      },
      navigate(to) {
        order.push("router.navigate");
        navigations.push({ to });
        return undefined;
      },
    };
    const stop = watchNavigatedCredentials(router, w, () => 1_000);
    const go = (to: string) => {
      const next = new URL(to, origin);
      w.location = { pathname: next.pathname, search: next.search, hash: next.hash };
      order.push("history.push");
      for (const fn of subscribers)
        fn({ location: { pathname: next.pathname, search: next.search, hash: next.hash } });
      order.push("render");
    };
    return { w, go, order, navigations, stop };
  }

  it("the This wasn't me notice opened from the inbox: the page reads the token from the fragment", async () => {
    const app = appAt("https://console.academorix.com/me/notifications");
    app.go(`/security/wasnt-me#token=${TOKEN}`);
    // Taken out of the address bar and held BEFORE the page renders.
    assert.deepEqual(app.w.replaced, ["/security/wasnt-me"]);
    assert.equal(app.w.location.hash, "");
    assert.deepEqual(app.order, ["history.push", "replaceState", "render"]);
    assert.equal(heldCredential("/security/wasnt-me", "token", 1_000), TOKEN);
    // The page's own reading (routes/wasnt-me.tsx): the router's search has no token.
    assert.equal(wasntMeTokenFrom(credentialSearch("/security/wasnt-me", "", 1_000)), TOKEN);
    // Then the router's own copy of the address becomes the bare page.
    await Promise.resolve();
    assert.deepEqual(app.navigations, [
      { to: { pathname: "/security/wasnt-me", search: "", hash: "" } },
    ]);
    assert.ok(!JSON.stringify(app.navigations).includes(TOKEN));
    app.stop();
  });

  it("the bare page it lands on, and any other page, is left alone", async () => {
    const app = appAt("https://console.academorix.com/me/notifications");
    app.go("/security/wasnt-me");
    app.go("/teams#token=x");
    app.go("/auth/callback?code=abc&state=s");
    await Promise.resolve();
    assert.deepEqual(app.w.replaced, []);
    assert.deepEqual(app.navigations, []);
    assert.equal(heldCredential("/security/wasnt-me", "token", 1_000), null);
  });
});
