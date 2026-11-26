import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { BootstrapConfig, Cached } from "@academorix/api";

import { bootstrapSeed, inviteBrandToken } from "./invite-flow";

/* ACA-2145: the invite journey keeps the inviting academy's brand from the invite to accepting. */

const TOKEN = "ten_8f2k1q9x.Zq3v-Abc_def";
const OTHER = "ten_7a1b2c3d.Other-token";
const at = (pathname: string, search = "") => ({ pathname, search });

describe("inviteBrandToken", () => {
  it("brands the invite page with its own token", () => {
    assert.equal(inviteBrandToken(at("/invite/accept", `?token=${TOKEN}`), null, false), TOKEN);
    // The page's own link wins over another invite kept in the tab.
    assert.equal(inviteBrandToken(at("/invite/accept", `?token=${TOKEN}`), OTHER, false), TOKEN);
  });

  it("keeps the brand on sign-in from its way back to the invite, in any tab", () => {
    const next = encodeURIComponent(`/invite/accept?token=${TOKEN}`);
    assert.equal(inviteBrandToken(at("/sign-in", `?next=${next}`), null, false), TOKEN);
  });

  it("keeps the brand on sign-up from its ?invite=", () => {
    assert.equal(inviteBrandToken(at("/sign-up", `?invite=${TOKEN}`), null, false), TOKEN);
  });

  it("falls back to the invite this tab is accepting on the journey's pages", () => {
    for (const p of ["/sign-in", "/sign-up", "/forgot-password", "/reset-password", "/sign-in/"])
      assert.equal(inviteBrandToken(at(p), TOKEN, false), TOKEN, p);
  });

  it("brands nothing else: the console, onboarding, other public pages", () => {
    for (const p of ["/", "/settings/users", "/onboarding/personal", "/handoff", "/signed-out"])
      assert.equal(inviteBrandToken(at(p), TOKEN, false), null, p);
  });

  it("leaves an academy host's own brand alone off the invite page", () => {
    assert.equal(inviteBrandToken(at("/sign-in"), TOKEN, true), null);
    assert.equal(inviteBrandToken(at("/invite/accept", `?token=${TOKEN}`), null, true), TOKEN);
  });

  it("ignores anything that is not an invite token", () => {
    assert.equal(inviteBrandToken(at("/invite/accept", "?token=x"), null, false), null);
    assert.equal(inviteBrandToken(at("/sign-in", "?next=%2Fsettings"), "bad token!", false), null);
    assert.equal(
      inviteBrandToken(
        at("/sign-in", `?next=${encodeURIComponent("/elsewhere?token=" + TOKEN)}`),
        null,
        false,
      ),
      null,
    );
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
