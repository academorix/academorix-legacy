// Academorix file contract:
// Purpose: the Electron window menu follows native.rs: no empty menu, signed out offers nothing that needs a session, the
//          module items come from the commands the console declared (ACA-2856), the optional items follow what the page
//          enabled, accelerators come from the shell's own table and lift while typing, the console's words replace the
//          defaults, and each click does what native.rs does (a command's click: its id only).
// Boundary: pure function tests; reads apps/academorix/console/src-tauri/shortcuts.json to keep the two tables in step.
// Runtime: node --test.
// Governing contract: functions/app-menu.function.ts; src-tauri/src/native.rs (its tests), shortcuts.json.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { MENU_ACCELERATORS, WHILE_TYPING } from "../../constants/menu.constant.ts";
import type { MenuRow, MenuState, ShellCommand, TopMenu } from "../../types/shell.type.ts";
import {
  appMenu,
  dockRows,
  menuCommand,
  nextZoom,
  SIGNED_OUT,
  tidy,
  type MenuModel,
} from "../app-menu.function.ts";

const SIGNED_IN: MenuState = {
  signedIn: true,
  enabled: [],
  academies: [
    { id: "ten_1", label: "Lions", current: true },
    { id: "ten_2", label: "Eagles", current: false },
  ],
};

/** The list the console sends for an owner (its modules' declarations, filtered, in its words). */
const COMMANDS: readonly ShellCommand[] = [
  { id: "palette", label: "Open the command centre", placement: ["go"], shortcut: "palette" },
  { id: "search", label: "Search", placement: ["go"], shortcut: null },
  { id: "assistant", label: "Ask the assistant", placement: ["go"], shortcut: "assistant" },
  {
    id: "new-athlete",
    label: "Register an athlete",
    placement: ["file.new", "dock"],
    shortcut: "create",
  },
  { id: "today", label: "Today's schedule", placement: ["go", "tray", "dock"], shortcut: null },
  { id: "reception", label: "Reception", placement: ["go", "dock"], shortcut: null },
];

const model = (over: Partial<MenuModel> = {}): MenuModel => ({
  platform: "darwin",
  appName: "Academorix",
  state: SIGNED_OUT,
  labels: {},
  typing: false,
  testing: false,
  commands: [],
  ...over,
});

function ids(rows: readonly MenuRow[]): string[] {
  return rows.flatMap((r) =>
    r.kind === "item"
      ? [r.id]
      : r.kind === "submenu"
        ? [r.id, ...ids(r.rows)]
        : r.kind === "role"
          ? [`os:${r.role}`]
          : ["-"],
  );
}
const all = (menus: readonly TopMenu[]) => menus.flatMap((m) => ids(m.rows));
const find = (menus: readonly TopMenu[], id: string): MenuRow | undefined => {
  const walk = (rows: readonly MenuRow[]): MenuRow | undefined => {
    for (const r of rows) {
      if ((r.kind === "item" || r.kind === "submenu") && r.id === id) return r;
      if (r.kind === "submenu") {
        const inner = walk(r.rows);
        if (inner) return inner;
      }
    }
    return undefined;
  };
  for (const m of menus) {
    const hit = walk(m.rows);
    if (hit) return hit;
  }
  return undefined;
};

test("the accelerators are the console's one shortcut table (src-tauri/shortcuts.json)", () => {
  const table: unknown = JSON.parse(
    readFileSync(
      new URL("../../../../academorix/console/src-tauri/shortcuts.json", import.meta.url),
      "utf8",
    ),
  );
  assert.ok(typeof table === "object" && table !== null);
  assert.deepEqual(Reflect.get(table, "accelerators"), MENU_ACCELERATORS);
  assert.deepEqual(Reflect.get(table, "whileTyping"), WHILE_TYPING);
});

test("no top-level menu is ever empty, and separators never lead, trail or double", () => {
  for (const platform of ["darwin", "win32", "linux"])
    for (const state of [SIGNED_OUT, SIGNED_IN])
      for (const menu of appMenu(model({ platform, state, commands: COMMANDS }))) {
        assert.ok(
          menu.rows.some((r) => r.kind !== "separator"),
          `${platform} ${menu.id}`,
        );
        assert.notEqual(menu.rows[0]?.kind, "separator");
        assert.notEqual(menu.rows.at(-1)?.kind, "separator");
      }
  assert.deepEqual(tidy([{ kind: "separator" }, { kind: "separator" }]), []);
});

test("signed out offers nothing that needs a session: no Go menu, Settings greyed, Sign in", () => {
  const menus = appMenu(model());
  assert.ok(!menus.some((m) => m.id === "menu-go"));
  const everything = all(menus);
  for (const id of ["sign-out", "new-athlete", "toggle-sidebar", "palette", "today"])
    assert.ok(!everything.includes(id), id);
  assert.ok(everything.includes("sign-in"));
  const prefs = find(menus, "preferences");
  assert.ok(prefs?.kind === "item" && prefs.enabled === false);
  const shortcuts = find(menus, "shortcuts");
  assert.ok(shortcuts?.kind === "item" && shortcuts.enabled === false);
});

test("signed in, the menus follow the commands the console declared and list the academies", () => {
  const menus = appMenu(model({ state: SIGNED_IN, commands: COMMANDS }));
  const everything = all(menus);
  for (const id of ["sign-out", "new-athlete", "today", "reception", "palette", "toggle-sidebar"])
    assert.ok(everything.includes(id), id);
  // File's "new" part leads File; Go holds the go-placed commands in the console's order, then the academies.
  const file = menus.find((m) => m.id === "menu-file");
  assert.deepEqual(ids(file?.rows ?? []).slice(0, 2), ["new-athlete", "-"]);
  const go = menus.find((m) => m.id === "menu-go");
  assert.deepEqual(ids(go?.rows ?? []), [
    "palette",
    "search",
    "assistant",
    "today",
    "reception",
    "-",
    "menu-academies",
    "academy:ten_1",
    "academy:ten_2",
  ]);
  const label = find(menus, "today");
  assert.ok(label?.kind === "item" && label.label === "Today's schedule" && label.enabled);
  const lions = find(menus, "academy:ten_1");
  const eagles = find(menus, "academy:ten_2");
  assert.ok(
    lions?.kind === "item" && lions.enabled === false,
    "the current academy is not clickable",
  );
  assert.ok(eagles?.kind === "item" && eagles.enabled === true);
  // A command the console did not send (the person may not use it) is not built; a Go with nothing in it is not there.
  const fewer = appMenu(model({ state: { ...SIGNED_IN, academies: [] }, commands: [] }));
  for (const id of ["new-athlete", "today", "reception", "palette", "menu-academies"])
    assert.ok(!all(fewer).includes(id), id);
  assert.ok(!fewer.some((m) => m.id === "menu-go"));
  // Items Electron has no window or updater for are never offered.
  for (const id of ["kiosk", "schedule-window", "check-updates"])
    assert.ok(!everything.includes(id), id);
});

test("accelerators come from the table and lift while typing unless whileTyping says so", () => {
  const at = (typing: boolean, id: string) => {
    const row = find(appMenu(model({ state: SIGNED_IN, typing, commands: COMMANDS })), id);
    return row?.kind === "item" ? row.accelerator : undefined;
  };
  assert.equal(at(false, "toggle-sidebar"), "CmdOrCtrl+B");
  assert.equal(at(true, "toggle-sidebar"), null);
  assert.equal(at(true, "palette"), "CmdOrCtrl+K");
  assert.equal(at(true, "zoom-in"), "CmdOrCtrl+=");
  assert.equal(at(false, "search"), null);
  // Command shortcuts: main's own chords by id; ⌘N lifts while typing, ⌘K and ⌘J do not.
  assert.equal(at(false, "new-athlete"), "CmdOrCtrl+N");
  assert.equal(at(true, "new-athlete"), null);
  assert.equal(at(true, "assistant"), "CmdOrCtrl+J");
  assert.equal(at(false, "today"), null);
});

test("a command placed twice carries its keys once; the shell's own items keep theirs", () => {
  const twice: ShellCommand[] = [
    { id: "new-athlete", label: "Register", placement: ["file.new", "go"], shortcut: "create" },
  ];
  const menus = appMenu(model({ state: SIGNED_IN, commands: twice }));
  const rows = menus
    .flatMap((m) => m.rows)
    .filter((r) => r.kind === "item" && r.id === "new-athlete");
  assert.deepEqual(
    rows.map((r) => (r.kind === "item" ? r.accelerator : "x")),
    ["CmdOrCtrl+N", null],
  );
  const prefs = find(menus, "preferences");
  assert.ok(prefs?.kind === "item" && prefs.accelerator === "CmdOrCtrl+,");
});

test("the shell keeps its core whatever the list says: About, Settings, Hide, Quit, Edit, Window, Help, Sign in / out", () => {
  for (const commands of [[], COMMANDS])
    for (const state of [SIGNED_OUT, SIGNED_IN]) {
      const everything = all(appMenu(model({ state, commands })));
      for (const id of [
        "os:about",
        "preferences",
        "os:hide",
        "os:quit",
        "os:undo",
        "os:copy",
        "os:paste",
        "os:minimize",
        "help-site",
        "shortcuts",
        state.signedIn ? "sign-out" : "sign-in",
      ])
        assert.ok(everything.includes(id), `${id} (${commands.length} commands)`);
    }
});

test("signed out, no command is built anywhere, even if a list arrived", () => {
  const out = model({ commands: COMMANDS });
  for (const id of COMMANDS.map((c) => c.id)) {
    assert.ok(!all(appMenu(out)).includes(id), id);
    assert.deepEqual(menuCommand(id, out), { kind: "none" });
  }
  assert.deepEqual(dockRows(out), []);
});

test("the Dock menu holds the dock-placed commands, in the console's order, without accelerators", () => {
  const rows = dockRows(model({ state: SIGNED_IN, commands: COMMANDS }));
  assert.deepEqual(
    rows.map((r) => (r.kind === "item" ? [r.id, r.label, r.accelerator] : [])),
    [
      ["new-athlete", "Register an athlete", null],
      ["today", "Today's schedule", null],
      ["reception", "Reception", null],
    ],
  );
});

test("the console's words replace the defaults; macOS drops mnemonics, Windows keeps them", () => {
  const mac = appMenu(model({ labels: { "menu-file": "Datei", "sign-in": "Anmelden…" } }));
  assert.equal(mac.find((m) => m.id === "menu-file")?.label, "Datei");
  const signIn = find(mac, "sign-in");
  assert.ok(signIn?.kind === "item" && signIn.label === "Anmelden…");
  assert.equal(mac.find((m) => m.id === "menu-edit")?.label, "Edit");
  assert.equal(mac[0]?.label, "Academorix");
  const win = appMenu(model({ platform: "win32" }));
  assert.equal(win[0]?.id, "menu-file", "off a Mac Settings and Quit join File");
  assert.equal(win[0]?.label, "&File");
  assert.ok(all(win).includes("os:quit"));
  assert.ok(!all(win).includes("os:services"));
});

test("Show welcome again is offered and runs only in a testing build", () => {
  assert.ok(!all(appMenu(model())).includes("show-welcome"));
  assert.ok(all(appMenu(model({ testing: true }))).includes("show-welcome"));
  assert.deepEqual(menuCommand("show-welcome", model()), { kind: "none" });
  assert.deepEqual(menuCommand("show-welcome", model({ testing: true })), { kind: "show-welcome" });
});

test("each click does what native.rs does", () => {
  const out = model();
  const inside = model({ state: SIGNED_IN, commands: COMMANDS });
  // A command's click carries its id and nothing else; an id the console did not send does nothing.
  assert.deepEqual(menuCommand("palette", inside), { kind: "command", id: "palette" });
  assert.deepEqual(Object.keys(menuCommand("today", inside)).sort(), ["id", "kind"]);
  assert.deepEqual(menuCommand("approvals", inside), { kind: "none" });
  assert.deepEqual(menuCommand("reload", out), { kind: "reload" });
  assert.deepEqual(menuCommand("zoom-reset", out), { kind: "zoom", change: null });
  assert.deepEqual(menuCommand("zoom-out", out), { kind: "zoom", change: -0.1 });
  assert.deepEqual(menuCommand("help-site", inside), { kind: "page", id: "help" });
  assert.deepEqual(menuCommand("help-site", out), {
    kind: "open",
    url: "https://academorix.com/contact",
  });
  assert.deepEqual(menuCommand("contact", inside), { kind: "page", id: "contact" });
  assert.deepEqual(menuCommand("contact", out), {
    kind: "open",
    url: "https://academorix.com/contact",
  });
  assert.deepEqual(menuCommand("whats-new", out), {
    kind: "open",
    url: "https://academorix.com/resources/changelog",
  });
  assert.deepEqual(menuCommand("terms", out).kind, "open");
  // Only an academy the page listed, and only signed in.
  assert.deepEqual(menuCommand("academy:ten_2", inside), { kind: "page", id: "academy:ten_2" });
  assert.deepEqual(menuCommand("academy:ten_9", inside), { kind: "none" });
  assert.deepEqual(menuCommand("academy:ten_2", out), { kind: "none" });
  assert.deepEqual(menuCommand("rm -rf", inside), { kind: "none" });
});

test("zoom steps by 10% between half and double; reset is 100%", () => {
  assert.equal(nextZoom(1, 0.1), 1.1);
  assert.equal(nextZoom(1.1, -0.1), 1);
  assert.equal(nextZoom(2, 0.1), 2);
  assert.equal(nextZoom(0.5, -0.1), 0.5);
  assert.equal(nextZoom(1.7, null), 1);
});

test("Window offers the venue wall and its sign-out on this computer, signed in or not; main runs both", () => {
  for (const state of [SIGNED_OUT, SIGNED_IN]) {
    const menus = appMenu(model({ state }));
    const windowMenu = menus.find((m) => m.id === "menu-window");
    assert.ok(windowMenu);
    const rows = ids(windowMenu.rows);
    assert.ok(rows.includes("venue-wall"));
    assert.ok(rows.includes("venue-wall-forget"));
    assert.deepEqual(menuCommand("venue-wall", model({ state })), { kind: "wall" });
    assert.deepEqual(menuCommand("venue-wall-forget", model({ state })), { kind: "wall-forget" });
  }
  const words = find(
    appMenu(model({ labels: { "venue-wall": "Open the venue wall" } })),
    "venue-wall",
  );
  assert.ok(words?.kind === "item" && words.label === "Open the venue wall");
});
