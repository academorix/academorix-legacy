// Academorix file contract:
// Purpose: main.ts wiring of the venue wall (ACA-1236) that the pure tests cannot reach (main imports Electron): the
//          wall's page gets its own guard and never the console's, its session is hardened, the window is built from
//          wallWindowOptions with no preload, the display stays awake only while it is open, and the console window's
//          own /venue/wall opens the wall instead of a page that is not found.
// Boundary: reads src/main.ts as text; the behaviour is tested in src/functions/__tests__/venue-wall.function.test.ts
//           and src/boot/__tests__/guard-wall.function.test.ts.
// Runtime: node --test.
// Governing contract: README "The venue wall"; apps/academorix/docs/src/internal/runbooks/venue-wall.md.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { DESKTOP_ROOT } from "../gen-bridge.mjs";

const main = readFileSync(join(DESKTOP_ROOT, "src", "main.ts"), "utf8");

test("the wall's page gets the wall guard and returns before the console's guard", () => {
  assert.match(
    main,
    /if \(contents\.session === wallSession\) \{\s*guardWall\([\s\S]*?\);\s*return;\s*\}\s*guardContents\(/,
  );
});

test("the wall's session is hardened with the same locks, after ready", () => {
  assert.match(
    main,
    /const wallStore = session\.fromPartition\(WALL_PARTITION\);\s*wallSession = wallStore;\s*hardenWallSession\(\{/,
  );
  const ready = main.indexOf("await app.whenReady();\n\n  hardenSession(");
  assert.ok(ready > 0);
  assert.ok(main.indexOf("session.fromPartition(WALL_PARTITION)") > ready);
});

test("the wall window comes from wallWindowOptions, with no preload, and keeps the display awake only while open", () => {
  assert.match(main, /new BrowserWindow\(\s*wallWindowOptions\(\{/);
  const at = main.indexOf("wallWindowOptions({");
  const block = main.slice(at, main.indexOf("});", at));
  assert.doesNotMatch(block, /preload/);
  assert.match(main, /const awake = powerSaveBlocker\.start\("prevent-display-sleep"\);/);
  assert.match(main, /win\.on\("closed", \(\) => \{\s*powerSaveBlocker\.stop\(awake\);/);
});

test("a link or the console's own /venue/wall opens the wall, never a console page", () => {
  assert.match(
    main,
    /const pin = wallPinOfPath\(path\);\s*if \(pin\) \{\s*openWall\(pin\.venue\);\s*return;\s*\}/,
  );
  assert.match(main, /const pin = wallPinOfAppUrl\(url\);\s*if \(pin\) \{/);
});

test("the window menu's two wall items run in main", () => {
  assert.match(main, /case "wall":\s*openWall\(wallVenue\);\s*return;/);
  assert.match(main, /case "wall-forget":\s*forgetWall\(\);\s*return;/);
});
