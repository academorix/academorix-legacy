// Academorix file contract:
// Purpose: the Electron window menu follows native.rs: no empty menu, signed out offers nothing that needs a session, the
//          optional items follow what the page enabled, accelerators come from the console's one table and lift while
//          typing, the console's words replace the defaults, and each click does what native.rs does.
// Boundary: pure function tests; reads apps/console/src-tauri/shortcuts.json to keep the two tables in step.
// Runtime: node --test.
// Governing contract: functions/app-menu.function.ts; src-tauri/src/native.rs (its tests), shortcuts.json.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { MENU_ACCELERATORS, WHILE_TYPING } from "../../constants/menu.constant.ts";
import type { MenuRow, MenuState, TopMenu } from "../../types/shell.type.ts";
import {
  appMenu,
  menuCommand,
  nextZoom,
  SIGNED_OUT,
  tidy,
  type MenuModel,
} from "../app-menu.function.ts";

const SIGNED_IN: MenuState = {
  signedIn: true,
  enabled: ["new-athlete", "today", "reception"],
  academies: [
    { id: "ten_1", label: "Lions", current: true },
    { id: "ten_2", label: "Eagles", current: false },
  ],
};

const model = (over: Partial<MenuModel> = {}): MenuModel => ({
  platform: "darwin",
  appName: "Academorix",
  state: SIGNED_OUT,
  labels: {},
  typing: false,
  testing: false,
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
    readFileSync(new URL("../../../../console/src-tauri/shortcuts.json", import.meta.url), "utf8"),
  );
  assert.ok(typeof table === "object" && table !== null);
  assert.deepEqual(Reflect.get(table, "accelerators"), MENU_ACCELERATORS);
  assert.deepEqual(Reflect.get(table, "whileTyping"), WHILE_TYPING);
});

test("no top-level menu is ever empty, and separators never lead, trail or double", () => {
  for (const platform of ["darwin", "win32", "linux"])
    for (const state of [SIGNED_OUT, SIGNED_IN])
      for (const menu of appMenu(model({ platform, state }))) {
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

test("signed in, the menus follow what the page enabled and list the academies", () => {
  const menus = appMenu(model({ state: SIGNED_IN }));
  const everything = all(menus);
  for (const id of ["sign-out", "new-athlete", "today", "reception", "palette", "toggle-sidebar"])
    assert.ok(everything.includes(id), id);
  const lions = find(menus, "academy:ten_1");
  const eagles = find(menus, "academy:ten_2");
  assert.ok(
    lions?.kind === "item" && lions.enabled === false,
    "the current academy is not clickable",
  );
  assert.ok(eagles?.kind === "item" && eagles.enabled === true);
  const fewer = all(appMenu(model({ state: { ...SIGNED_IN, enabled: [], academies: [] } })));
  for (const id of ["new-athlete", "today", "reception", "menu-academies"])
    assert.ok(!fewer.includes(id), id);
  // Items Electron has no window or updater for are never offered.
  for (const id of ["kiosk", "schedule-window", "check-updates"])
    assert.ok(!everything.includes(id), id);
});

test("accelerators come from the table and lift while typing unless whileTyping says so", () => {
  const at = (typing: boolean, id: string) => {
    const row = find(appMenu(model({ state: SIGNED_IN, typing })), id);
    return row?.kind === "item" ? row.accelerator : undefined;
  };
  assert.equal(at(false, "toggle-sidebar"), "CmdOrCtrl+B");
  assert.equal(at(true, "toggle-sidebar"), null);
  assert.equal(at(true, "palette"), "CmdOrCtrl+K");
  assert.equal(at(true, "zoom-in"), "CmdOrCtrl+=");
  assert.equal(at(false, "search"), null);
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
  const inside = model({ state: SIGNED_IN });
  assert.deepEqual(menuCommand("palette", inside), { kind: "page", id: "palette" });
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
