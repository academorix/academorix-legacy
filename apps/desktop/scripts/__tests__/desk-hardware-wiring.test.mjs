// Academorix file contract:
// Purpose: main.ts wiring of desk hardware that the unit tests cannot reach (main imports Electron): it sits beside
//          start(), never inside it; it knows our windows as the browser windows main creates (one kind); it registers its
//          bridges with the real sender and window check; a scan goes to the focused window through mayHearScan; and no
//          file of the driver home imports Electron or a native add-on.
// Boundary: reads src/main.ts and src/peripherals/** as text; the behaviour itself is tested in src/**/__tests__.
// Runtime: node --test.
// Governing contract: ACA-2792 (sender + window checks; scans reach the focused window only; drivers in main only);
//                     CTO 29 Nov (do not edit start() or the settle code).

import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { DESKTOP_ROOT } from "../gen-bridge.mjs";

const main = readFileSync(join(DESKTOP_ROOT, "src", "main.ts"), "utf8");
const startAt = main.indexOf("async function start()");
const wireAt = main.indexOf("function wireDeskHardware()");
const readyAt = main.indexOf("async function startDeskHardware(");
// The two functions of the wiring: before ready (windows, keystrokes) and once ready (everything else).
const wire = main.slice(wireAt, main.indexOf("\n}\n", readyAt));
const start = main.slice(startAt);

test("desk hardware is wired beside start(), never inside it, and only for the running instance", () => {
  assert.ok(
    wireAt > 0 && readyAt > wireAt && startAt > readyAt,
    "its own functions, before start()",
  );
  assert.match(main, /if \(app\.hasSingleInstanceLock\(\)\) wireDeskHardware\(\);/);
  // start()'s own "await app.whenReady()" is inside start() (main-wiring.test.mjs reads it from there). Before start()
  // the only one is the u5 rescue's (guardStart opens the window when start() fails); desk hardware never awaits it.
  assert.ok(main.indexOf("await app.whenReady()", startAt) > startAt);
  assert.equal(main.slice(0, startAt).split("await app.whenReady()").length - 1, 1);
  assert.match(
    main,
    /rescue: async \(\) => \{\s*await app\.whenReady\(\);\s*rescueWindow\?\.\(\);/,
  );
  assert.doesNotMatch(wire, /await app\.whenReady\(\)/);
  assert.match(
    wire,
    /void app\.whenReady\(\)\.then\(\(\) => startDeskHardware\(labels, relay\)\);/,
  );
  for (const word of [
    "peripherals",
    "wireDeskHardware",
    "startDeskHardware",
    "registerPeripheralsBridges",
    "mayHearScan",
  ])
    assert.ok(!start.includes(word), `start() does not mention ${word}`);
});

test("our windows are the browser windows main creates, and main creates one kind only", () => {
  // A second kind of window (kiosk, schedule: plan R2) must get its own label in window-label-of first.
  assert.equal(
    main.split("new BrowserWindow(").length - 1,
    1,
    "main.ts creates one kind of window",
  );
  assert.match(wire, /app\.on\("browser-window-created", \(_event, win\) => \{/);
  assert.match(wire, /const label = windowLabelOf\(\{ type: contents\.getType\(\) \}\);/);
  assert.match(wire, /if \(label === null\) return;\s*labels\.set\(contents, label\);/);
  // Watching starts while main.ts first runs, before ready, so the first window is never missed.
  assert.ok(wire.indexOf('app.on("browser-window-created"') < wire.indexOf("app.whenReady()"));
  // Only our windows' keystrokes reach the scanner.
  assert.ok(
    wire.indexOf('contents.on("before-input-event"') > wire.indexOf("labels.set(contents, label);"),
  );
});

test("its bridges are registered with the real sender and window check, by key name only when refused", () => {
  assert.match(
    wire,
    /registerPeripheralsBridges<IpcMainInvokeEvent>\(\s*\{ handle: \(channel, listener\) => ipcMain\.handle\(channel, listener\) \},\s*peripheralsBridges\(hw\),/,
  );
  assert.match(
    wire,
    /admitSender\(\s*\{\s*frameUrl: event\.senderFrame\?\.url \?\? null,\s*isMainFrame: event\.senderFrame !== null && event\.senderFrame === event\.sender\.mainFrame,\s*window: labels\.get\(event\.sender\) \?\? null,\s*\},\s*key,\s*BRIDGE_WINDOWS,\s*\)/,
  );
  assert.match(wire, /\(key\) => console\.warn\(`bridge: refused \$\{key\}`\)/);
});

test("a scan goes to the focused window only, through mayHearScan, as the code", () => {
  assert.match(wire, /const win = BrowserWindow\.getFocusedWindow\(\);/);
  assert.match(wire, /focused: win\.isFocused\(\),/);
  assert.match(
    wire,
    /if \(mayHearScan\(focus, DESKTOP_EVENTS\["peripherals\.scan"\]\)\)\s*contents\.send\("peripherals\.scan", \{ code \}\);/,
  );
  assert.doesNotMatch(wire, /console\.(log|warn|info)\([^)]*code/);
});

test("the academy's switches come from the server with the keychain session; settings from the data folder", () => {
  // The token fails closed while a sign-out is marked (deskSessionToken, tested in desk-session-token.function.test.ts).
  assert.match(wire, /readToken: deskSessionToken\(deskKeychain\),/);
  assert.doesNotMatch(wire, /deskKeychain\.token\.get\(\)/);
  assert.match(
    wire,
    /fetchMemberConfig\(\(url, init\) => net\.fetch\(url, init\), env\.apiUrl, token\)/,
  );
  assert.match(wire, /const deskDir = app\.getPath\("userData"\);/);
  assert.match(wire, /provider: desktopPeripheralsProvider\(\{\s*io: nodePrinterIo,/);
  assert.match(wire, /app\.on\("browser-window-focus", \(\) => \{\s*void hw\.refreshScanner\(\);/);
  assert.match(wire, /app\.on\("will-quit", \(\) => hw\.stopScanner\(\)\);/);
});

test("no file of the driver home imports Electron, the keyring or a native add-on", () => {
  const home = join(DESKTOP_ROOT, "src", "peripherals");
  const files = readdirSync(home, { recursive: true })
    .map(String)
    .filter((f) => f.endsWith(".ts"));
  assert.ok(files.length > 10);
  for (const file of files) {
    const text = readFileSync(join(home, file), "utf8");
    assert.doesNotMatch(
      text,
      /from "(electron|@napi-rs\/keyring|serialport|node-hid|usb|@serialport\/[^"]+)"/,
      file,
    );
  }
});
