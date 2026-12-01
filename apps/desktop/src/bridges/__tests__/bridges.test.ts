// Academorix file contract:
// Purpose: the bridge contract at run time: every key has its windows and a parser, inputs are checked, the dispatch admits
//          before it runs and refuses a missing, extra or out-of-step bridge; auth and launcher bridges do what they say.
// Boundary: tests over fakes (keychain, launcher, IPC); Electron is never loaded.
// Runtime: node --test.
// Governing contract: bridges/*.bridge.ts, bridges/generated/*; README "The bridge".

import assert from "node:assert/strict";
import { test } from "node:test";

import type { EndResult } from "../../functions/end-session.function.ts";
import type { SessionKeychain } from "../../functions/keychain.function.ts";
import { LAUNCHER_OFF } from "../../functions/today-model.function.ts";
import type { TodayModel } from "../../types/today.type.ts";
import { authBridges } from "../auth.bridge.ts";
import {
  BridgeInputError,
  defineBridge,
  type BridgeContext,
  type RegisteredBridge,
} from "../bridge.kind.ts";
import { BRIDGE_WINDOWS, DESKTOP_EVENTS } from "../generated/allow-list.constant.ts";
import { registerBridges, SHELL_KEYS } from "../generated/dispatch.function.ts";
import { launcherBridges } from "../launcher.bridge.ts";
import { shellBridges } from "../shell.bridge.ts";
import {
  notifyMarker,
  prefsStore,
  welcomeMarker,
  type DataFilePort,
} from "../../functions/shell-state.function.ts";
import type { MenuState, ShellCommand, ShellPrefs } from "../../types/shell.type.ts";
import { admitSender, type SenderFacts } from "../../functions/check-sender.function.ts";
import { APP_ORIGIN } from "../../constants/origin.constant.ts";

const MAIN: BridgeContext = { window: "main" };

function fakeKeychain() {
  const state: { token: string | null; ending: boolean } = { token: null, ending: false };
  const keychain: SessionKeychain = {
    token: {
      get: async () => state.token,
      set: async (t) => {
        state.token = t;
      },
    },
    ending: {
      get: async () => state.ending,
      set: async (on) => {
        state.ending = on;
      },
      held: async () => state.ending,
      unmark: async () => {
        state.ending = false;
      },
    },
    clear: async () => {
      state.token = null;
      state.ending = false;
    },
  };
  return { state, keychain };
}

function fakeShell() {
  const files = new Map<string, string>();
  const port: DataFilePort = {
    read: async (name) => files.get(name) ?? null,
    write: async (name, text) => {
      files.set(name, text);
    },
    remove: async (name) => {
      files.delete(name);
    },
  };
  const seen: {
    applied: ShellPrefs[];
    badge: number[];
    labels: Readonly<Record<string, string>>[];
    states: MenuState[];
    commands: (readonly ShellCommand[])[];
    typing: boolean[];
    shown: [string, string][];
    login: boolean;
    link: boolean;
    supported: boolean;
    held: string[];
    listening: number;
  } = {
    applied: [],
    badge: [],
    labels: [],
    states: [],
    commands: [],
    typing: [],
    shown: [],
    login: false,
    link: false,
    supported: true,
    held: [],
    listening: 0,
  };
  const bridges = shellBridges({
    welcome: welcomeMarker(port, { testing: false, skip: false, warn: () => undefined }),
    openedByLink: () => seen.link,
    pageListening: () => {
      seen.listening++;
      const navigate = seen.held;
      seen.held = [];
      return { navigate };
    },
    prefs: prefsStore(port, () => undefined),
    applyPrefs: (p) => seen.applied.push(p),
    openAtLogin: {
      get: () => seen.login,
      set: (enabled) => {
        seen.login = enabled;
        return { enabled, failed: false };
      },
    },
    setBadge: (count) => seen.badge.push(count),
    menu: {
      setText: (labels) => seen.labels.push(labels),
      setState: (state) => seen.states.push(state),
      setTyping: (typing) => seen.typing.push(typing),
      setCommands: (commands) => seen.commands.push(commands),
    },
    notify: {
      supported: () => seen.supported,
      marker: notifyMarker(port, () => undefined),
      show: (title, body) => seen.shown.push([title, body]),
    },
  });
  return { files, seen, bridges };
}

function all() {
  const k = fakeKeychain();
  const shell = fakeShell();
  const log: string[] = [];
  const ended: EndResult = { outcome: "wiped", cause: "network" };
  const models: TodayModel[] = [];
  const bridges: RegisteredBridge[] = [
    ...authBridges({
      keychain: k.keychain,
      endSession: async () => ended,
      settle: async () => ({ outcome: "none" }),
      onSignedOut: () => log.push("signed-out"),
    }),
    ...launcherBridges({
      setToday: (m) => {
        models.push(m);
        return { shortcut: m.enabled };
      },
    }),
    ...shell.bridges,
  ];
  const byKey = new Map(bridges.map((b) => [b.key, b]));
  const call = (key: string, input?: unknown) => {
    const b = byKey.get(key);
    if (!b) throw new Error(`no ${key}`);
    return b.run(input, MAIN);
  };
  return { k, shell, log, models, bridges, call };
}

test("the shell's bridges are exactly the shell's part of the allow-list, each with its windows", () => {
  const { bridges } = all();
  assert.deepEqual(bridges.map((b) => b.key).sort(), [...SHELL_KEYS]);
  const allowed = new Map<string, readonly string[]>(Object.entries(BRIDGE_WINDOWS));
  for (const b of bridges) assert.deepEqual([...b.windows], [...(allowed.get(b.key) ?? [])], b.key);
  assert.deepEqual(Object.keys(DESKTOP_EVENTS).sort(), [
    "desktop:menu",
    "desktop:navigate",
    "desktop:palette",
    "desktop:welcome",
    "menu:command",
    "peripherals.scan",
  ]);
  // Every key and event serves the main window only (the kiosk and schedule windows are plan R2).
  for (const windows of [...Object.values(BRIDGE_WINDOWS), ...Object.values(DESKTOP_EVENTS)])
    assert.deepEqual([...windows], ["main"]);
});

test("the token goes in and out of the keychain; a bad token or any input to a no-input key is refused", async () => {
  const w = all();
  assert.equal(await w.call("auth.get_token"), null);
  await w.call("auth.set_token", { token: "fake-token-abc" });
  assert.equal(await w.call("auth.get_token"), "fake-token-abc");
  await assert.rejects(w.call("auth.set_token", { token: "a\nb" }), BridgeInputError);
  await assert.rejects(w.call("auth.set_token", "fake-token-abc"), BridgeInputError);
  await assert.rejects(w.call("auth.get_token", { sneak: 1 }), BridgeInputError);
  await w.call("auth.clear_token");
  assert.equal(w.k.state.token, null);
  assert.deepEqual(w.log, ["signed-out"]);
});

test("sign-out answers the rule's result and always drops the launcher; settle drops it only after an end", async () => {
  const w = all();
  assert.deepEqual(await w.call("auth.sign_out"), { outcome: "wiped", cause: "network" });
  assert.deepEqual(await w.call("auth.settle"), { outcome: "none" });
  assert.deepEqual(w.log, ["signed-out"]);
});

test("the launcher takes a checked model only", async () => {
  const w = all();
  assert.deepEqual(await w.call("launcher.set_today", { enabled: false }), { shortcut: false });
  assert.equal(w.models[0], LAUNCHER_OFF);
  await assert.rejects(
    w.call("launcher.set_today", { enabled: true, sections: [] }),
    BridgeInputError,
  );
  assert.equal(w.models.length, 1);
});

test("the dispatch admits every call before the bridge runs, and refuses the rest", async () => {
  const w = all();
  const handlers = new Map<string, (event: string, input: unknown) => Promise<unknown>>();
  const refused: string[] = [];
  registerBridges<string>(
    { handle: (channel, listener) => handlers.set(channel, listener) },
    w.bridges,
    (event) => (event === "ours" ? MAIN : null),
    (key) => refused.push(key),
  );
  assert.deepEqual(
    [...handlers.keys()].sort(),
    SHELL_KEYS.map((k) => `bridge:${k}`),
  );
  const getToken = handlers.get("bridge:auth.get_token");
  assert.ok(getToken);
  assert.equal(await getToken("ours", null), null);
  await assert.rejects(getToken("someone-else", null), /refused/);
  assert.deepEqual(refused, ["auth.get_token"]);
});

test("a missing, extra or out-of-step bridge stops the app at start-up", () => {
  const w = all();
  const ipc = { handle: () => undefined };
  const admit = () => MAIN;
  const refuse = () => undefined;
  assert.throws(() => registerBridges(ipc, w.bridges.slice(1), admit, refuse), /has no handler/);
  const extra = defineBridge({
    key: "files.save",
    windows: ["main"],
    parse: () => null,
    handle: () => null,
  });
  assert.throws(
    () => registerBridges(ipc, [...w.bridges, extra], admit, refuse),
    /not in the allow-list/,
  );
  const first = w.bridges[0];
  assert.ok(first);
  const drift: RegisteredBridge = { key: first.key, windows: [], run: first.run };
  assert.throws(
    () => registerBridges(ipc, [drift, ...w.bridges.slice(1)], admit, refuse),
    /out of step/,
  );
});

test("the welcome is due once, finishing records it, a link wins, and no input is taken", async () => {
  const w = all();
  assert.deepEqual(await w.call("welcome.status"), { pending: true });
  await assert.rejects(w.call("welcome.status", { pending: false }), BridgeInputError);
  await assert.rejects(w.call("welcome.finish", "now"), BridgeInputError);
  assert.equal(await w.call("welcome.finish"), null);
  assert.deepEqual(await w.call("welcome.status"), { pending: false });
  assert.ok(w.shell.files.has("welcomed"));

  const linked = all();
  linked.shell.seen.link = true;
  assert.deepEqual(await linked.call("welcome.status"), { pending: false });
  assert.ok(linked.shell.files.has("welcomed"), "a link records it as seen");
});

test("shell prefs: defaults on (with the opening sound), saved, applied at once; a bad shape changes nothing", async () => {
  const w = all();
  assert.deepEqual(await w.call("shell.prefs"), { tray: true, badge: true, sounds: true });
  assert.deepEqual(await w.call("shell.set_prefs", { tray: false, badge: true, sounds: false }), {
    tray: false,
    badge: true,
    sounds: false,
  });
  assert.deepEqual(w.shell.seen.applied, [{ tray: false, badge: true, sounds: false }]);
  assert.deepEqual(await w.call("shell.set_prefs", { tray: true, badge: true }), {
    tray: true,
    badge: true,
    sounds: false,
  });
  await assert.rejects(w.call("shell.set_prefs", { tray: "yes", badge: true }), BridgeInputError);
  await assert.rejects(w.call("shell.prefs", { sneak: 1 }), BridgeInputError);
  assert.equal(w.shell.seen.applied.length, 2);
});

test("open at login, the badge, the menu and notifications reach their ports only with checked input", async () => {
  const w = all();
  assert.equal(await w.call("shell.open_at_login"), false);
  assert.deepEqual(await w.call("shell.set_open_at_login", { enabled: true }), {
    enabled: true,
    failed: false,
  });
  await assert.rejects(w.call("shell.set_open_at_login", { enabled: 1 }), BridgeInputError);

  assert.equal(await w.call("badge.set", { count: 4 }), null);
  await assert.rejects(w.call("badge.set", { count: -4 }), BridgeInputError);
  assert.deepEqual(w.shell.seen.badge, [4]);

  await w.call("menu.set_text", { entries: [{ id: "palette", label: "Palette" }] });
  await w.call("menu.set_state", { signedIn: true, enabled: ["today"], academies: [] });
  await w.call("menu.set_typing", { typing: true });
  await assert.rejects(w.call("menu.set_state", { signedIn: true }), BridgeInputError);
  assert.deepEqual(w.shell.seen.labels, [{ palette: "Palette" }]);
  assert.deepEqual(w.shell.seen.states, [{ signedIn: true, enabled: ["today"], academies: [] }]);
  assert.deepEqual(w.shell.seen.typing, [true]);

  // Never asks on its own: nothing shows until the person presses "Turn on notifications".
  assert.equal(await w.call("notify.state"), "prompt");
  await w.call("notify.show", { title: "Before the press" });
  assert.deepEqual(w.shell.seen.shown, []);
  await assert.rejects(w.call("notify.allow"), BridgeInputError);
  await assert.rejects(w.call("notify.allow", { title: 4 }), BridgeInputError);
  assert.ok(!w.shell.files.has("notify-asked"), "a refused press records nothing");
  assert.equal(
    await w.call("notify.allow", { title: "Notifications are on.\u0007", body: "A short alert." }),
    "granted",
  );
  assert.ok(w.shell.files.has("notify-asked"), "the press is recorded in the data folder");
  assert.equal(await w.call("notify.state"), "granted");
  await w.call("notify.show", { title: "New messages", body: "3 waiting" });
  await w.call("notify.show", { title: "" });
  w.shell.seen.supported = false;
  assert.equal(await w.call("notify.state"), "unavailable");
  assert.equal(await w.call("notify.allow", { title: "Not shown" }), "unavailable");
  await w.call("notify.show", { title: "Not shown" });
  assert.deepEqual(w.shell.seen.shown, [
    ["Notifications are on.", "A short alert."],
    ["New messages", "3 waiting"],
  ]);
});

test("notifications turned on in an earlier run stay on; a fresh install answers prompt", async () => {
  const w = all();
  w.shell.files.set("notify-asked", "");
  assert.equal(await w.call("notify.state"), "granted");
  await w.call("notify.show", { title: "New messages" });
  assert.deepEqual(w.shell.seen.shown, [["New messages", ""]]);
});

test("the page says it listens and gets the links main held while it loaded, once; no input is taken", async () => {
  const w = all();
  w.shell.seen.held = ["/invite/accept"];
  await assert.rejects(w.call("shell.ready", { navigate: ["/x"] }), BridgeInputError);
  assert.equal(w.shell.seen.listening, 0);
  assert.deepEqual(await w.call("shell.ready"), { navigate: ["/invite/accept"] });
  assert.deepEqual(await w.call("shell.ready"), { navigate: [] });
  assert.equal(w.shell.seen.listening, 2);
});

test("menu.set_commands (ACA-2856): main window only, checked, all or nothing; nothing reaches main for a refused list", async () => {
  assert.deepEqual(BRIDGE_WINDOWS["menu.set_commands"], ["main"]);
  assert.deepEqual(DESKTOP_EVENTS["menu:command"], ["main"]);
  const w = all();
  const good = {
    items: [
      {
        id: "new-athlete",
        label: "Register an athlete",
        placement: ["file.new"],
        shortcut: "create",
      },
      { id: "today", label: "Today's schedule", placement: ["go", "tray"], shortcut: null },
    ],
  };
  assert.equal(await w.call("menu.set_commands", good), null);
  assert.deepEqual(w.shell.seen.commands, [good.items]);
  const tooMany = {
    items: Array.from({ length: 81 }, (_, i) => ({
      id: `cmd-${i}`,
      label: "Item",
      placement: ["go"],
      shortcut: null,
    })),
  };
  for (const input of [
    tooMany,
    { items: [{ ...good.items[1], label: "x".repeat(65) }] },
    { items: [{ ...good.items[1], id: "Bad id" }] },
    { items: [{ ...good.items[1], placement: ["launcher"] }] },
    { items: [{ ...good.items[1], shortcut: "CmdOrCtrl+Q" }] },
    { items: [{ ...good.items[1], url: "https://evil.example" }] },
    undefined,
  ])
    await assert.rejects(w.call("menu.set_commands", input), BridgeInputError);
  assert.equal(w.shell.seen.commands.length, 1, "a refused list changes nothing");
});

test("menu.set_commands is admitted only from our main window's main frame on app://console", () => {
  const ours: SenderFacts = {
    frameUrl: `${APP_ORIGIN}/schedule`,
    isMainFrame: true,
    window: "main",
  };
  assert.deepEqual(admitSender(ours, "menu.set_commands", BRIDGE_WINDOWS), { window: "main" });
  // A page we did not create (no window label: another window, a devtools page), a sub-frame, a foreign origin.
  assert.equal(admitSender({ ...ours, window: null }, "menu.set_commands", BRIDGE_WINDOWS), null);
  assert.equal(
    admitSender({ ...ours, isMainFrame: false }, "menu.set_commands", BRIDGE_WINDOWS),
    null,
  );
  assert.equal(
    admitSender(
      { ...ours, frameUrl: "https://academorix.com/" },
      "menu.set_commands",
      BRIDGE_WINDOWS,
    ),
    null,
  );
  assert.equal(admitSender({ ...ours, frameUrl: null }, "menu.set_commands", BRIDGE_WINDOWS), null);
  // A window the key does not list is refused (the allow-list names the windows; today only main exists).
  assert.equal(admitSender(ours, "menu.set_commands", { "menu.set_commands": [] }), null);
});

test("the dispatch refuses menu.set_commands from a foreign sender before the bridge runs", async () => {
  const w = all();
  const handlers = new Map<string, (event: string, input: unknown) => Promise<unknown>>();
  const refusedKeys: string[] = [];
  registerBridges<string>(
    { handle: (channel, listener) => handlers.set(channel, listener) },
    w.bridges,
    (event) => (event === "ours" ? MAIN : null),
    (key) => refusedKeys.push(key),
  );
  const setCommands = handlers.get("bridge:menu.set_commands");
  assert.ok(setCommands);
  const input = { items: [{ id: "today", label: "Today", placement: ["go"], shortcut: null }] };
  await assert.rejects(setCommands("someone-else", input), /refused/);
  assert.deepEqual(w.shell.seen.commands, []);
  assert.deepEqual(refusedKeys, ["menu.set_commands"]);
  assert.equal(await setCommands("ours", input), null);
  assert.equal(w.shell.seen.commands.length, 1);
});
