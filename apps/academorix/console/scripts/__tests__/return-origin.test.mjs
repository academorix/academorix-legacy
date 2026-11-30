#!/usr/bin/env node
/* Where a payment or a provider's page comes back to, from a browser and from the desktop app. */
import assert from "node:assert/strict";
import { test } from "node:test";

import { flowReturnUrl, webConsoleOrigin } from "../../src/functions/return-origin.function.ts";

test("a browser returns to its own origin, unmarked", () => {
  assert.equal(
    flowReturnUrl("/settings/plan?checkout=done", false, "https://elite.academorix.com", null),
    "https://elite.academorix.com/settings/plan?checkout=done",
  );
});

test("the desktop app returns to the web console, marked so the page offers the way back", () => {
  const web = "https://console.academorix.com";
  assert.equal(
    flowReturnUrl("/settings/plan", true, "tauri://localhost", web),
    "https://console.academorix.com/settings/plan?from=desktop",
  );
  assert.equal(
    flowReturnUrl("/settings/billing?checkout=done", true, "tauri://localhost", web),
    "https://console.academorix.com/settings/billing?checkout=done&from=desktop",
  );
});

test("each environment has its web console, and a build can name its own", () => {
  assert.equal(webConsoleOrigin("production", undefined), "https://console.academorix.com");
  assert.equal(webConsoleOrigin("staging", undefined), "https://staging.console.academorix.com");
  assert.equal(webConsoleOrigin("development", undefined), null);
  assert.equal(
    webConsoleOrigin("staging", "https://preview.example.com/"),
    "https://preview.example.com",
  );
});
