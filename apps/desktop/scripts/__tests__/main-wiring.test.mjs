// Academorix file contract:
// Purpose: main.ts wiring the launcher's tests cannot reach (main imports Electron): the closed window detaches the
//          launcher, the hold has a clock, sign-out and quit clear it.
// Boundary: reads src/main.ts as text; the behaviour itself is tested in src/functions/__tests__/launcher.function.test.ts.
// Runtime: node --test.
// Governing contract: src/functions/launcher.function.ts; ACA-1201; README "The launcher".

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { DESKTOP_ROOT } from "../gen-bridge.mjs";

const main = readFileSync(join(DESKTOP_ROOT, "src", "main.ts"), "utf8");
const sessionWiringSource = readFileSync(
  join(DESKTOP_ROOT, "src", "functions", "session-wiring.function.ts"),
  "utf8",
);

test("the main window's closed event detaches the launcher, so a palette or route waits for the new window", () => {
  assert.match(
    main,
    /win\.on\("closed", \(\) => \{\s*if \(main !== win\) return;\s*main = null;[\s\S]*?launcher\.detach\(\);\s*\}\);/,
  );
});

test("the launcher gets a clock for the hold, and sign-out and quit clear it", () => {
  assert.match(main, /now: \(\) => Date\.now\(\),/);
  assert.match(main, /onSignedOut: \(\) => \{\s*launcher\.clear\(\);/);
  assert.match(main, /app\.on\("will-quit", \(\) => \{\s*launcher\.clear\(\);/);
});

test("the desktop layer keeps its marker and preferences in the app's data folder, never web storage", () => {
  assert.match(main, /const dataDir = app\.getPath\("userData"\);/);
  assert.match(main, /readFile\(join\(dataDir, name\), "utf8"\)/);
  assert.match(main, /writeFile\(join\(dataDir, name\), text\)/);
  assert.doesNotMatch(main, /localStorage|sessionStorage|executeJavaScript/);
});

test("a link opened in this run wins over the welcome; Show welcome again is a testing build's only", () => {
  assert.match(main, /const openLink = \(raw: string\) => \{\s*openedByLink = true;/);
  assert.match(main, /openedByLink: \(\) => openedByLink,/);
  assert.match(main, /const testing = env\.env !== "production";/);
  assert.match(
    main,
    /if \(testing && process\.env\.ACADEMORIX_SHOW_WELCOME !== undefined\) await welcome\.forget\(\);/,
  );
});

test("the shell bridges are registered with the others, and the menu exists before the first window", () => {
  assert.match(main, /\.\.\.launcherBridges\(launcher\),\s*\.\.\.shellBridges\(\{/);
  assert.match(
    main,
    /applyMenu\(\);\s*showBadge\(\);[\s\S]*?started = true;\s*void openThenSettle\(openMainWindow, pending\);\s*\}\s*$/,
  );
  // The tray preference is honoured before the launcher's icon is drawn.
  assert.match(
    main,
    /trayWanted = \{ entries, tooltip, accelerator \};\s*if \(!prefsNow\.tray\) return;/,
  );
});

test("a notification is held until clicked or closed, and its click brings the window forward", () => {
  assert.match(main, /shown\.add\(note\);/);
  assert.match(main, /note\.on\("click", \(\) => \{\s*shown\.delete\(note\);\s*reveal\(\);/);
  assert.match(main, /note\.on\("close", \(\) => shown\.delete\(note\)\);/);
});

test("sign-out resets the window menu and the badge in main, so a reload while signed out shows no academy", () => {
  assert.match(
    main,
    /onSignedOut: \(\) => \{\s*launcher\.clear\(\);[\s\S]*?menuState = SIGNED_OUT;\s*commands = \[\];\s*unread = 0;\s*applyCommands\(\);\s*showBadge\(\);\s*\}/,
  );
});

test("the modules' commands (ACA-2856): a click sends menu:command with the id alone; signed out they go everywhere", () => {
  // The window menu and the Dock: the command's id and nothing else; main runs nothing for it.
  assert.match(
    main,
    /case "command":[\s\S]{0,160}?reveal\(\);\s*send\("menu:command", command\.id\);\s*return;/,
  );
  assert.equal(main.match(/send\("menu:command"/g)?.length, 1, "one place sends it");
  // The checked list replaces the last one and redraws the menu, the menu bar and the Dock.
  assert.match(main, /setCommands: \(list\) => \{\s*commands = list;\s*applyCommands\(\);\s*\}/);
  // The page saying it is signed out drops the list too.
  assert.match(main, /if \(!state\.signedIn\) \{\s*commands = \[\];/);
  // The menu bar and the Dock take only the placed commands, signed in only.
  assert.match(main, /placed\(model\.commands, "tray", model\.state\.signedIn\)/);
  assert.match(
    main,
    /app\.dock\?\.setMenu\(Menu\.buildFromTemplate\(dockRows\(model\)\.map\(nativeRow\)\)\)/,
  );
});

test("the link that launched the app is not missed: listeners and the launch argument before ready", () => {
  const startAt = main.indexOf("async function start()");
  const ready = main.indexOf("await app.whenReady()", startAt);
  const firstAwait = main.indexOf("await ", startAt);
  for (const wiring of [
    'app.on("open-url", (event, url) => {',
    'app.on("second-instance", (_event, argv) => {',
    "const launchLink = linkIn(process.argv);",
  ]) {
    const at = main.indexOf(wiring);
    assert.ok(at > 0, wiring);
    // Wired while main.ts first runs: before start() awaits anything, so before ready.
    assert.ok(at < firstAwait && at < ready, `${wiring} comes before the first await`);
  }
  // Until the window exists a link is only remembered, and the first window opens at it.
  assert.match(
    main,
    /if \(followLink\) followLink\(link\);\s*else if \(link\.kind === "route"\) heldPath = link\.path;/,
  );
  assert.match(
    main,
    /const path = heldPath \?\? "\/";\s*heldPath = null;\s*main = createMainWindow\(path\);/,
  );
  assert.match(main, /void win\.loadURL\(`\$\{APP_ORIGIN\}\$\{path\}`\);/);
});

test("one main window: before the first opens, an activation or a second launch only waits for it", () => {
  assert.match(
    main,
    /if \(!main \|\| main\.isDestroyed\(\)\) \{\s*if \(started\) openMainWindow\(\);\s*return;\s*\}/,
  );
  assert.equal(main.match(/createMainWindow\(/g)?.length, 2, "one definition and one call");
});

test("a route goes to a page that listens; otherwise it waits for the page's shell.ready", () => {
  assert.match(
    main,
    /if \(main && !main\.isDestroyed\(\) && pageListening\) \{\s*reveal\(\);\s*send\("desktop:navigate", \{ path \}\);\s*return;\s*\}\s*heldPath = path;\s*reveal\(\);/,
  );
  assert.match(main, /pageListening: \(\) => \{\s*pageListening = true;/);
  // A new document listens again only once it says so.
  assert.match(main, /windows\.set\(win\.webContents, "main"\);\s*pageListening = false;/);
  assert.match(
    main,
    /win\.webContents\.on\("did-navigate", \(\) => \{\s*if \(main === win\) pageListening = false;/,
  );
  assert.match(
    main,
    /win\.webContents\.on\("render-process-gone", \(\) => \{\s*if \(main === win\) pageListening = false;/,
  );
});

test("notifications: the press is remembered in the data folder; at most a few are held for their click", () => {
  assert.match(main, /const notifyAsked = notifyMarker\(files, warn\);/);
  assert.match(main, /marker: notifyAsked,/);
  assert.match(main, /const MAX_SHOWN = 20;/);
  assert.match(main, /if \(shown\.size < MAX_SHOWN\) break;\s*shown\.delete\(old\);/);
});

test("the window opens first: a pending sign-out never holds it back, and a failed start still shows the app", () => {
  // CTO launch fix (29 Nov): the settle runs beside the window, bounded, counted (functions/pending-end.function.ts).
  assert.doesNotMatch(main, /await settlePendingEnd\(/);
  assert.doesNotMatch(main, /void start\(\);/);
  assert.match(main, /void guardStart\(\{\s*start,/);
  assert.match(
    main,
    /rescueWindow = \(\) => \{\s*if \(main && !main\.isDestroyed\(\)\) return;\s*started = true;\s*openMainWindow\(\);/,
  );
  // The auth bridges get the session wiring (its fail-closed token port is tested in session-wiring.function.test.ts).
  assert.match(main, /const auth = sessionWiring\(\{\s*keychain,/);
  assert.match(
    main,
    /keychain: auth\.keychain,\s*endSession: auth\.endSession,\s*settle: auth\.settle,/,
  );
  assert.doesNotMatch(main, /keychain: \{\s*\.\.\.keychain,/);
  // The console's ask for its session waits for the launch's settle and never gets a marked token; a new sign-out
  // starts a fresh count.
  assert.match(
    sessionWiringSource,
    /await pending\.launch\(\);\s*if \(await keychain\.ending\.held\(\)\) return null;\s*return keychain\.token\.get\(\);/,
  );
  assert.match(sessionWiringSource, /await pending\.reset\(\);\s*return endSession\(endDeps\);/);
  assert.match(sessionWiringSource, /settle: \(\) => pending\.settle\(\),/);
});
