// Academorix file contract:
// Purpose: which windows desk hardware trusts and where a scan may go: only a browser window main created is ours; a scan reaches the focused window only, when it is ours and its page is the
//          console on app://console; the key relay hands keystrokes on only while the scanner listens.
// Boundary: pure functions and the relay; no Electron.
// Runtime: node --test.
// Governing contract: ACA-2792 (scans reach the FOCUSED window only; sender + window checks).

import assert from "node:assert/strict";
import { test } from "node:test";

import type { KeyInput } from "../../types/key-input.type.ts";
import { createKeyRelay } from "../key-relay.function.ts";
import { mayHearScan, type FocusedWindowFacts } from "../may-hear-scan.function.ts";
import { windowLabelOf } from "../window-label-of.function.ts";

test("a browser window main creates is the main window; any other contents is not ours", () => {
  assert.equal(windowLabelOf({ type: "window" }), "main");
  for (const type of ["webview", "browserView", "backgroundPage", "remote", "offscreen", ""])
    assert.equal(windowLabelOf({ type }), null, type);
});

test("a scan reaches the focused console window only", () => {
  const main: FocusedWindowFacts = {
    focused: true,
    pageUrl: "app://console/desk/check-in",
    window: "main",
  };
  assert.equal(mayHearScan(main, ["main"]), true);
  assert.equal(mayHearScan({ ...main, focused: false }, ["main"]), false);
  assert.equal(mayHearScan({ ...main, window: null }, ["main"]), false);
  assert.equal(mayHearScan({ ...main, pageUrl: null }, ["main"]), false);
  assert.equal(mayHearScan({ ...main, pageUrl: "https://evil.example/app" }, ["main"]), false);
  assert.equal(mayHearScan({ ...main, pageUrl: "file:///etc/passwd" }, ["main"]), false);
  assert.equal(mayHearScan({ ...main, pageUrl: "app://other/desk" }, ["main"]), false);
  assert.equal(mayHearScan(main, []), false, "a window the event does not name");
});

test("the relay hands keys on only while listening; a stale stop never stops a newer listener", () => {
  const relay = createKeyRelay();
  const key: KeyInput = {
    type: "keyDown",
    key: "A",
    isAutoRepeat: false,
    control: false,
    meta: false,
    alt: false,
    source: 7,
  };
  const first: string[] = [];
  const second: string[] = [];
  relay.push(key);
  const stopFirst = relay.source.start((k) => first.push(k.key));
  relay.push(key);
  const stopSecond = relay.source.start((k) => second.push(k.key));
  stopFirst();
  relay.push(key);
  stopSecond();
  relay.push(key);
  assert.deepEqual(first, ["A"]);
  assert.deepEqual(second, ["A"]);
});
