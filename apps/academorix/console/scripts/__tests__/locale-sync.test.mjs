#!/usr/bin/env node
/*
 * Spec 049: locale sync model.
 *   node --test scripts/*.test.mjs    (= `pnpm --filter @academorix/console test`)
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { fromUserEntries, toWrites } from "../../src/functions/locale-sync-model.function.ts";

test("fromUserEntries hydrates only overridden entries", () => {
  const entries = [
    { key: "appearance.locale", value: "ar", overridden: true },
    { key: "appearance.digits", value: "arab", overridden: true },
    { key: "appearance.density", value: "compact", overridden: true },
  ];
  const result = fromUserEntries(entries, false);
  assert.equal(result.locale, "ar");
  assert.equal(result.digits, "arab");
});

test("fromUserEntries ignores unknown locale", () => {
  const entries = [{ key: "appearance.locale", value: "unknown-locale", overridden: true }];
  const result = fromUserEntries(entries, false);
  assert.equal(result.locale, undefined);
});

test("fromUserEntries ignores QA locale when allowQa is false", () => {
  const entries = [{ key: "appearance.locale", value: "qaa", overridden: true }];
  const result = fromUserEntries(entries, false);
  assert.equal(result.locale, undefined);
});

test("fromUserEntries allows QA locale when allowQa is true", () => {
  const entries = [{ key: "appearance.locale", value: "qaa", overridden: true }];
  const result = fromUserEntries(entries, true);
  assert.equal(result.locale, "qaa");
});

test("fromUserEntries ignores non-overridden entries", () => {
  const entries = [
    { key: "appearance.locale", value: "ar", overridden: false },
    { key: "appearance.digits", value: "arab", overridden: false },
  ];
  const result = fromUserEntries(entries, false);
  assert.equal(result.locale, undefined);
  assert.equal(result.digits, undefined);
});

test("toWrites returns the pair only for missing server values", () => {
  const local = { locale: "ar", digits: "arab" };
  const server = { locale: undefined, digits: undefined };
  const writes = toWrites(local, server);
  assert.equal(writes.length, 2);
  assert.deepEqual(writes[0], { key: "appearance.locale", value: "ar" });
  assert.deepEqual(writes[1], { key: "appearance.digits", value: "arab" });
});

test("toWrites returns [] when both exist on server", () => {
  const local = { locale: "ar", digits: "arab" };
  const server = { locale: "en", digits: "latn" };
  const writes = toWrites(local, server);
  assert.equal(writes.length, 0);
});

test("toWrites does not upload default values", () => {
  const local = { locale: "en", digits: "latn" };
  const server = { locale: undefined, digits: undefined };
  const writes = toWrites(local, server);
  assert.equal(writes.length, 0);
});

test("toWrites uploads only non-default missing field", () => {
  const local = { locale: "ar", digits: "latn" };
  const server = { locale: undefined, digits: "latn" };
  const writes = toWrites(local, server);
  assert.equal(writes.length, 1);
  assert.deepEqual(writes[0], { key: "appearance.locale", value: "ar" });
});
