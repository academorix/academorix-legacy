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

const root = fileURLToPath(new URL("../..", import.meta.url));
const source = (path) => readFileSync(`${root}${path}`, "utf8");
let server;
let guard;
let signout;
let lock;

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
  guard = await server.ssrLoadModule("/src/functions/kiosk-guard.function.ts");
  signout = await server.ssrLoadModule("/src/functions/kiosk-signout.function.ts");
  lock = await server.ssrLoadModule("/src/functions/kiosk-lock.function.ts");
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

// --- H2 ------------------------------------------------------------------------------------------

test("H2: the open station may navigate only to itself and the sign-in pages", () => {
  for (const ok of ["/front-desk/kiosk", "/front-desk/kiosk/", "/sign-in", "/signed-out"])
    assert.equal(guard.kioskNavigationAllowed(ok, false), true, ok);
  // Back, a link or a typed in-app route into the console is refused.
  for (const no of ["/", "/front-desk", "/schedule/calendar", "/settings", "/front-desk/kioskx"])
    assert.equal(guard.kioskNavigationAllowed(no, false), false, no);
  // The station's own exits say so first.
  assert.equal(guard.kioskNavigationAllowed("/front-desk", true), true);
});

test("H2: an error on the station leads back to the station, never into the console", () => {
  assert.deepEqual(guard.routeErrorEscape("/front-desk/kiosk"), {
    to: "/front-desk/kiosk",
    station: true,
  });
  assert.deepEqual(guard.routeErrorEscape("/front-desk/kiosk/"), {
    to: "/front-desk/kiosk",
    station: true,
  });
  assert.deepEqual(guard.routeErrorEscape("/front-desk"), { to: "/", station: false });
  // The wiring: the error page takes its way out from the guard, and the station blocks navigation.
  const rootPage = source("src/app/root.tsx");
  assert.match(rootPage, /routeErrorEscape\(useLocation\(\)\.pathname\)/);
  assert.match(rootPage, /escape\.station \? \(\s*<a[^>]*href=\{escape\.to\}/);
  const view = source(`${dir}kiosk-view.tsx`);
  assert.match(view, /useBlocker\(/);
  assert.match(view, /kioskNavigationAllowed\(nextLocation\.pathname, leaving\.current\)/);
  assert.match(view, /void navigate\(path, \{ replace: true, \.\.\.options \}\)/);
});

test("H2: the console's two ways in open the station with a replace navigation", () => {
  for (const file of [
    "src/components/dashboard/front-desk/reception-view.tsx",
    "src/components/dashboard/apps/apps-page.tsx",
  ])
    assert.match(
      source(file),
      /openKiosk\(\(path, options\) => void navigate\(path, options\), owner\)/,
      file,
    );
});

// --- L1 ------------------------------------------------------------------------------------------

test("L1: locking the station (and ending its session) clears every toast", () => {
  const view = source(`${dir}kiosk-view.tsx`);
  const lockBody =
    /const lock = useCallback\(\(\) => \{([\s\S]*?)\}, \[\]\);/.exec(view)?.[1] ?? "";
  assert.match(lockBody, /notify\.clearAll\(\);[\s\S]*setLocked\(true\)/);
  assert.match(view, /const endSession = useCallback\(async \(\) => \{\s*notify\.clearAll\(\);/);
  // `clearAll` is the toast queue's own clear, not a loop over ids the page might have lost.
  assert.match(source("src/components/platform/notify.ts"), /clearAll: \(\) => toast\.clear\(\)/);
});

// --- L2 ------------------------------------------------------------------------------------------

test("L2: a station whose lock record is gone signs out instead of offering a new PIN", () => {
  const view = source(`${dir}kiosk-view.tsx`);
  // Decided once, on mount, from the pure rule (lib/kiosk-lock `lockRecordMissing`).
  assert.match(view, /judgeOpening\(storage, tabStorage, key, Date\.now\(\)\)/);
  assert.match(view, /if \(orphaned\) void endSession\(\)/);
  // The "orphaned" screen replaces the lock screen, so "Set a PIN" is never rendered for it.
  assert.ok(view.indexOf("if (orphaned)") < view.indexOf("<LockScreen"));
  // The first-run verdict (the note's, kept for this tab) is spent when the PIN is saved.
  assert.match(view, /clearStationOpening\(tabStorage\);\s*setRecord\(saved\)/);
  // Opening the station from the console is what leaves the note, naming who pressed.
  assert.match(
    source("src/functions/desktop.function.ts"),
    /markStationEntry\(window\.localStorage, owner, Date\.now\(\)\)/,
  );
});

// --- M3 ------------------------------------------------------------------------------------------

test("M3: the station doesn't count as console activity; the console shell still does", () => {
  const rootPage = source("src/app/root.tsx");
  const gate = (name) =>
    new RegExp(`export function ${name}\\(\\) \\{([\\s\\S]*?)\\n\\}\\n`).exec(rootPage)?.[1] ?? "";
  const station = gate("KioskGate");
  const console_ = gate("ConsoleGate");
  assert.ok(station.length > 100 && console_.length > 100, "found both gates");
  // Calling the beacon on the station is what kept a desk tab's idle sign-out from ever firing.
  assert.doesNotMatch(station.replace(/\/\/.*$/gm, ""), /useConsoleActivityBeacon/);
  assert.match(console_, /useConsoleActivityBeacon\(\)/);
  // Nothing else on the station's route feeds the shared activity timestamp either.
  for (const f of ["kiosk-view", "kiosk-station", "lock-screen", "pin-pad", "pin-entry"])
    assert.doesNotMatch(source(`${dir}${f}.tsx`), /noteConsoleActivity|desk-idle/);
});

// --- M1 ------------------------------------------------------------------------------------------

test("M1: at the station a pickup's release and 'not on list' wait for the staff PIN, then clear", () => {
  const sheet = source("src/components/dashboard/front-desk/pickup-sheet.tsx");
  // Verify (code or "not on list") runs only through the guard's PIN callback.
  assert.match(
    sheet,
    /onPress: \(\) =>\s*\(guard \? guard\.requirePin\(\(\) => void submit\(\)\) : void submit\(\)\)/,
  );
  // The outcome (it names the collector) is dropped from state after the guard's delay.
  assert.match(
    sheet,
    /setTimeout\(\(\) => \{\s*setResult\(null\);\s*resetVerify\(\);\s*closeRef\.current\(\);\s*\}, clearAfterMs\)/,
  );
  // The station hands the sheet that guard, and asks for the PIN with the lock's own dialog.
  const station = source(`${dir}kiosk-station.tsx`);
  assert.match(
    station,
    /requirePin: \(run\) =>\s*setPinAsk\(\{ run, description: t\("console\.kiosk\.pickup\.pinDescription"\) \}\),\s*clearAfterMs: RESULT_MS/,
  );
  assert.match(station, /<PickupSheet guard=\{pickupGuard\}/);
  assert.match(station, /<PinConfirm[\s\S]*?ask\?\.run\(\)/);
  // A scan can't land in the PIN dialog as a PIN attempt, nor open a second pickup under it.
  assert.match(
    station,
    /useScanner\(\(code\) => void onScan\(code\), pickup === null && pinAsk === null\)/,
  );
});

// --- H3 + M2 -------------------------------------------------------------------------------------

test("H3: the station's search is the station-only lookup, not the reception search", () => {
  const station = source(`${dir}kiosk-station.tsx`);
  assert.match(station, /useStationLookup\(q\)/);
  assert.match(station, /parseStationQuery\(q\.trim\(\)\) !== null/);
  assert.doesNotMatch(station, /useWalkInLookup|WalkInMatch|walkInLookup/);
  // The row shows the server's short label ("Sam K."), never a name the page assembled.
  assert.match(station, /<p className="font-medium">\{m\.label\}<\/p>/);
  // The hook is idle until the query has a first name and a last initial, and keeps nothing.
  const hooks = source("../../../packages/academorix/api/src/core/react/front-desk.tsx");
  assert.match(hooks, /enabled: parseStationQuery\(query\) !== null/);
  assert.match(hooks, /queryFn: \(\) => api\.stationLookup\(\{ q: query \}\)/);
  assert.match(hooks, /gcTime: 0/);
  // The client carries no tenant or scope for it: `q` is the only argument.
  const client = source("../../../packages/academorix/api/src/core/academy/front-desk.ts");
  assert.match(client, /stationLookup\(query: \{ q: string \}\)/);
  assert.match(client, /stationBoard\(\): Promise<StationBoard>/);
});

test("M2: the station reads counts and ids, never the reception board with its names", () => {
  const station = source(`${dir}kiosk-station.tsx`);
  assert.match(station, /useStationBoard\(\)/);
  assert.match(station, /useStationCheckIn\(\{ networkMode: "always" \}\)/);
  assert.doesNotMatch(
    station,
    /useReceptionBoard|useDeskCheckIn|useDeskBranch|useActiveScope|\.arrivals|pickupList|photoUrl/,
  );
  // The wire type for a station session has no name, photo, medical flag or pickup person.
  const wire = source(
    "../../../services/desk/front-desk/src/modules/front_desk/functions/wire.function.ts",
  );
  const stationSession =
    /export interface StationSessionWire \{([\s\S]*?)\n\}/.exec(wire)?.[1] ?? "";
  assert.match(stationSession, /athletes: \{ athleteId: string; state: string \}\[\]/);
  assert.doesNotMatch(stationSession, /name:|photoUrl|pickupList|hasMedicalAlert|pickedUpBy/);
});

// --- N1 ------------------------------------------------------------------------------------------

test("N1: the desktop window holds the lock whenever a PIN exists, locked or not", () => {
  const view = source(`${dir}kiosk-view.tsx`);
  assert.match(view, /const holdsLock = record !== null;/);
  assert.doesNotMatch(view, /holdsLock = record !== null && locked/);
  assert.match(view, /setKioskLocked\(holdsLock\)/);
});

// --- N2 ------------------------------------------------------------------------------------------

test("N2: the server answers first; a failed sign-out clears nothing and the station offers a retry", async () => {
  const mem = new Map();
  const storage = {
    getItem: (k) => mem.get(k) ?? null,
    setItem: (k, v) => void mem.set(k, v),
    removeItem: (k) => void mem.delete(k),
  };
  const key = lock.pinStorageKey("usr_1", "ten_1");
  await lock.savePin(storage, key, "4829", 2, 1000);
  lock.markStationOpen(storage, key);
  const calls = [];
  const deps = (fail) => ({
    serverSignOut: async () => {
      calls.push("server");
      if (fail) throw new Error("offline");
    },
    localSignOut: async () => void calls.push("local"),
    releaseWindow: async () => void calls.push("release"),
    storage,
    pinKey: key,
  });
  assert.equal(await signout.endStationSession(deps(true)), "failed");
  // Nothing was cleared and nothing else ran: the session is still live, so the PIN must stay.
  assert.deepEqual(calls, ["server"]);
  assert.notEqual(lock.readPin(storage, key), null);
  assert.equal(lock.isStationOpenFor(storage, key), true);
  assert.equal(lock.hasStationSignOutNote(storage), false);
  calls.length = 0;
  assert.equal(await signout.endStationSession(deps(false)), "ended");
  assert.deepEqual(calls, ["server", "release", "local"]);
  assert.equal(lock.readPin(storage, key), null);
  assert.equal(lock.isStationOpenFor(storage, key), false);
  assert.equal(lock.hasStationSignOutNote(storage), true);
  // The view uses it and shows the retry on failure.
  const view = source(`${dir}kiosk-view.tsx`);
  assert.match(view, /await endStationSession\(\{/);
  assert.match(view, /if \(ended === "failed"\) return setSignOutFailed\(true\)/);
  assert.match(view, /if \(orphaned \|\| signOutFailed\)/);
});

// --- N3 ------------------------------------------------------------------------------------------

test("N3: while a station is open on the device, every console route is the station", () => {
  assert.equal(guard.stationRedirect("/front-desk", true), "/front-desk/kiosk");
  assert.equal(guard.stationRedirect("/", true), "/front-desk/kiosk");
  assert.equal(guard.stationRedirect("/settings/branding", true), "/front-desk/kiosk");
  // The station itself and the sign-in pages are left alone, and with no flag nothing changes.
  for (const ok of ["/front-desk/kiosk", "/sign-in", "/signed-out"])
    assert.equal(guard.stationRedirect(ok, true), null, ok);
  assert.equal(guard.stationRedirect("/front-desk", false), null);
  // Wiring: the console gate redirects; the station sets the flag and only its exits clear it.
  const rootPage = source("src/app/root.tsx");
  assert.match(rootPage, /heldFor\(owner, \{ me: loaded/);
  assert.match(rootPage, /<Navigate replace to=\{held\} \/>/);
  const view = source(`${dir}kiosk-view.tsx`);
  assert.match(view, /if \(storage && key && record !== null\) markStationOpen\(storage, key\)/);
  // Cleared by the PIN-checked exit here, and by the completed sign-out (lib/kiosk-signout.ts).
  assert.equal((view.match(/clearStationOpen\(storage\)/g) ?? []).length, 1);
  assert.match(source("src/functions/kiosk-signout.function.ts"), /clearStationOpen\(storage\)/);
});

// --- desktop: no station entry until the shell confines it ----------------------------------------

test("desktop: the app offers no check-in station entry (browser-only for launch)", () => {
  const reception = source("src/components/dashboard/front-desk/reception-view.tsx");
  assert.match(
    reception,
    /\{(?:allowed\.desk && )?!isDesktop\(\) \? \(\s*<Button[\s\S]*?console\.kiosk\.reception\.open/,
  );
  const model = source("src/functions/apps-page-model.function.ts");
  assert.match(
    model,
    /FRONT_DESK_PATHS\.station\) && !input\.inDesktopApp\) out\.push\("station"\)/,
  );
  assert.doesNotMatch(model, /"stationWindow" : "station"/);
});

// --- N4 + N5 + N9 (endpoints) ---------------------------------------------------------------------

test("N4: a scan checks in, a name search only records arrived, the staff PIN checks in", () => {
  const station = source(`${dir}kiosk-station.tsx`);
  assert.match(station, /athleteId: plan\.row\.athleteId,\s*method,\s*\}\);/);
  assert.match(station, /run\(m, "staff"\)/);
  assert.match(station, /: void run\(m, "name"\)/);
  // The staff path asks for the PIN first; the name path never does.
  assert.match(station, /m\.state === "arrived"\s*\? requirePin\(\(\) => void run\(m, "staff"\)\)/);
  // The single switch point is the server's (services/academorix/academy/reception/src/modules/reception/actions/station.action.ts).
  const stationSource = source(
    "../../../services/desk/front-desk/src/modules/reception/actions/station.action.ts",
  );
  assert.match(
    stationSource,
    /STATION_CHECK_IN_STAGE[^=]*= \{\s*code: "checked_in",\s*staff: "checked_in",\s*name: "arrived",\s*\}/,
  );
});

test("N5 + N9: the station check-in is limited to today's board sessions, marked 'station', and the lookup is rate-limited POST", () => {
  const stationSource = source(
    "../../../services/desk/front-desk/src/modules/reception/actions/station.action.ts",
  );
  assert.match(
    stationSource,
    /boardSessions\(a, undefined, undefined, true\)[\s\S]*mine\.some\(\(s\) => s\.event\.id === req\.eventId\)/,
  );
  assert.match(stationSource, /source: "station"/);
  assert.match(stationSource, /method: "POST",\s*path: "\/front-desk\/station\/lookup"/);
  assert.match(stationSource, /hit\(stationLookups, rule, who/);
  assert.match(stationSource, /max: 30,\s*windowMs: 60_000/);
  assert.match(
    source("../../../packages/academorix/api/src/core/http/routes-engage.ts"),
    /endpoint: "POST \/front-desk\/station\/lookup"/,
  );
});

// --- N9 (console) --------------------------------------------------------------------------------

test("N9: the station empties the query cache on mount, and a pickup / check-in answer is not kept", () => {
  const view = source(`${dir}kiosk-view.tsx`);
  // Everything but the session's own reads (`me`, tenancy, config: ACA-2239) goes on mount.
  assert.match(
    view,
    /useEffect\(\(\) => \{\s*emptyStationCache\(queryClient\);\s*\}, \[queryClient\]\)/,
  );
  assert.doesNotMatch(view, /queryClient\.clear\(\)/);
  const hooks = source("../../../packages/academorix/api/src/core/react/front-desk.tsx");
  assert.match(
    hooks,
    /useDeskVerifyPickup = \(\) =>\s+useDeskWrite\("deskVerifyPickup", \["safety"\], 0, \{ networkMode: "always" \}\)/,
  );
  assert.match(hooks, /\.\.\.\(gcTime !== undefined \? \{ gcTime \} : \{\}\)/);
});

// --- N6 ------------------------------------------------------------------------------------------

test("N6: the 'opened on purpose' note is spent when the station mounts", () => {
  const view = source(`${dir}kiosk-view.tsx`);
  // Decided from the note first (useState initialiser), then cleared by an effect on mount.
  assert.ok(
    view.indexOf("judgeOpening(storage, tabStorage, key, Date.now())") < view.indexOf("N6"),
  );
  // `settleOpening` clears the note (and keeps its verdict for this tab, ACA-2239).
  assert.match(
    view,
    /useEffect\(\(\) => \{\s*if \(storage && key\) settleOpening\(storage, tabStorage, key, verdict\);\s*\}, \[storage, tabStorage, key, verdict\]\)/,
  );
});

// --- N7 ------------------------------------------------------------------------------------------

test("N7: the idle timeout can only be changed after the staff PIN", () => {
  const settings = source(`${dir}settings-dialog.tsx`);
  // The picker exists only in the "idle" step, which is reached only through "verify".
  const pickers = settings.match(/<IdlePicker/g) ?? [];
  assert.equal(pickers.length, 1);
  assert.match(settings, /step === "idle" \? \(\s*<IdlePicker/);
  assert.match(settings, /onVerified=\{\(pin\) => \{\s*setOldPin\(pin\);\s*setStep\(after\);/);
  assert.match(settings, /setAfter\("idle"\);\s*setStep\("verify"\)/);
});

// --- N10 -----------------------------------------------------------------------------------------

test("N10: the station imports the pickup sheet from its own file, not from the reception page", () => {
  const station = source(`${dir}kiosk-station.tsx`);
  assert.match(station, /from "\.\.\/pickup-sheet"/);
  assert.doesNotMatch(station, /reception-view/);
  const sheet = source("src/components/dashboard/front-desk/pickup-sheet.tsx");
  // The sheet pulls in neither the walk-in search nor the reception board.
  assert.doesNotMatch(sheet, /useWalkInLookup|useReceptionBoard|reception-view|openScheduleWindow/);
  assert.match(sheet, /export function PickupSheet/);
  // The reception page still uses it.
  assert.match(
    source("src/components/dashboard/front-desk/reception-view.tsx"),
    /from "\.\/pickup-sheet"/,
  );
});

// --- P1 ------------------------------------------------------------------------------------------

test("P1: 'Forgot the PIN' needs the cooldown; the sign-in page offers no automatic sign-in after a station sign-out", () => {
  const screen = source(`${dir}lock-screen.tsx`);
  assert.match(screen, /\{record && forgotPinOffered\(failures, lockedUntil, now\) \? \(/);
  assert.match(screen, /onMiss=\{\(n, until\) => \{\s*setFailures\(\(f\) => Math\.max\(f, n\)\);/);
  // The note: set by every station sign-out, read once by the sign-in page, cleared by a manual sign-in.
  assert.match(source("src/functions/kiosk-signout.function.ts"), /markStationSignOut\(storage\)/);
  const signIn = source("src/routes/sign-in.tsx");
  assert.match(signIn, /useState\(\(\) => deviceStationSignOutNote\(\)\)/);
  assert.match(
    signIn,
    /useGoogleOneTap\(identifying && !afterStation && Boolean\(GOOGLE_CLIENT_ID\)/,
  );
  assert.match(signIn, /if \(!identifying \|\| afterStation\) return;/);
  assert.match(
    signIn,
    /async function enter\([^)]*\) \{\s*\/\/[^\n]*\n\s*clearDeviceStationSignOutNote\(\);/,
  );
  assert.match(signIn, /if \(status === "ready"\) clearDeviceStationSignOutNote\(\)/);
});

// --- P2 ------------------------------------------------------------------------------------------

test("P2: the station refusal screens have a way out, for a role that can't and a module that is off", () => {
  const gate = source("src/components/dashboard/route-gate.tsx");
  assert.match(gate, /onStation \? <StationRefusal moduleOff \/> : <ModuleOffPage/);
  assert.match(gate, /onStation \? <StationRefusal moduleOff=\{false\} \/> : <NoAccessPage/);
  // The refusal page signs out (server first) and links nowhere else.
  const refusal = source(`${dir}station-refusal.tsx`);
  assert.match(refusal, /endStationSession\(\{/);
  assert.match(refusal, /console\.kiosk\.refusal\.signOut/);
  assert.doesNotMatch(refusal, /<Link|to="\/"/);
  // So does the view's own refusal (no permission, no storage).
  const view = source(`${dir}kiosk-view.tsx`);
  assert.match(view, /console\.kiosk\.refusal\.signOut/);
});

// --- P3 ------------------------------------------------------------------------------------------

test("P3: the station hold sits at the root, above every gate, so the routes outside the console gate are held too", () => {
  const rootPage = source("src/app/root.tsx");
  const hold = /function StationHold\(\) \{([\s\S]*?)\n\}\n/.exec(rootPage)?.[1] ?? "";
  assert.match(hold, /stationRedirect\(pathname, true\)/);
  assert.match(hold, /<Navigate replace to=\{held\} \/> : <Outlet \/>/);
  // It wraps the whole route tree (inside the session provider), not one gate.
  assert.match(rootPage, /<ConsoleSessionProvider>\s*<StationHold \/>/);
  const consoleGate =
    /export function ConsoleGate\(\) \{([\s\S]*?)\n\}\n/.exec(rootPage)?.[1] ?? "";
  assert.doesNotMatch(consoleGate, /stationRedirect|deviceStationOpenFor/);
  // The routes it must cover: only the station and sign-in pages stay reachable.
  for (const p of [
    "/onboarding/personal",
    "/onboarding/academy",
    "/invite/accept",
    "/handoff",
    "/custom-host",
  ])
    assert.equal(guard.stationRedirect(p, true), "/front-desk/kiosk", p);
  assert.equal(guard.stationRedirect("/sign-in", true), null);
  assert.match(source("README.md"), /another console host has none/);
});

// --- P4 ------------------------------------------------------------------------------------------

test("P4: a printed display id only records arrived; a card and a QR token check in", () => {
  const station = source(`${dir}kiosk-station.tsx`);
  assert.match(station, /method: "code" \| "name" = "code"/);
  assert.match(station, /checkInAthlete\(record\.publicId, target\.display \? "name" : "code"\)/);
  // An `ath_` id from a card goes straight through with the default "code".
  assert.match(station, /target\.kind === "athlete"\) return checkInAthlete\(target\.athleteId\)/);
});

// --- P5 ------------------------------------------------------------------------------------------

test("P5: reception marks a station arrival; the wire carries the source", () => {
  const reception = source("src/components/dashboard/front-desk/reception-view.tsx");
  assert.match(reception, /a\.state === "arrived" && a\.source === "station"/);
  assert.match(reception, /console\.rest\.reception\.arrivedAtStation/);
  assert.match(
    source("../../../services/desk/front-desk/src/modules/front_desk/functions/wire.function.ts"),
    /source\?: string;/,
  );
  assert.match(
    source("../../../packages/academorix/api/src/core/academy/front-desk.ts"),
    /source\?: "desk" \| "station"/,
  );
  // The hold: the station asks safety to record the arrival without telling the guardian.
  assert.match(
    source("../../../services/desk/front-desk/src/modules/front_desk/actions/reception.action.ts"),
    /holdNotice: req\.source === "station" && req\.stage === "arrived"/,
  );
});

// --- P7 ------------------------------------------------------------------------------------------

test("P7: the lookup counts both windows and refuses while the counter is down", () => {
  const stationSource = source(
    "../../../services/desk/front-desk/src/modules/reception/actions/station.action.ts",
  );
  assert.match(
    stationSource,
    /stationLookupRules = \[STATION_LOOKUP_RULE, STATION_LOOKUP_HOURLY_RULE\]/,
  );
  assert.match(stationSource, /await hit\(stationLookups, rule, who, Date\.now\(\), true\)/);
  assert.match(stationSource, /max: 600,\s*windowMs: 3_600_000/);
});

// --- R1 + R3 + R4 --------------------------------------------------------------------------------

test("R1: after a station sign-out the sign-in page offers no Google, Apple or UAE PASS button", () => {
  const signIn = source("src/routes/sign-in.tsx");
  assert.match(
    signIn,
    /const providers: readonly SocialProvider\[\] = afterStation \? \[\] : offeredProviders;/,
  );
});

test("R3: the console gate also spends the sign-in note once the session is ready", () => {
  const rootPage = source("src/app/root.tsx");
  const consoleGate =
    /export function ConsoleGate\(\) \{([\s\S]*?)\n\}\n/.exec(rootPage)?.[1] ?? "";
  assert.match(consoleGate, /if \(status === "ready"\) clearDeviceStationSignOutNote\(\)/);
});

test("R4: the station's module-off refusal waits for the module config (or the grace period)", () => {
  assert.equal(guard.refusalReady(false, false), false);
  assert.equal(guard.refusalReady(true, false), true);
  assert.equal(guard.refusalReady(false, true), true);
  const refusal = source(`${dir}station-refusal.tsx`);
  assert.match(
    refusal,
    /const ready = !moduleOff \|\| refusalReady\(liveModules\(\) !== null, graceElapsed\)/,
  );
  assert.match(refusal, /if \(!ready\) return <main aria-busy/);
});

test("R2: 'Forgot the PIN' exists only on the lock screen, and the refusal page's sign-out is for a member with no PIN", () => {
  // The one 'Forgot' button is the lock screen's, gated by the cooldown rule.
  assert.match(source(`${dir}lock-screen.tsx`), /forgotPinOffered\(failures, lockedUntil, now\)/);
  assert.doesNotMatch(source(`${dir}station-refusal.tsx`), /forgot/i);
  assert.doesNotMatch(source(`${dir}kiosk-view.tsx`), /console\.kiosk\.lock\.forgot/);
});

// --- S2 ------------------------------------------------------------------------------------------

test("S2: a record with ten misses signs the station out on mount and never shows the PIN pad", async () => {
  const mem = new Map();
  const storage = {
    getItem: (k) => mem.get(k) ?? null,
    setItem: (k, v) => void mem.set(k, v),
    removeItem: (k) => void mem.delete(k),
  };
  const key = lock.pinStorageKey("usr_1", "ten_1");
  await lock.savePin(storage, key, "4829", 2, 1000);
  const orphaned = () => lock.judgeOpening(storage, null, key, Date.now()).orphaned;
  assert.equal(orphaned(), false);
  for (let i = 0; i < lock.MAX_FAILURES; i++)
    await lock.verifyPin(storage, key, "0000", Date.now() + i * 600_000);
  // The view decides "orphaned" (sign out + "Try again", no pad) from exactly this.
  assert.equal(orphaned(), true);
  assert.match(
    source(`${dir}kiosk-view.tsx`),
    /judgeOpening\(storage, tabStorage, key, Date\.now\(\)\)/,
  );
});

// --- S5 ------------------------------------------------------------------------------------------

test("S5: the hold matches by session user where no member is loaded, and waits for it", () => {
  const owner = lock.pinStorageKey("usr_1", "ten_1");
  assert.equal(lock.ownerUserId(owner), "usr_1");
  const me = (userId, tenantId) => ({ me: { userId, tenantId }, sessionUserId: null });
  // A member is loaded: member AND academy must match.
  assert.equal(guard.heldFor(owner, me("usr_1", "ten_1")), true);
  assert.equal(guard.heldFor(owner, me("usr_2", "ten_1")), false);
  assert.equal(guard.heldFor(owner, me("usr_1", "ten_2")), false);
  // No member loaded (sign-up, invite, custom-host): the signed-in user id decides.
  const bare = (sessionUserId) => ({ me: null, sessionUserId });
  assert.equal(guard.heldFor(owner, bare("usr_1")), true);
  assert.equal(guard.heldFor(owner, bare("usr_2")), false);
  assert.equal(guard.heldFor(owner, bare(null)), false);
  assert.equal(guard.heldFor(null, bare("usr_1")), false);
  const rootPage = source("src/app/root.tsx");
  assert.match(
    rootPage,
    /if \(needSession && sessionUserId === undefined\) return <FullScreenSpinner \/>;/,
  );
  // custom-host: the exchange can't finish after the page was left.
  assert.match(
    source("src/routes/auth-status.tsx"),
    /if \(!mounted\.current\) return;\s*window\.location\.replace/,
  );
});

// --- ACA-722 -------------------------------------------------------------------------------------

test("ACA-722: the desk's check-in and visitor writes are tried at once, never paused offline", () => {
  const always = '({ networkMode: "always" })';
  const sites = {
    "src/components/dashboard/front-desk/reception-view.tsx": ["useDeskCheckIn"],
    "src/components/dashboard/front-desk/visitors-view.tsx": [
      "useCheckOutVisitor",
      "useAssignVisitorEscort",
      "useCheckInVisitor",
    ],
    [`${dir}kiosk-station.tsx`]: ["useStationCheckIn"],
  };
  for (const [file, hooks] of Object.entries(sites)) {
    const s = source(file);
    for (const hook of hooks) {
      assert.ok(s.includes(`${hook}${always}`), `${file}: ${hook}`);
      assert.ok(!s.includes(`${hook}()`), `${file}: ${hook}() left`);
    }
  }
});
