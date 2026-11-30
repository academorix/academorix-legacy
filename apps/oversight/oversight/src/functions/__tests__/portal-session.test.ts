import assert from "node:assert/strict";
import { test } from "node:test";

import {
  clockOfMs,
  portalExpiryOf,
  portalPhaseOf,
  portalWhyOf,
} from "../portal-session.function.ts";

const base = { gated: true, isPending: false, isError: false, paused: false };

test("a build on sample data has no gate; a real server shows its page only to a signed-in academy", () => {
  assert.equal(portalPhaseOf({ ...base, gated: false, signedIn: false }), "open");
  assert.equal(portalPhaseOf({ ...base, signedIn: true }), "open");
  assert.equal(portalPhaseOf({ ...base, signedIn: false }), "sign_in");
});

test("a wait, no network at the start and a failed read are states of their own, never the sign-in", () => {
  assert.equal(portalPhaseOf({ ...base, isPending: true, signedIn: undefined }), "loading");
  assert.equal(
    portalPhaseOf({ ...base, isPending: true, paused: true, signedIn: undefined }),
    "offline",
  );
  assert.equal(portalPhaseOf({ ...base, isError: true, signedIn: undefined }), "error");
});

test("the sign-in says why from the address, or that the session ended when it had one", () => {
  assert.deepEqual(portalWhyOf(new URLSearchParams("why=not_member"), false), {
    why: "not_member",
    reference: null,
  });
  assert.deepEqual(portalWhyOf(new URLSearchParams("why=failed&ref=HF-2291"), false), {
    why: "failed",
    reference: "HF-2291",
  });
  assert.equal(portalWhyOf(new URLSearchParams(""), true).why, "ended");
  assert.equal(portalWhyOf(new URLSearchParams(""), false).why, null);
  // A word the page does not know is not a reason, and a reference is only a short plain word.
  assert.equal(portalWhyOf(new URLSearchParams("why=<b>x</b>"), false).why, null);
  assert.equal(portalWhyOf(new URLSearchParams("why=failed&ref=<script>"), false).reference, null);
});

test("the session ends at the nearer of the idle and the absolute end, on the server's clock moved on", () => {
  const times = {
    serverNow: "2026-11-17T10:00:00Z",
    idleExpiresAt: "2026-11-17T10:05:00Z",
    expiresAt: "2026-11-17T18:00:00Z",
  };
  const readAt = 1_000_000;
  assert.deepEqual(portalExpiryOf(times, readAt, readAt), { state: "ok", remainingMs: 300_000 });
  assert.equal(portalExpiryOf(times, readAt + 200_000, readAt).state, "expiring");
  assert.deepEqual(portalExpiryOf(times, readAt + 300_000, readAt), {
    state: "ended",
    remainingMs: 0,
  });
  // The absolute end can be the nearer one.
  const late = {
    ...times,
    idleExpiresAt: "2026-11-17T20:00:00Z",
    expiresAt: "2026-11-17T10:01:00Z",
  };
  assert.equal(portalExpiryOf(late, readAt, readAt).state, "expiring");
});

test("a countdown reads minutes and seconds", () => {
  assert.equal(clockOfMs(105_000), "1:45");
  assert.equal(clockOfMs(0), "0:00");
  assert.equal(clockOfMs(1), "0:01");
});
