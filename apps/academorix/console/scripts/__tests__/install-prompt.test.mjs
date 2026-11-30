#!/usr/bin/env node
/*
 * Row 11.17: the PWA install prompt is held, offered once, and dropped once used or installed.
 *
 *   node --test scripts/*.test.mjs    (= `pnpm --filter @academorix/console test`)
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  captureInstallPrompt,
  promptInstall,
} from "../../src/functions/install-prompt.function.ts";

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

test("the nudge waits for the second visit and a dismissal holds 30 days", async () => {
  const { nudgeDue, NUDGE_SNOOZE_MS } =
    await import("../../src/functions/install-prompt.function.ts");
  const now = 1_800_000_000_000;
  assert.equal(nudgeDue({ visits: 1, dismissedAt: null }, now), false);
  assert.equal(nudgeDue({ visits: 2, dismissedAt: null }, now), true);
  assert.equal(nudgeDue({ visits: 5, dismissedAt: now - 1000 }, now), false);
  assert.equal(nudgeDue({ visits: 5, dismissedAt: now - NUDGE_SNOOZE_MS }, now), true);
});

test("iPhone and iPad Safari get Add to Home Screen steps, unless already installed", async () => {
  const { iosAddToHomeScreen } = await import("../../src/functions/install-prompt.function.ts");
  const iphone = { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)" };
  const ipad = { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", maxTouchPoints: 5 };
  const mac = { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", maxTouchPoints: 0 };
  assert.equal(iosAddToHomeScreen(iphone, false), true);
  assert.equal(iosAddToHomeScreen(ipad, false), true);
  assert.equal(iosAddToHomeScreen(mac, false), false);
  assert.equal(iosAddToHomeScreen(iphone, true), false);
  assert.equal(iosAddToHomeScreen({ ...iphone, standalone: true }, false), false);
});
