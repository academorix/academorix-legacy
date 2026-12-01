import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  AI_BRIEF_STOP_NEXT,
  aiBriefStopPath,
  aiBriefStopPending,
  aiBriefStopSignInPath,
  aiBriefStopView,
  briefStopTokenOf,
  forgetAiBriefStop,
  rememberAiBriefStop,
} from "../ai-brief-stop";
import { roleless } from "../session-status.function";

/*
 * ACA-2736: the morning brief's opt-out page. Only the one value the server issued, in its exact
 * shape, is read, carried through sign-in and kept as a destination; anything else is an invalid
 * link the page never sends.
 */

const t = `bs.${"A".repeat(43)}`;

describe("briefStopTokenOf", () => {
  it("reads exactly the token", () => {
    assert.equal(briefStopTokenOf(`?t=${t}`), t);
    assert.equal(briefStopTokenOf(`t=${t}&utm=x`), t);
  });

  it("refuses a missing, short, long, foreign or padded token", () => {
    for (const q of [
      "",
      "?t=",
      "?t=bs.short",
      `?t=${t}x`,
      `?t=ap.${"A".repeat(43)}`,
      `?t=${encodeURIComponent(`${t} `)}`,
      `?t=${encodeURIComponent(`${t}/../x`)}`,
    ])
      assert.equal(briefStopTokenOf(q), null, q);
  });
});

describe("the way through sign-in", () => {
  it("comes back to this page and nowhere else, never with the token (ACA-2952)", () => {
    assert.equal(aiBriefStopPath(t), "/ai/brief/stop");
    assert.equal(aiBriefStopSignInPath(t), `/sign-in?next=${encodeURIComponent("/ai/brief/stop")}`);
    assert.equal(aiBriefStopSignInPath(null), null);
    assert.equal(aiBriefStopPath("not-a-token"), null);
    assert.ok(AI_BRIEF_STOP_NEXT.test("/ai/brief/stop"));
    assert.ok(!AI_BRIEF_STOP_NEXT.test(`/ai/brief/stop?t=${t}`));
    assert.ok(!AI_BRIEF_STOP_NEXT.test(`/ai/brief/stop?t=${t}&next=//evil.example`));
    assert.ok(!AI_BRIEF_STOP_NEXT.test(`//evil.example/ai/brief/stop?t=${t}`));
  });

  it("a family member keeps their session for it (no console role needed)", () => {
    assert.ok(roleless("/ai/brief/stop"));
    assert.ok(aiBriefStopPending(`?next=${encodeURIComponent("/ai/brief/stop")}`));
    assert.ok(!aiBriefStopPending("?next=%2Fdashboard"));
    // Without sessionStorage (node), the tab flag is a no-op and never throws.
    rememberAiBriefStop();
    forgetAiBriefStop();
  });
});

describe("aiBriefStopView", () => {
  it("is invalid without a token, sign-in when signed out, open once ready", () => {
    assert.equal(aiBriefStopView({ status: "ready", token: null, pressed: null }), "invalid");
    assert.equal(aiBriefStopView({ status: "signed_out", token: t, pressed: null }), "sign_in");
    assert.equal(aiBriefStopView({ status: "loading", token: t, pressed: null }), "loading");
    assert.equal(aiBriefStopView({ status: "ready", token: t, pressed: null }), "open");
  });

  it("after the press: done, or closed when it wasn't this member's brief", () => {
    assert.equal(aiBriefStopView({ status: "ready", token: t, pressed: "stopped" }), "done");
    assert.equal(aiBriefStopView({ status: "ready", token: t, pressed: "already" }), "done");
    assert.equal(aiBriefStopView({ status: "ready", token: t, pressed: "closed" }), "closed");
  });
});
