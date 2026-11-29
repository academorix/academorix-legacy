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

test("the main window's closed event detaches the launcher, so a palette or route waits for the new window", () => {
  assert.match(
    main,
    /win\.on\("closed", \(\) => \{\s*if \(main !== win\) return;\s*main = null;[\s\S]*?launcher\.detach\(\);\s*\}\);/,
  );
});

test("the launcher gets a clock for the hold, and sign-out and quit clear it", () => {
  assert.match(main, /now: \(\) => Date\.now\(\),/);
  assert.match(main, /onSignedOut: \(\) => launcher\.clear\(\),/);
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
  assert.match(main, /applyMenu\(\);\s*showBadge\(\);\s*main = createMainWindow\(\);/);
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
