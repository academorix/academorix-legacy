import assert from "node:assert/strict";
import { test } from "node:test";

import {
  CLIENT_ID_PROBLEM_KEY,
  clientIdProblem,
  KILL_SWITCH_LEVELS,
  normaliseClientId,
} from "../ai-clients.ts";

test("a client id is trimmed and lower-cased, as the server holds it", () => {
  assert.equal(normaliseClientId("  Claude "), "claude");
  assert.equal(
    normaliseClientId("HTTPS://Chat.Example.com/client.json"),
    "https://chat.example.com/client.json",
  );
});

test("an id the block list could never hold is caught before it is sent", () => {
  assert.equal(clientIdProblem(""), "empty");
  assert.equal(clientIdProblem("   "), "empty");
  assert.equal(clientIdProblem("a"), "short");
  assert.equal(clientIdProblem("x".repeat(513)), "long");
  assert.equal(clientIdProblem("two words"), "spaces");
  assert.equal(clientIdProblem("tab\there"), "spaces");
  assert.equal(clientIdProblem("cursor"), null);
  assert.equal(clientIdProblem("https://chat.example.com/oauth/client.json"), null);
  for (const key of Object.values(CLIENT_ID_PROBLEM_KEY)) assert.match(key, /^ops\.ai\.clients\./);
});

test("the five kill switches are listed top to bottom", () => {
  assert.deepEqual(
    KILL_SWITCH_LEVELS.map((l) => l.id),
    ["platform", "academy", "channel", "grant", "client"],
  );
});
