// Academorix file contract:
// Purpose: the `menu.set_commands` input (ACA-2856 threat model): the caps (80 items, 64-character labels, the id shape)
//          hold, an unknown placement or shortcut and any free-text accelerator, URL or extra field are refused, the whole
//          list goes or nothing does, accelerators come from main's own table only, and the shell's values match the
//          console's contract (@academorix/domain commands.ts) and the shortcut table (src-tauri/shortcuts.json).
// Boundary: pure function tests; reads the domain contract and shortcuts.json as files. Electron is never loaded.
// Runtime: node --test.
// Governing contract: functions/command-list.function.ts; constants/menu.constant.ts; ADR 0251.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { BridgeInputError } from "../../bridges/bridge.kind.ts";
import {
  COMMAND_ACCELERATORS,
  COMMAND_ID,
  COMMAND_PLACEMENTS,
  COMMAND_WHILE_TYPING,
  MAX_COMMAND_ID,
  MAX_COMMAND_LABEL,
  MAX_COMMANDS,
  MENU_ACCELERATORS,
  PAGE_ITEMS,
  SHELL_ITEMS,
  TOP_MENUS,
} from "../../constants/menu.constant.ts";
import {
  COMMAND_SHORTCUT_IDS,
  commandAccelerator,
  isListedCommand,
  parseCommandList,
  placed,
  RESERVED_COMMAND_IDS,
} from "../command-list.function.ts";

const item = (over: Record<string, unknown> = {}) => ({
  id: "today",
  label: "Today's schedule",
  placement: ["go"],
  shortcut: null,
  ...over,
});
const list = (items: unknown[]) => ({ items });
const refused = (input: unknown, why: string) =>
  assert.throws(() => parseCommandList(input), BridgeInputError, why);

test("a good list passes as it is, in the console's order", () => {
  const input = list([
    item({
      id: "new-athlete",
      label: "Register an athlete",
      placement: ["file.new", "dock"],
      shortcut: "create",
    }),
    item(),
    item({ id: "palette", label: "Open the command centre", shortcut: "palette" }),
  ]);
  assert.deepEqual(parseCommandList(input), input.items);
  assert.deepEqual(parseCommandList(list([])), []);
});

test("caps: 80 items pass, 81 are refused (the whole list)", () => {
  const many = (n: number) => list(Array.from({ length: n }, (_, i) => item({ id: `cmd-${i}` })));
  assert.equal(MAX_COMMANDS, 80);
  assert.equal(parseCommandList(many(80)).length, 80);
  refused(many(81), "81 items");
});

test("caps: a 64-character label passes, a 65-character one is refused; characters, not code units", () => {
  assert.equal(MAX_COMMAND_LABEL, 64);
  assert.equal(parseCommandList(list([item({ label: "a".repeat(64) })]))[0]?.label.length, 64);
  refused(list([item({ label: "a".repeat(65) })]), "65 characters");
  // 64 Arabic letters and 64 emoji (two code units each) are 64 characters.
  assert.equal(parseCommandList(list([item({ label: "ج".repeat(64) })])).length, 1);
  assert.equal(parseCommandList(list([item({ label: "📅".repeat(64) })])).length, 1);
  refused(list([item({ label: "📅".repeat(65) })]), "65 emoji");
});

test("labels: empty, padded, control characters, bidi overrides and links are refused", () => {
  for (const label of [
    "",
    "   ",
    " Today",
    "Today ",
    "Today\nTomorrow",
    "Today\u0007",
    "Today\u0085",
    "‮yadot",
    "Today⁦x⁩",
    "‏Today",
    "https://evil.example/",
    "open javascript://x",
    42,
    null,
  ])
    refused(list([item({ label })]), JSON.stringify(label));
});

test("ids: one shape, at most 40 characters, never a shell item, never twice", () => {
  assert.equal(MAX_COMMAND_ID, 40);
  assert.equal(parseCommandList(list([item({ id: `a${"b".repeat(39)}` })])).length, 1);
  for (const id of [
    "",
    "Today",
    "to day",
    "today!",
    "academy:ten_1",
    "nav.today",
    "-today",
    "today-",
    "to--day",
    "1today",
    "../today",
    `a${"b".repeat(40)}`,
    7,
  ])
    refused(list([item({ id })]), JSON.stringify(id));
  for (const id of [
    "reload",
    "sign-out",
    "sign-in",
    "preferences",
    "help-site",
    "menu-file",
    "show",
    "launcher",
  ])
    refused(list([item({ id })]), `reserved ${id}`);
  refused(list([item(), item({ label: "Again" })]), "the same id twice");
});

test("placement: only File's new part, Go, the menu bar and the Dock; at least one, none twice", () => {
  assert.deepEqual([...COMMAND_PLACEMENTS], ["file.new", "go", "tray", "dock"]);
  for (const placement of [
    [],
    ["launcher"],
    ["shortcuts"],
    ["help"],
    ["edit"],
    ["app"],
    ["go", "go"],
    ["file"],
    "go",
    [7],
  ])
    refused(list([item({ placement })]), JSON.stringify(placement));
});

test("shortcuts: an id of main's own table or null; a free-text accelerator, a core chord or a repeat is refused", () => {
  for (const shortcut of [
    "CmdOrCtrl+K",
    "CmdOrCtrl+Q",
    "Alt+F4",
    "preferences",
    "sidebar",
    "reload",
    "zoom-in",
    "quickSearch",
    "new-athlete",
    "",
    1,
    { key: "K" },
  ])
    refused(list([item({ shortcut })]), JSON.stringify(shortcut));
  refused(list([item({ shortcut: undefined })]), "a missing shortcut is not null");
  refused(
    list([
      item({ shortcut: "palette" }),
      item({ id: "search", label: "Search", shortcut: "palette" }),
    ]),
    "one chord on two commands",
  );
});

test("strict shape: an extra field (a URL, a path, an accelerator, an action) or a wrong outer shape is refused", () => {
  for (const extra of [
    { url: "https://academorix.com" },
    { path: "/schedule" },
    { accelerator: "CmdOrCtrl+Q" },
    { action: "reload" },
    { role: "quit" },
    { enabled: false },
    { tooltip: "Lions U12" },
  ])
    refused(list([item(extra)]), JSON.stringify(extra));
  for (const input of [
    null,
    undefined,
    "today",
    [],
    { items: "x" },
    { items: [], more: 1 },
    { list: [] },
  ])
    refused(input, JSON.stringify(input));
  refused(list([null]), "a null item");
});

test("a refusal names the key only, never what the page sent", () => {
  try {
    parseCommandList(list([item({ label: "a".repeat(65) })]));
    assert.fail("refused");
  } catch (error) {
    assert.ok(error instanceof BridgeInputError);
    assert.equal(error.message, "bridge menu.set_commands: input refused");
  }
});

test("accelerators come from main's table by id, and lift while typing unless the table says otherwise", () => {
  assert.equal(commandAccelerator("create", false), "CmdOrCtrl+N");
  assert.equal(commandAccelerator("create", true), null);
  assert.equal(commandAccelerator("palette", true), "CmdOrCtrl+K");
  assert.equal(commandAccelerator("assistant", true), "CmdOrCtrl+J");
  assert.equal(commandAccelerator(null, false), null);
});

test("placed and listed: signed in only, in the console's order", () => {
  const commands = parseCommandList(
    list([
      item({ placement: ["go", "tray"] }),
      item({ id: "reception", label: "Reception", placement: ["go"] }),
    ]),
  );
  assert.deepEqual(
    placed(commands, "go", true).map((c) => c.id),
    ["today", "reception"],
  );
  assert.deepEqual(
    placed(commands, "tray", true).map((c) => c.id),
    ["today"],
  );
  assert.deepEqual(placed(commands, "go", false), []);
  assert.ok(isListedCommand(commands, "today", true));
  assert.ok(!isListedCommand(commands, "today", false));
  assert.ok(!isListedCommand(commands, "settings", true));
});

test("main's tables match the shortcut table and the console's contract", () => {
  // The command chords are the same as the shell's (shortcuts.json via MENU_ACCELERATORS), by the console's shortcut ids.
  assert.equal(COMMAND_ACCELERATORS.palette, MENU_ACCELERATORS.palette);
  assert.equal(COMMAND_ACCELERATORS.create, MENU_ACCELERATORS["new-athlete"]);
  assert.equal(COMMAND_ACCELERATORS.assistant, MENU_ACCELERATORS.assistant);
  assert.deepEqual([...COMMAND_SHORTCUT_IDS], Object.keys(COMMAND_ACCELERATORS));
  for (const id of COMMAND_WHILE_TYPING) assert.ok(Object.hasOwn(COMMAND_ACCELERATORS, id), id);
  // A chord the shell keeps for itself is never a command's.
  const own = new Set<string>(Object.values(COMMAND_ACCELERATORS));
  for (const id of ["preferences", "toggle-sidebar", "reload", "zoom-in", "zoom-out", "zoom-reset"])
    assert.ok(!own.has(MENU_ACCELERATORS[id] ?? ""), id);
  // Every shell id is reserved.
  for (const id of [
    ...Object.keys(PAGE_ITEMS),
    ...Object.keys(SHELL_ITEMS),
    ...Object.keys(TOP_MENUS),
  ])
    assert.ok(RESERVED_COMMAND_IDS.has(id), id);

  const domain = readFileSync(
    new URL("../../../../../packages/academorix/domain/src/core/site/commands.ts", import.meta.url),
    "utf8",
  );
  const constant = (name: string) =>
    new RegExp(`export const ${name} = ([^;]+);`).exec(domain)?.[1];
  assert.equal(constant("MAX_COMMANDS"), String(MAX_COMMANDS));
  assert.equal(constant("MAX_COMMAND_LABEL"), String(MAX_COMMAND_LABEL));
  assert.equal(constant("MAX_COMMAND_ID"), String(MAX_COMMAND_ID));
  assert.equal(constant("COMMAND_ID"), String(COMMAND_ID));
  assert.equal(
    constant("NATIVE_PLACEMENTS"),
    `[${COMMAND_PLACEMENTS.map((p) => JSON.stringify(p)).join(", ")}] as const`,
  );
  assert.equal(
    constant("NATIVE_SHORTCUTS"),
    `[${COMMAND_SHORTCUT_IDS.map((p) => JSON.stringify(p)).join(", ")}] as const`,
  );
});

test("main's checks give the same answers as the console contract's zod schema, input for input", async () => {
  // The repo's resolver lets node run the domain package's sources (extensionless imports); both load at run time only.
  const root = new URL("../../../../../", import.meta.url);
  await import(
    new URL("packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs", root).href
  );
  const domain = await import(
    new URL("packages/academorix/domain/src/core/site/commands.ts", root).href
  );
  const zodSays = (input: unknown): boolean =>
    domain.nativeCommandListSchema.safeParse(input).success;
  const mainSays = (input: unknown): boolean => {
    try {
      parseCommandList(input);
      return true;
    } catch (error) {
      assert.ok(error instanceof BridgeInputError);
      return false;
    }
  };
  const many = (n: number) => list(Array.from({ length: n }, (_, i) => item({ id: `cmd-${i}` })));
  const corpus: unknown[] = [
    list([]),
    list([item()]),
    list([item({ placement: ["file.new", "go", "tray", "dock"], shortcut: "create" })]),
    many(80),
    many(81),
    list([item({ label: "a".repeat(64) })]),
    list([item({ label: "a".repeat(65) })]),
    list([item({ label: "📅".repeat(64) })]),
    list([item({ label: "📅".repeat(65) })]),
    list([item({ label: "" })]),
    list([item({ label: " Today" })]),
    list([item({ label: "Today\u0007" })]),
    list([item({ label: "‮yadot" })]),
    list([item({ label: "https://evil.example" })]),
    list([item({ id: "Bad id" })]),
    list([item({ id: "academy:ten_1" })]),
    list([item({ id: `a${"b".repeat(40)}` })]),
    list([item({ id: "reload" })]),
    list([item({ id: "sign-out" })]),
    list([item({ id: "launcher" })]),
    list([item({ placement: [] })]),
    list([item({ placement: ["launcher"] })]),
    list([item({ placement: ["go", "go"] })]),
    list([item({ shortcut: "CmdOrCtrl+Q" })]),
    list([item({ shortcut: "preferences" })]),
    list([item({ shortcut: undefined })]),
    list([item({ url: "https://academorix.com" })]),
    list([item(), item({ label: "Again" })]),
    list([item({ shortcut: "palette" }), item({ id: "search", label: "S", shortcut: "palette" })]),
    { items: [], more: 1 },
    null,
    "today",
    list([null]),
  ];
  for (const input of corpus)
    assert.equal(mainSays(input), zodSays(input), JSON.stringify(input).slice(0, 120));
  // The same reserved ids on both sides.
  assert.deepEqual([...RESERVED_COMMAND_IDS].sort(), [...domain.SHELL_ITEM_IDS].sort());
});
