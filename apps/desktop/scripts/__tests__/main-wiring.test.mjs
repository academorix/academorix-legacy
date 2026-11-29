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
