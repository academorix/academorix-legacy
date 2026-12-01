#!/usr/bin/env node
/*
 * Row 11.17: the console encodes a browser PushSubscription in the token format the API's
 * services/platform/notifications/src/modules/notifications/functions/web-push.function.ts parses, and decodes the VAPID key to raw bytes.
 *
 *   node --test scripts/*.test.mjs    (= `pnpm --filter @academorix/console test`)
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { keyBytes, webPushToken } from "../../src/functions/web-push.function.ts";

test("a subscription becomes webpush:<base64url JSON> with only endpoint and keys", () => {
  const sub = {
    endpoint: "https://fcm.googleapis.com/fcm/send/abc",
    expirationTime: null,
    keys: { p256dh: "BPub_-key", auth: "c2VjcmV0" },
  };
  const token = webPushToken(sub);
  assert.match(token, /^webpush:[A-Za-z0-9_-]+$/);
  const json = JSON.parse(Buffer.from(token.slice("webpush:".length), "base64url").toString());
  assert.deepEqual(json, { endpoint: sub.endpoint, keys: sub.keys });
});

test("the VAPID public key decodes from base64url to its raw bytes", () => {
  const raw = Buffer.from([4, 250, 251, 252, 0, 1, 2]);
  assert.deepEqual(Buffer.from(keyBytes(raw.toString("base64url"))), raw);
});
