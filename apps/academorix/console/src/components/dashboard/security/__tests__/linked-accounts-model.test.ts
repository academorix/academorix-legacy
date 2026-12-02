import assert from "node:assert/strict";
import test from "node:test";

import {
  accountsInOrder,
  canUnlinkAccount,
  linkedMethodKey,
  type LinkedAccountRow,
} from "../linked-accounts-model";

/* ACA-2852: the pure parts of the linked sign-ins list on the account page. */

const row = (provider: string, createdAt = "2026-01-01T00:00:00Z"): LinkedAccountRow => ({
  id: `acc_${provider}`,
  provider,
  createdAt,
});

test("a provider id maps to the sign-in history's word", () => {
  assert.equal(linkedMethodKey("credential"), "auth.security.history.method.password");
  assert.equal(linkedMethodKey("uaepass"), "auth.security.history.method.uae_pass");
  assert.equal(linkedMethodKey("google"), "auth.security.history.method.google");
  assert.equal(linkedMethodKey("apple"), "auth.security.history.method.apple");
});

test("a provider with no word of its own reads as another way", () => {
  assert.equal(linkedMethodKey("microsoft"), "auth.security.history.method.other");
  assert.equal(linkedMethodKey(""), "auth.security.history.method.other");
});

test("the password row never offers Unlink", () => {
  const all = [row("credential"), row("google")];
  assert.equal(canUnlinkAccount(all[0]!, all), false);
});

test("a linked provider offers Unlink only while another method remains", () => {
  const two = [row("credential"), row("google")];
  assert.equal(canUnlinkAccount(two[1]!, two), true);
  const one = [row("google")];
  assert.equal(canUnlinkAccount(one[0]!, one), false);
});

test("the password comes first, then the rest by when they were linked", () => {
  const ordered = accountsInOrder([
    row("apple", "2026-03-01T00:00:00Z"),
    row("google", "2026-02-01T00:00:00Z"),
    row("credential", "2026-04-01T00:00:00Z"),
    row("uaepass", "not a date"),
  ]);
  assert.deepEqual(
    ordered.map((r) => r.provider),
    ["credential", "google", "apple", "uaepass"],
  );
});
