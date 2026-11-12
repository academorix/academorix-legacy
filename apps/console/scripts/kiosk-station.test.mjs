#!/usr/bin/env node
/*
 * The check-in station's review fixes (REVIEW-CHECKIN-STATION-2026-11-11): what keeps a family
 * at the unlocked or locked screen out of the console, and what the station no longer does.
 * The page's wiring is read as source where it has no pure seam.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

import { createServer } from "vite";

const root = fileURLToPath(new URL("..", import.meta.url));
const source = (path) => readFileSync(`${root}${path}`, "utf8");
let server;
let guard;

before(async () => {
  server = await createServer({
    root,
    configFile: false,
    logLevel: "error",
    appType: "custom",
    server: { middlewareMode: true, hmr: false, ws: false },
    resolve: { alias: { "@": `${root}src` } },
    optimizeDeps: { noDiscovery: true, include: [] },
    ssr: { noExternal: ["@gravity-ui/icons"] },
  });
  guard = await server.ssrLoadModule("/src/lib/kiosk-guard.ts");
});
after(() => server?.close());

const dir = "src/components/dashboard/front-desk/kiosk/";

// --- H1 ------------------------------------------------------------------------------------------

test("H1: the station has no schedule window, and leaving or changing the PIN asks for the PIN", () => {
  const station = source(`${dir}kiosk-station.tsx`);
  assert.doesNotMatch(station, /openScheduleWindow|station\.schedule|SCHEDULE_WINDOW/);
  const view = source(`${dir}kiosk-view.tsx`);
  // The header's Exit only asks; the exit itself runs from the PIN dialog's `onVerified`.
  assert.match(view, /onExit=\{\(\) => setExitAsked\(true\)\}/);
  assert.match(view, /<PinConfirm[\s\S]*onVerified=\{\(\) => \{[\s\S]*leave\(\);/);
  assert.doesNotMatch(view, /onExit=\{leave\}/);
  // The settings dialog gets the PIN first, then the new one.
  const settings = source(`${dir}settings-dialog.tsx`);
  assert.match(settings, /step === "verify"[\s\S]*<PinEntry/);
  assert.match(settings, /changePin\(storage, storageKey, oldPin, pin/);
  assert.doesNotMatch(settings, /savePin/);
});
