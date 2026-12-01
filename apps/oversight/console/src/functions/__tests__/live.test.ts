import assert from "node:assert/strict";
import { test } from "node:test";

import type { LiveStatus, LiveSurfaceStatus } from "@academorix/oversight-api";

import { feedEnabled, freshnessOf, liveIndicator } from "../live.function.ts";

const NOW = Date.parse("2026-11-17T10:00:00+04:00");
const surface = (over: Partial<LiveSurfaceStatus> = {}): LiveSurfaceStatus => ({
  surface: "alerts",
  asOf: "2026-11-17T09:59:30+04:00",
  staleAfterSeconds: 120,
  connection: "live",
  ...over,
});
const status = (...surfaces: LiveSurfaceStatus[]): LiveStatus => ({
  serverNow: "2026-11-17T10:00:00+04:00",
  surfaces,
  retryAfterSeconds: 30,
});

test("figures that follow the server are live", () => {
  assert.equal(
    liveIndicator({ status: status(surface()), failure: null, online: true, nowMs: NOW }),
    "live",
  );
});

test("a surface the server calls delayed, or one past its stale time, makes the bar delayed", () => {
  assert.equal(
    liveIndicator({
      status: status(surface(), surface({ surface: "wall", connection: "delayed" })),
      failure: null,
      online: true,
      nowMs: NOW,
    }),
    "delayed",
  );
  assert.equal(
    liveIndicator({
      status: status(surface({ asOf: "2026-11-17T09:50:00+04:00" })),
      failure: null,
      online: true,
      nowMs: NOW,
    }),
    "delayed",
  );
});

test("an offline surface or no network is offline, whatever else is true", () => {
  assert.equal(
    liveIndicator({
      status: status(surface({ connection: "offline" })),
      failure: null,
      online: true,
      nowMs: NOW,
    }),
    "offline",
  );
  assert.equal(
    liveIndicator({ status: status(surface()), failure: null, online: false, nowMs: NOW }),
    "offline",
  );
});

test("a failed read keeps the last answer on screen as delayed; with none it is offline on the network only", () => {
  assert.equal(
    liveIndicator({ status: status(surface()), failure: "network", online: true, nowMs: NOW }),
    "delayed",
  );
  assert.equal(
    liveIndicator({ status: undefined, failure: "network", online: true, nowMs: NOW }),
    "offline",
  );
  // The server said no (a role with no live surfaces): nothing to say.
  assert.equal(
    liveIndicator({ status: undefined, failure: "other", online: true, nowMs: NOW }),
    null,
  );
  assert.equal(liveIndicator({ status: undefined, failure: null, online: true, nowMs: NOW }), null);
});

test("a surface's freshness is its asOf, old by its own stale time", () => {
  const s = status(
    surface(),
    surface({ surface: "cases", asOf: "2026-11-17T09:00:00+04:00" }),
    surface({ surface: "calls", connection: "delayed" }),
  );
  assert.equal(freshnessOf(s, "alerts", NOW)?.stale, false);
  assert.equal(freshnessOf(s, "cases", NOW)?.stale, true);
  assert.equal(freshnessOf(s, "calls", NOW)?.stale, true);
  assert.equal(freshnessOf(s, "wall", NOW), null);
  assert.equal(freshnessOf(undefined, "alerts", NOW), null);
});

test("the feed is asked for unless the tab is hidden", () => {
  assert.equal(feedEnabled("visible"), true);
  assert.equal(feedEnabled(undefined), true);
  assert.equal(feedEnabled("hidden"), false);
});
