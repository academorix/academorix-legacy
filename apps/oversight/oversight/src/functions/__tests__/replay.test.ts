import assert from "node:assert/strict";
import { test } from "node:test";

import { isReplayedResponse, observeReplays } from "../replay.function.ts";

const headers = (entries: Record<string, string>) => ({
  get: (name: string) => entries[name] ?? entries[name.toLowerCase()] ?? null,
});

test("only a replay header that says true is a replay", () => {
  assert.equal(isReplayedResponse(headers({ "Idempotency-Replayed": "true" })), true);
  assert.equal(isReplayedResponse(headers({ "Idempotency-Replayed": " TRUE " })), true);
  assert.equal(isReplayedResponse(headers({ "Idempotency-Replayed": "false" })), false);
  assert.equal(isReplayedResponse(headers({})), false);
  assert.equal(isReplayedResponse(null), false);
  assert.equal(isReplayedResponse(undefined), false);
});

test("the wrapped fetch tells of a replay once and returns the response untouched", async () => {
  let replays = 0;
  const response = { status: 200, headers: headers({ "Idempotency-Replayed": "true" }) };
  const seen: unknown[][] = [];
  const wrapped = observeReplays(
    async (...args: unknown[]) => {
      seen.push(args);
      return response;
    },
    () => (replays += 1),
  );
  const out = await wrapped("/api/x", { method: "POST" });
  assert.equal(out, response);
  assert.equal(replays, 1);
  assert.deepEqual(seen, [["/api/x", { method: "POST" }]]);
});

test("an ordinary answer says nothing, and a call that fails is the caller's to handle", async () => {
  let replays = 0;
  const ok = observeReplays(
    async () => ({ headers: headers({}) }),
    () => (replays += 1),
  );
  await ok();
  assert.equal(replays, 0);
  const failing = observeReplays(
    async (): Promise<{ headers: ReturnType<typeof headers> }> => {
      throw new TypeError("Failed to fetch");
    },
    () => (replays += 1),
  );
  await assert.rejects(() => failing(), TypeError);
  assert.equal(replays, 0);
});
