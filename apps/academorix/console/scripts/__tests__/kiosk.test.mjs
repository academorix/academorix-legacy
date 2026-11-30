#!/usr/bin/env node
/*
 * Backlog 3D.7: what a scanned code means at the check-in station, which session it checks an
 * athlete in to, the page's side of the extra windows and the station's replay gate. Loaded
 * through Vite like the app (the scan rules read @academorix/domain).
 */
import assert from "node:assert/strict";
import { after, afterEach, before, test } from "node:test";
import { fileURLToPath } from "node:url";

import { createServer } from "vite";

const root = fileURLToPath(new URL("../..", import.meta.url));
let server;
let scan;
let desktop;
let replay;

before(async () => {
  server = await createServer({
    root,
    configFile: false,
    logLevel: "error",
    appType: "custom",
    server: { middlewareMode: true, hmr: false, ws: false },
    resolve: {
      alias: { "@": `${root}src` },
      conditions: ["academorix-source", "module", "browser", "development|production"],
    },
    optimizeDeps: { noDiscovery: true, include: [] },
    // Workspace packages resolve to src/ through the `academorix-source` condition, as in the app.
    ssr: {
      noExternal: ["@gravity-ui/icons"],
      resolve: { conditions: ["academorix-source", "node", "development|production"] },
    },
  });
  scan = await server.ssrLoadModule("/src/functions/kiosk-scan.function.ts");
  desktop = await server.ssrLoadModule("/src/functions/desktop.function.ts");
  replay = await server.ssrLoadModule("@academorix/analytics");
});
after(() => server?.close());
afterEach(() => {
  delete globalThis.__TAURI__;
});

// --- what a scan is -----------------------------------------------------------------------------

test("a pickup code, bare or in the family app's QR, goes to the pickup check", () => {
  assert.deepEqual(scan.classifyScan("482913"), { kind: "pickup", code: "482913" });
  assert.deepEqual(scan.classifyScan("academorix://pickup?code=482913"), {
    kind: "pickup",
    code: "482913",
  });
});

test("an athlete id, a display id and a record QR resolve to an athlete or a record", () => {
  assert.deepEqual(scan.classifyScan("ath_01HZX"), { kind: "athlete", athleteId: "ath_01HZX" });
  // P4: a printed display id is sequential and guessable, so it is marked `display`.
  assert.deepEqual(scan.classifyScan(" ATH-000123 "), {
    kind: "record",
    ref: "ATH-000123",
    display: true,
  });
  assert.deepEqual(scan.classifyScan("https://console.academorix.com/r/qr_Zk3-9x_Tq"), {
    kind: "record",
    ref: "qr_Zk3-9x_Tq",
    display: false,
  });
  assert.deepEqual(scan.classifyScan("tok_abc123XYZ"), {
    kind: "record",
    ref: "tok_abc123XYZ",
    display: false,
  });
  // A card's `ath_` id is not a display id.
  assert.equal(scan.classifyScan("ath_01HZX").display, undefined);
  assert.equal(scan.classifyScan("https://c.example/r/ATH-000123")?.display, true);
});

test("anything else is unreadable, never sent on", () => {
  for (const bad of [
    "",
    "   ",
    "ab",
    "https://evil.example/phish",
    "https://console.academorix.com/teams",
    "https://console.academorix.com/r/",
    "ATH 000123",
    "a/b/c?x=1",
    "academorix://other?code=482913",
    "x".repeat(300),
  ])
    assert.equal(scan.classifyScan(bad), null, JSON.stringify(bad));
});

// --- which session a check-in goes to -----------------------------------------------------------

// The station's rows: an id and a state, never a name (review M2).
const row = (athleteId, state) => ({ athleteId, state });
const session = (eventId, phase, startsAt, athletes, extra = {}) => ({
  eventId,
  title: eventId,
  teamName: "U10",
  startsAt,
  endsAt: startsAt,
  phase,
  cancelled: false,
  counts: { expected: 0, here: 0, notComing: 0, pickedUp: 0, total: athletes.length },
  athletes,
  canCheckIn: true,
  ...extra,
});

test("an expected athlete is checked in to the session that is arriving, before a later one", () => {
  const later = session("evt_later", "upcoming", "2026-10-16T18:00:00Z", [
    row("ath_1", "expected"),
  ]);
  const now = session("evt_now", "arriving", "2026-10-16T16:00:00Z", [row("ath_1", "expected")]);
  const plan = scan.planCheckIn([later, now], "ath_1");
  assert.equal(plan.kind, "check_in");
  assert.equal(plan.session.eventId, "evt_now");
});

test("an athlete already in, not coming, off the board or in a session the desk can't touch", () => {
  const here = session("evt_a", "live", "2026-10-16T16:00:00Z", [row("ath_1", "checked_in")]);
  assert.equal(scan.planCheckIn([here], "ath_1").kind, "already");
  const declined = session("evt_b", "arriving", "2026-10-16T16:00:00Z", [
    row("ath_2", "not_coming"),
  ]);
  assert.equal(scan.planCheckIn([declined], "ath_2").kind, "not_coming");
  assert.equal(scan.planCheckIn([here], "ath_9").kind, "not_expected");
  const locked = session("evt_c", "arriving", "2026-10-16T16:00:00Z", [row("ath_3", "expected")], {
    canCheckIn: false,
  });
  assert.equal(scan.planCheckIn([locked], "ath_3").kind, "no_access");
});

test("a cancelled session is not on the board", () => {
  const cancelled = session(
    "evt_x",
    "arriving",
    "2026-10-16T16:00:00Z",
    [row("ath_1", "expected")],
    { cancelled: true },
  );
  assert.equal(scan.planCheckIn([cancelled], "ath_1").kind, "not_expected");
});

test("a pickup code can only belong to a session where someone is on site and the desk may release", () => {
  const empty = session("evt_empty", "live", "2026-10-16T16:00:00Z", [row("ath_1", "expected")]);
  const live = session("evt_live", "live", "2026-10-16T16:00:00Z", [row("ath_2", "checked_in")]);
  const waiting = session("evt_done", "finished", "2026-10-16T14:00:00Z", [row("ath_3", "done")]);
  const gone = session("evt_gone", "finished", "2026-10-16T12:00:00Z", [row("ath_4", "picked_up")]);
  const noRight = session("evt_no", "live", "2026-10-16T16:00:00Z", [row("ath_5", "checked_in")], {
    canCheckIn: false,
  });
  assert.deepEqual(
    scan.pickupSessions([empty, gone, noRight, waiting, live]).map((s) => s.eventId),
    ["evt_live", "evt_done"],
  );
});

// --- the extra windows --------------------------------------------------------------------------

test("in the desktop app the station and the schedule are windows of their own", async () => {
  const calls = [];
  globalThis.__TAURI__ = { core: { invoke: async (cmd, args) => void calls.push([cmd, args]) } };
  const nav = [];
  await desktop.openKiosk((p) => nav.push(p));
  await desktop.openScheduleWindow();
  await desktop.setKioskLocked(true);
  await desktop.exitKiosk((p) => nav.push(p));
  assert.deepEqual(calls, [
    ["open_kiosk", undefined],
    ["open_schedule_window", undefined],
    ["set_kiosk_locked", { locked: true }],
    ["exit_kiosk", undefined],
  ]);
  assert.deepEqual(nav, []);
});

test("a failed window command rejects so the page can say so", async () => {
  globalThis.__TAURI__ = {
    core: {
      invoke: async () => {
        throw new Error("no window");
      },
    },
  };
  await assert.rejects(
    desktop.openKiosk(() => assert.fail()),
    /no window/,
  );
});

test("in a browser the station is a page and leaving it goes where it is told", async () => {
  const nav = [];
  await desktop.openKiosk((p, o) => nav.push([p, o]));
  await desktop.setKioskLocked(true);
  globalThis.document = { fullscreenElement: null };
  await desktop.exitKiosk((p, o) => nav.push([p, o]), "/signed-out");
  delete globalThis.document;
  // H2: both ways replace the history entry, so Back can't return to the console.
  assert.deepEqual(nav, [
    ["/front-desk/kiosk", { replace: true }],
    ["/signed-out", { replace: true }],
  ]);
});

// --- nothing recorded on the station ------------------------------------------------------------

test("session replay is off on the station and nowhere else on the front desk", () => {
  const blocked = [...replay.REPLAY_BLOCKED_ROUTES, desktop.KIOSK_ROUTE];
  for (const path of ["/front-desk/kiosk", "/front-desk/kiosk?x=1", "/front-desk/kiosk/"]) {
    assert.equal(replay.replayAllowedOn(path, blocked), false, path);
    assert.equal(desktop.isKioskPath(path.split("?")[0]), true, path);
  }
  for (const path of ["/front-desk", "/front-desk/visitors", "/front-desk/kiosks", "/athletes"]) {
    assert.equal(replay.replayAllowedOn(path, blocked), true, path);
    assert.equal(desktop.isKioskPath(path), false, path);
  }
});
