#!/usr/bin/env node
/*
 * Row 11.17: the PWA install prompt is held, offered once, and dropped once used or installed.
 *
 *   node --test scripts/*.test.mjs    (= `pnpm --filter @academorix/console test`)
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { captureInstallPrompt, promptInstall } from "../src/lib/install-prompt.ts";

function installEvent(outcome) {
  const e = new Event("beforeinstallprompt", { cancelable: true });
  let prompted = 0;
  e.prompt = async () => {
    prompted += 1;
  };
  e.userChoice = Promise.resolve({ outcome });
  return { e, prompted: () => prompted };
}

test("nothing to offer before the browser fires the event", async () => {
  assert.equal(await promptInstall(), "unavailable");
});

test("the held event is prompted once, then dropped", async () => {
  const target = new EventTarget();
  captureInstallPrompt(target);
  const { e, prompted } = installEvent("accepted");
  target.dispatchEvent(e);
  assert.equal(e.defaultPrevented, true);
  assert.equal(await promptInstall(), "accepted");
  assert.equal(prompted(), 1);
  assert.equal(await promptInstall(), "unavailable");
});

test("appinstalled drops a held event", async () => {
  const target = new EventTarget();
  captureInstallPrompt(target);
  target.dispatchEvent(installEvent("dismissed").e);
  target.dispatchEvent(new Event("appinstalled"));
  assert.equal(await promptInstall(), "unavailable");
});
