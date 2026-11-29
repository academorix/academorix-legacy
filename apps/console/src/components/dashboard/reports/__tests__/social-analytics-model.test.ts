import assert from "node:assert/strict";
import { test } from "node:test";

import { summariseSocial } from "../social-analytics-model.ts";

test("folds publications into counts per state and channel", () => {
  const s = summariseSocial([
    { channelId: "a", channelName: "A", channelService: "instagram", state: "sent" },
    { channelId: "a", channelName: "A", channelService: "instagram", state: "failed" },
    { channelId: "b", channelName: "B", channelService: "facebook", state: "take_down" },
    { channelId: "b", channelName: "B", channelService: "facebook", state: "unconfirmed" },
  ]);
  assert.equal(s.total, 4);
  assert.equal(s.sent, 1);
  assert.equal(s.needsAttention, 2);
  assert.equal(s.takeDown, 1);
  assert.equal(s.byChannel.length, 2);
});

test("empty list is all zero", () => {
  const s = summariseSocial([]);
  assert.equal(s.total, 0);
  assert.deepEqual(s.byChannel, []);
});
