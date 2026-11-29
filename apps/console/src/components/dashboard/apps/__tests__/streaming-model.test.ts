import assert from "node:assert/strict";
import { test } from "node:test";

import { canGoLive, streamingState } from "../streaming-model.ts";

test("no provider is off, whatever else is set", () => {
  assert.equal(streamingState({ video: false, paused: [], livePaths: ["a"] }), "off");
});

test("a provider with gaps is paused; without gaps ready", () => {
  assert.equal(
    streamingState({ video: true, paused: ["moderationContact"], livePaths: [] }),
    "paused",
  );
  assert.equal(streamingState({ video: true, paused: [], livePaths: [] }), "ready");
});

test("going live needs ready and a server-granted path", () => {
  assert.equal(canGoLive({ video: true, paused: [], livePaths: ["a"] }), true);
  assert.equal(canGoLive({ video: true, paused: [], livePaths: [] }), false);
  assert.equal(canGoLive({ video: true, paused: ["x"], livePaths: ["a"] }), false);
});
