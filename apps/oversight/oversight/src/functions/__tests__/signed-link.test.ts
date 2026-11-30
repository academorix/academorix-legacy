import assert from "node:assert/strict";
import { test } from "node:test";

import {
  dropAfterMs,
  hasEnded,
  linkFailureOf,
  NEW_TAB_FEATURES,
  opensAsBlob,
  retryableFailure,
  secondsLeft,
  settle,
} from "../signed-link.function.ts";

const NOW = Date.parse("2026-11-14T12:00:00Z");

test("a real link opens in a new tab with no reference back", () => {
  assert.match(NEW_TAB_FEATURES, /noopener/);
  assert.match(NEW_TAB_FEATURES, /noreferrer/);
  assert.equal(opensAsBlob("https://files.example.test/obj?sig=1"), false);
  assert.equal(opensAsBlob("HTTP://files.example.test/obj"), false);
});

test("an address that is not http or https is fetched into a blob to open", () => {
  assert.equal(opensAsBlob("demo-store://x/file_1?sig=1"), true);
  assert.equal(opensAsBlob("blob:https://x/1"), true);
  assert.equal(opensAsBlob(""), true);
});

test("the seconds a link has left never go below zero", () => {
  assert.equal(secondsLeft("2026-11-14T12:05:00Z", NOW), 300);
  assert.equal(secondsLeft("2026-11-14T12:00:00.400Z", NOW), 1);
  assert.equal(secondsLeft("2026-11-14T11:59:00Z", NOW), 0);
  assert.equal(secondsLeft("garbage", NOW), 0);
  assert.equal(hasEnded("2026-11-14T12:00:00Z", NOW), true);
  assert.equal(hasEnded("2026-11-14T12:00:01Z", NOW), false);
  assert.equal(dropAfterMs("2026-11-14T12:05:00Z", NOW), 300_000);
  assert.equal(dropAfterMs("2026-11-14T11:00:00Z", NOW), 0);
});

test("a failure is read by the error's shape and a cancel is not a failure", () => {
  assert.equal(linkFailureOf({ code: "failed_precondition", reason: "expired" }), "expired");
  assert.equal(linkFailureOf({ code: "failed_precondition", reason: "not_clean" }), "not_clean");
  assert.equal(linkFailureOf({ code: "not_found" }), "gone");
  assert.equal(linkFailureOf({ code: "permission_denied" }), "not_allowed");
  assert.equal(linkFailureOf({ code: "unavailable", kind: "network" }), "offline");
  assert.equal(linkFailureOf({ code: "unavailable" }), "unavailable");
  assert.equal(linkFailureOf({ kind: "cancelled" }), null);
  assert.equal(linkFailureOf("oops"), "unknown");
  assert.equal(linkFailureOf(null), "unknown");
});

test("an ended or unavailable link is mended by a new press, a refusal is not", () => {
  assert.equal(retryableFailure("expired"), true);
  assert.equal(retryableFailure("offline"), true);
  assert.equal(retryableFailure("gone"), false);
  assert.equal(retryableFailure("not_allowed"), false);
  assert.equal(retryableFailure("not_clean"), false);
});

test("an opened link that has ended is shown as ended", () => {
  const opened = { phase: "opened", expiresAt: "2026-11-14T12:05:00Z" } as const;
  assert.deepEqual(settle(opened, NOW), opened);
  assert.deepEqual(settle(opened, NOW + 301_000), { phase: "ended" });
  assert.deepEqual(settle({ phase: "idle" }, NOW + 999_000), { phase: "idle" });
});
