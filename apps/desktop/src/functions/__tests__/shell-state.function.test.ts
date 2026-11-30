// Academorix file contract:
// Purpose: the welcome's marker and the shell preferences in the app's data folder: once per install, a link wins and is
//          recorded, an unreadable folder never holds anyone behind the welcome, only a testing build forgets; the prefs file
//          keeps its defaults and a missing `sounds` keeps the stored one; the notifications' marker records the press.
// Boundary: tests over an in-memory file port; no disk, no Electron.
// Runtime: node --test.
// Governing contract: functions/shell-state.function.ts; src-tauri/src/welcome.rs, prefs.rs.

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  NOTIFY_MARKER,
  notifyMarker,
  PREFS_FILE,
  prefsStore,
  WELCOME_MARKER,
  welcomeMarker,
  type DataFilePort,
} from "../shell-state.function.ts";

function memory(opts: { broken?: boolean } = {}) {
  const store = new Map<string, string>();
  const warnings: string[] = [];
  const files: DataFilePort = {
    read: async (name) => {
      if (opts.broken) throw new Error("no data folder");
      return store.get(name) ?? null;
    },
    write: async (name, text) => {
      if (opts.broken) throw new Error("no data folder");
      store.set(name, text);
    },
    remove: async (name) => {
      store.delete(name);
    },
  };
  return { store, files, warnings, warn: (m: string) => warnings.push(m) };
}

test("the welcome is due once per install: finishing records the empty marker under the Tauri name", async () => {
  const m = memory();
  const w = welcomeMarker(m.files, { testing: false, skip: false, warn: m.warn });
  assert.deepEqual(await w.status({ openedByLink: false }), { pending: true });
  await w.finish();
  assert.equal(WELCOME_MARKER, "welcomed");
  assert.equal(m.store.get("welcomed"), "");
  assert.deepEqual(await w.status({ openedByLink: false }), { pending: false });
  await w.finish();
  assert.equal(m.store.size, 1);
});

test("a link always wins: not shown, and recorded as seen", async () => {
  const m = memory();
  const w = welcomeMarker(m.files, { testing: false, skip: false, warn: m.warn });
  assert.deepEqual(await w.status({ openedByLink: true }), { pending: false });
  assert.ok(m.store.has(WELCOME_MARKER));
  assert.deepEqual(await w.status({ openedByLink: false }), { pending: false });
});

test("a folder that can't be read counts as seen, and a failed write only warns", async () => {
  const m = memory({ broken: true });
  const w = welcomeMarker(m.files, { testing: false, skip: false, warn: m.warn });
  assert.deepEqual(await w.status({ openedByLink: false }), { pending: false });
  const writeFails = memory();
  const failing: DataFilePort = {
    ...writeFails.files,
    write: async () => {
      throw new Error("read-only");
    },
  };
  const w2 = welcomeMarker(failing, { testing: false, skip: false, warn: writeFails.warn });
  await w2.finish();
  assert.deepEqual(writeFails.warnings, ["could not record that the welcome was seen"]);
});

test("the skip switch (automated tests) turns it off; only a testing build can show it again", async () => {
  const m = memory();
  const skipped = welcomeMarker(m.files, { testing: false, skip: true, warn: m.warn });
  assert.deepEqual(await skipped.status({ openedByLink: false }), { pending: false });

  const prod = welcomeMarker(m.files, { testing: false, skip: false, warn: m.warn });
  await prod.finish();
  assert.equal(await prod.forget(), false);
  assert.ok(m.store.has(WELCOME_MARKER));

  const staging = welcomeMarker(m.files, { testing: true, skip: false, warn: m.warn });
  assert.equal(await staging.forget(), true);
  assert.deepEqual(await staging.status({ openedByLink: false }), { pending: true });
});

test("prefs: defaults on, saved as JSON under the Tauri name, a missing sounds keeps the stored one", async () => {
  const m = memory();
  const p = prefsStore(m.files, m.warn);
  assert.deepEqual(await p.get(), { tray: true, badge: true, sounds: true });
  assert.deepEqual(await p.set({ tray: false, badge: true, sounds: false }), {
    tray: false,
    badge: true,
    sounds: false,
  });
  assert.equal(PREFS_FILE, "shell-prefs.json");
  assert.deepEqual(JSON.parse(m.store.get(PREFS_FILE) ?? "null"), {
    tray: false,
    badge: true,
    sounds: false,
  });
  assert.deepEqual(await p.set({ tray: true, badge: false, sounds: null }), {
    tray: true,
    badge: false,
    sounds: false,
  });
  // A fresh store reads what was saved.
  assert.deepEqual(await prefsStore(m.files, m.warn).get(), {
    tray: true,
    badge: false,
    sounds: false,
  });
});

test("prefs: an unreadable folder gives the defaults and a failed save only warns", async () => {
  const m = memory({ broken: true });
  const p = prefsStore(m.files, m.warn);
  assert.deepEqual(await p.get(), { tray: true, badge: true, sounds: true });
  assert.deepEqual(await p.set({ tray: false, badge: false, sounds: null }), {
    tray: false,
    badge: false,
    sounds: true,
  });
  assert.deepEqual(m.warnings, ["could not save the shell preferences"]);
});

test("notifications: not asked until the press, which is recorded as an empty marker and kept across runs", async () => {
  const m = memory();
  const first = notifyMarker(m.files, m.warn);
  assert.equal(await first.asked(), false);
  await first.record();
  assert.equal(NOTIFY_MARKER, "notify-asked");
  assert.equal(m.store.get("notify-asked"), "");
  assert.equal(await first.asked(), true);
  assert.equal(await notifyMarker(m.files, m.warn).asked(), true, "a later run reads it back");
  assert.deepEqual(m.warnings, []);
});

test("notifications: an unreadable folder is not asked; a failed write still counts for this run and only warns", async () => {
  const m = memory({ broken: true });
  const marker = notifyMarker(m.files, m.warn);
  assert.equal(await marker.asked(), false);
  await marker.record();
  assert.equal(await marker.asked(), true);
  assert.deepEqual(m.warnings, ["could not record that notifications were turned on"]);
});
