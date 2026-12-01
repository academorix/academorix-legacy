// Academorix file contract:
// Purpose: the Electron launcher's "today" model: off with the flag, sessions as time and team only (never a child), the
//          waiting count, text main would refuse cleaned, sizes inside main's limits, and main's navigate event read as data.
// Boundary: tests over the pure model and the desktop catalogues; the shell, React and the API are not loaded.
// Runtime: node --test (scripts/run-node-tests.mjs).
// Governing contract: lib/electron-launcher-model.ts; apps/desktop functions/today-model.function.ts; ACA-1201.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  LAUNCHER_MAX_ITEMS,
  LAUNCHER_MAX_LABEL,
  LAUNCHER_OFF,
  launcherModel,
  menuText,
  navigatePath,
  type LauncherSession,
  type LauncherWords,
} from "../electron-launcher-model";

const words: LauncherWords = {
  tooltip: "Academorix launcher",
  openLauncher: "Open the launcher",
  openApp: "Show Academorix",
  sessionsHeading: "Today's sessions",
  noSessions: "No sessions today",
  session: (time, team) => `${time} · ${team}`,
  waitingHeading: "Waiting for you",
  nothingWaiting: "Nothing waits for you",
  waiting: (count) => `${count} things wait for you`,
};
const time = (iso: string) => iso.slice(11, 16);
const session = (id: string, startsAt: string, teamName = "U12 Falcons"): LauncherSession => ({
  id,
  startsAt,
  teamName,
  cancelled: false,
});

test("flag off: the off model, whatever the data", () => {
  const model = launcherModel({
    enabled: false,
    sessions: [session("evt_1", "2026-11-29T16:00:00Z")],
    waiting: 3,
    words,
    time,
  });
  assert.deepEqual(model, LAUNCHER_OFF);
  assert.deepEqual(model, { enabled: false });
});

test("sessions are time and team, in order, cancelled ones left out, each opening its session", () => {
  const model = launcherModel({
    enabled: true,
    sessions: [
      session("evt_2", "2026-11-29T18:00:00Z", "U14 Hawks"),
      session("evt_1", "2026-11-29T16:00:00Z"),
      { ...session("evt_3", "2026-11-29T17:00:00Z"), cancelled: true },
    ],
    waiting: 0,
    words,
    time,
  });
  assert.ok(model.enabled);
  assert.deepEqual(model.sections[0], {
    heading: "Today's sessions",
    items: [
      { id: "evt_1", label: "16:00 · U12 Falcons", path: "/schedule/calendar?open=evt_1" },
      { id: "evt_2", label: "18:00 · U14 Hawks", path: "/schedule/calendar?open=evt_2" },
    ],
    empty: "No sessions today",
  });
  assert.deepEqual(model.sections[1], {
    heading: "Waiting for you",
    items: [],
    empty: "Nothing waits for you",
  });
});

test("what waits is one row with the count; unknown data leaves its section out", () => {
  const model = launcherModel({ enabled: true, sessions: null, waiting: 3, words, time });
  assert.ok(model.enabled);
  assert.equal(model.sections.length, 1);
  assert.deepEqual(model.sections[0]?.items, [
    { id: "waiting", label: "3 things wait for you", path: "/" },
  ]);
  const none = launcherModel({ enabled: true, sessions: null, waiting: null, words, time });
  assert.ok(none.enabled);
  assert.deepEqual(none.sections, []);
});

test("main's limits hold: at most eight rows, labels capped, no control characters or backslashes", () => {
  const many = Array.from({ length: 12 }, (_, i) =>
    session(`evt_${i}`, `2026-11-29T${String(8 + i).padStart(2, "0")}:00:00Z`),
  );
  const model = launcherModel({
    enabled: true,
    sessions: [...many, session("evt_x", "2026-11-29T07:00:00Z", `A\\B\u0007C${"x".repeat(300)}`)],
    waiting: null,
    words,
    time,
  });
  assert.ok(model.enabled);
  const items = model.sections[0]?.items ?? [];
  assert.equal(items.length, LAUNCHER_MAX_ITEMS);
  for (const item of items) {
    assert.ok(item.label.length <= LAUNCHER_MAX_LABEL, item.label);
    for (const ch of item.label) {
      const c = ch.charCodeAt(0);
      assert.ok(c >= 32 && c !== 127 && c !== 92, item.label);
    }
  }
  assert.match(items[0]?.label ?? "", /^07:00 · A B C/);
  assert.equal(menuText("  a \n b  "), "a b");
});

test("a session row never names a person: only the team name and the time reach it", () => {
  const source = readFileSync(new URL("../electron-launcher-model.ts", import.meta.url), "utf8");
  assert.doesNotMatch(source, /athlete|firstName|lastName|guardian/i);
  const component = readFileSync(
    new URL("../../components/dashboard/electron-launcher.tsx", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(component, /\.mine\b|firstName|lastName/);
  assert.match(component, /teamName: e\.team\.name/);
});

test("main's navigate event is read as data: only the console's own paths", () => {
  assert.equal(
    navigatePath({ path: "/schedule/calendar?open=evt_1" }),
    "/schedule/calendar?open=evt_1",
  );
  for (const odd of [
    null,
    "x",
    {},
    { path: 1 },
    { path: "https://evil.example/" },
    { path: "//evil.example/" },
    { path: "/a\\b" },
    { path: "/a\u0000b" },
    { path: `/${"x".repeat(3000)}` },
  ])
    assert.equal(navigatePath(odd), null, JSON.stringify(odd));
});

test("the launcher's words exist in English, Arabic and Russian, with the same placeholders", () => {
  const read = (lang: string): Record<string, string> =>
    JSON.parse(
      readFileSync(
        new URL(`../../constants/desktop-strings/${lang}.json`, import.meta.url),
        "utf8",
      ),
    );
  const en = read("en");
  const prefix = ["console", "desktop", "launcher"].join(".");
  const keys = Object.keys(en).filter((k) => k.startsWith(`${prefix}.`));
  assert.equal(keys.length, 9);
  for (const lang of ["ar", "ru"]) {
    const cat = read(lang);
    for (const key of keys) assert.ok((cat[key] ?? "").length > 0, `${lang}: ${key}`);
    assert.match(cat[`${prefix}.session`] ?? "", /\{time\}.*\{team\}/);
  }
});
