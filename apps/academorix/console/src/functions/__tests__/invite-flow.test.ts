import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { BootstrapConfig, Cached } from "@academorix/api";

/*
 * ACA-2145 under ACA-2144's rule: the invite journey keeps the inviting academy's brand, by the
 * academy's public slug, never by the invite in a URL. Node has no sessionStorage: a stand-in.
 */
const store = new Map<string, string>();
(globalThis as { sessionStorage?: unknown }).sessionStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
};
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: () => null,
  setItem: () => undefined,
  removeItem: () => undefined,
};

const { bootstrapSeed, forgetInvite, inviteAcademySlug, rememberInvite, setInviteAcademySlug } =
  await import("../invite-flow.function");

describe("the invite academy's slug (brand)", () => {
  it("survives a reload of a page in this tab's invite journey", () => {
    // A fresh module (a reload): only this tab's storage knows the slug.
    store.set("academorix.console.invite", "1");
    store.set("academorix.console.invite.academy", "elite-fc");
    assert.equal(inviteAcademySlug(), "elite-fc");
  });

  it("is kept when the exchange names it, and dropped with the invite", () => {
    rememberInvite();
    setInviteAcademySlug("oryx-academy");
    assert.equal(inviteAcademySlug(), "oryx-academy");
    forgetInvite();
    assert.equal(inviteAcademySlug(), null);
    assert.equal(store.has("academorix.console.invite.academy"), false);
  });

  it("brands nothing outside an invite journey, and refuses anything that is not a slug", () => {
    store.clear();
    store.set("academorix.console.invite.academy", "elite-fc");
    assert.equal(inviteAcademySlug(), null);
    rememberInvite();
    setInviteAcademySlug("Not a slug!");
    assert.equal(inviteAcademySlug(), null);
    store.set("academorix.console.invite.academy", "ten_x.token-like");
    assert.equal(inviteAcademySlug(), null);
    forgetInvite();
  });
});

describe("bootstrapSeed", () => {
  const cached = {
    payload: {
      generatedAt: "2026-11-26T10:00:00.000Z",
      academy: { id: "ten_a", name: "Other FC" },
    },
    storedAt: Date.parse("2026-11-26T10:00:00.000Z"),
  } as unknown as Cached<BootstrapConfig>;

  it("seeds a page without an invite with the stored config as it is", () => {
    assert.equal(bootstrapSeed(cached, false), cached);
    assert.equal(bootstrapSeed(null, true), null);
  });

  it("never names a stored academy on an invite, and asks the server at once", () => {
    const seed = bootstrapSeed(cached, true);
    assert.equal(seed?.payload.academy, null);
    assert.equal(seed?.storedAt, 0);
    assert.equal(seed?.payload.generatedAt, cached.payload.generatedAt);
    // The stored copy itself is untouched.
    assert.notEqual(cached.payload.academy, null);
  });
});
