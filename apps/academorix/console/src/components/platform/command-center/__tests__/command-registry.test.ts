// The command registry (ACA-2856): every module's declaration in one list, its labels in every
// catalogue (and within the desktop shell's caps), filtered by server-given access and flags only,
// the native part the desktop shell receives, the routes a click opens, the shortcuts sheet's rows,
// and the help centre's shortcuts article kept in step with it.
// Runtime: node --test (scripts/run-node-tests.mjs).

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";

import {
  defineCommand,
  MAX_COMMAND_LABEL,
  nativeCommandListSchema,
  type CommandDeclaration,
} from "@academorix/domain";
import { isModuleKey, type ModuleKey } from "@academorix/api";

import { NAV_ITEMS } from "../../../dashboard/nav";

import {
  availableCommands,
  COMMAND_DECLARATIONS,
  commandRoutes,
  desktopCommandList,
  launcherCommands,
  localiseCommands,
  sheetCommands,
} from "../command-registry";
import { SHORTCUTS } from "../shortcuts";

const LOCALES: readonly string[] = [
  "en",
  "ar",
  "ru",
  "fr",
  "es",
  "pt-BR",
  "ur",
  "hi",
  "bn",
  "ml",
  "fil",
  "fa",
  "zh-Hans",
  "de",
  "tr",
];

const catalogue = (locale: string): Readonly<Record<string, string>> => {
  const raw: unknown = JSON.parse(
    readFileSync(
      new URL(
        `../../../../../../../packages/figentra/i18n/assets/lang/${locale}.json`,
        import.meta.url,
      ),
      "utf8",
    ),
  );
  const out: Record<string, string> = {};
  if (typeof raw === "object" && raw !== null)
    for (const [k, v] of Object.entries(raw)) if (typeof v === "string") out[k] = v;
  return out;
};

const translator = (words: Readonly<Record<string, string>>) => ({
  dynamic: (key: string, fallback: string) => words[key] ?? fallback,
});

const everyone = { canOpen: () => true, moduleOn: () => true };
const ids = (list: readonly { id: string }[]) => list.map((c) => c.id);

test("one registry: the shell's platform modules, then each module's declarations in the nav's order", () => {
  assert.deepEqual(ids(COMMAND_DECLARATIONS), [
    "palette",
    "search",
    "assistant",
    "new-athlete",
    "today",
    "reception",
    "settings",
  ]);
  assert.equal(new Set(ids(COMMAND_DECLARATIONS)).size, COMMAND_DECLARATIONS.length);
  // The moved items live in their modules' entries of the module table.
  const owner = (id: string) => NAV_ITEMS.find((i) => i.commands?.some((c) => c.id === id))?.id;
  assert.equal(owner("new-athlete"), "athletes");
  assert.equal(owner("today"), "calendar");
  assert.equal(owner("reception"), "reception");
  assert.equal(owner("settings"), "settings");
});

test("labels: every declared key has words in all 15 catalogues, none longer than the shell takes", () => {
  assert.equal(LOCALES.length, 15);
  for (const locale of LOCALES) {
    const words = catalogue(locale);
    for (const d of COMMAND_DECLARATIONS) {
      const label = words[d.labelKey];
      assert.ok(label, `${locale} ${d.labelKey}`);
      assert.ok([...label].length <= MAX_COMMAND_LABEL, `${locale} ${d.labelKey} too long`);
      // A catalogue word, never a placeholder that could carry a name.
      assert.doesNotMatch(label, /\{/, `${locale} ${d.labelKey} takes no value`);
    }
  }
});

test("labels per locale: the person's language, word for word from the catalogue", () => {
  for (const locale of ["en", "ar", "ru"]) {
    const words = catalogue(locale);
    const list = localiseCommands(COMMAND_DECLARATIONS, translator(words));
    for (const c of list) assert.equal(c.label, words[c.declaration.labelKey]);
  }
  const ar = localiseCommands(COMMAND_DECLARATIONS, translator(catalogue("ar")));
  assert.equal(ar.find((c) => c.declaration.id === "today")?.label, "جدول اليوم");
  const ru = localiseCommands(COMMAND_DECLARATIONS, translator(catalogue("ru")));
  assert.equal(ru.find((c) => c.declaration.id === "today")?.label, "Расписание на сегодня");
  // A key with no words gives "", and such a command is never sent to the shell.
  const missing = localiseCommands(COMMAND_DECLARATIONS, translator({}));
  assert.ok(missing.every((c) => c.label === ""));
  assert.deepEqual(desktopCommandList(missing), []);
});

test("the filter: the server-given access decides (the route gate and the module flags), nothing else", () => {
  assert.deepEqual(
    ids(availableCommands(COMMAND_DECLARATIONS, everyone)),
    ids(COMMAND_DECLARATIONS),
  );
  // A coach without the athlete-registration area and no front desk: those commands go.
  const coach = {
    canOpen: (path: string) => path !== "/people/athletes/new" && path !== "/front-desk",
    moduleOn: () => true,
  };
  assert.deepEqual(ids(availableCommands(COMMAND_DECLARATIONS, coach)), [
    "palette",
    "search",
    "assistant",
    "today",
    "settings",
  ]);
  // The academy's flag off (its plan or Member Config): the command goes even with the permission.
  const noDesk = { canOpen: () => true, moduleOn: (key: ModuleKey) => key !== "frontDesk" };
  assert.ok(!ids(availableCommands(COMMAND_DECLARATIONS, noDesk)).includes("reception"));
  // Nothing open: only the commands any signed-in member has.
  const nothing = { canOpen: () => false, moduleOn: () => false };
  assert.deepEqual(ids(availableCommands(COMMAND_DECLARATIONS, nothing)), [
    "palette",
    "search",
    "assistant",
    "settings",
  ]);
  // A flag that is not a module key hides the command (fail closed).
  const odd = defineCommand({
    id: "odd",
    labelKey: "console.shortcuts.search",
    placement: ["go"],
    shortcut: null,
    permission: null,
    flag: "notAModule",
  });
  assert.deepEqual(availableCommands([odd], everyone), []);
});

test("every declared flag is a module key, and every route a console route of the module table", () => {
  const hrefs = new Set(NAV_ITEMS.flatMap((i) => [i.href, ...(i.create ? [i.create.href] : [])]));
  for (const d of COMMAND_DECLARATIONS) {
    if (d.flag !== null) assert.ok(isModuleKey(d.flag), `${d.id} flag ${d.flag}`);
    for (const route of [d.permission, d.opens])
      if (route !== null) assert.ok(hrefs.has(route), `${d.id} ${route}`);
  }
});

test("the desktop shell's list: native places only, in the person's words, checked with the zod schema", () => {
  const list = desktopCommandList(
    localiseCommands(COMMAND_DECLARATIONS, translator(catalogue("en"))),
  );
  assert.deepEqual(list, [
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
  ]);
  assert.ok(nativeCommandListSchema.safeParse({ items: list }).success);
  // Nothing beyond the four fields (no route, permission or flag leaves the console).
  for (const item of list ?? [])
    assert.deepEqual(Object.keys(item).sort(), ["id", "label", "placement", "shortcut"]);
});

test("a module adds a menu item by declaring it: the list carries it, nothing else changes", () => {
  const added: CommandDeclaration = defineCommand({
    id: "new-invoice",
    labelKey: "nav.create.invoices",
    placement: ["file.new"],
    shortcut: null,
    permission: "/finance/invoices/new",
    flag: "invoices",
    opens: "/finance/invoices/new",
  });
  const words = { ...catalogue("en"), "nav.create.invoices": "New invoice" };
  const list = desktopCommandList(
    localiseCommands(
      availableCommands([...COMMAND_DECLARATIONS, added], everyone),
      translator(words),
    ),
  );
  assert.deepEqual(list?.at(-1), {
    id: "new-invoice",
    label: "New invoice",
    placement: ["file.new"],
    shortcut: null,
  });
  assert.equal(commandRoutes([added])["new-invoice"], "/finance/invoices/new");
});

test("a click's routes are the modules' (as the menus had them), and ⌘K gets its placed commands", () => {
  assert.deepEqual(commandRoutes(COMMAND_DECLARATIONS), {
    "new-athlete": "/people/athletes/new",
    today: "/schedule/calendar",
    reception: "/front-desk",
  });
  const launcher = launcherCommands(
    localiseCommands(COMMAND_DECLARATIONS, translator(catalogue("en"))),
  );
  assert.deepEqual(
    launcher.map((c) => c.declaration.id),
    ["assistant", "settings"],
  );
});

test("the shortcuts sheet's command rows: the console's shortcut ids, grouped as before", () => {
  const rows = sheetCommands(COMMAND_DECLARATIONS);
  assert.deepEqual(
    rows.map((r) => [r.id, r.group, r.shortcut, r.labelKey]),
    [
      ["palette", "general", "palette", "console.shortcuts.palette"],
      ["search", "general", "quickSearch", "console.shortcuts.search"],
      ["assistant", "general", "assistant", "console.shortcuts.assistant"],
      ["new-athlete", "navigation", "create", "console.shortcuts.create"],
      ["settings", "general", "preferences", "console.shortcuts.preferences"],
    ],
  );
  for (const r of rows) assert.ok(Object.hasOwn(SHORTCUTS, r.shortcut), r.shortcut);
});

const WHERE: Readonly<Record<string, string>> = {
  "file.new": "File menu",
  go: "Go menu",
  tray: "menu bar",
  dock: "Dock menu (Mac)",
};
const CHORD: Readonly<Record<string, string>> = {
  palette: "⌘K or Ctrl+K",
  create: "⌘N or Ctrl+N",
  assistant: "⌘J or Ctrl+J",
};

/**
 * The help centre's shortcuts article (apps/academorix/docs `getting-started/keyboard-shortcuts.mdx`) arrives with the desktop help
 * menu (ACA-2854 m1), which lands after this registry; until then there is no article to keep in step and the check
 * below waits for it. Once the article is there, it must carry the registry's block.
 */
const SHORTCUTS_ARTICLE = new URL(
  "../../../../../docs/content/docs/getting-started/keyboard-shortcuts.mdx",
  import.meta.url,
);

test(
  "the help centre's shortcuts article lists the registry's menu commands (its block matches)",
  { skip: existsSync(SHORTCUTS_ARTICLE) ? false : "the article arrives with ACA-2854 m1" },
  () => {
    const article = readFileSync(SHORTCUTS_ARTICLE, "utf8");
    const start = article.indexOf("{/* commands:start");
    const end = article.indexOf("{/* commands:end */}");
    assert.ok(start > 0 && end > start, "the article has the registry's block");
    const rows = article
      .slice(start, end)
      .split("\n")
      .filter((l) => l.startsWith("|"))
      .map((l) =>
        l
          .split("|")
          .slice(1, -1)
          .map((cell) => cell.trim()),
      )
      .filter((cells) => !cells.every((cell) => /^-+$/.test(cell)));
    const list =
      desktopCommandList(localiseCommands(COMMAND_DECLARATIONS, translator(catalogue("en")))) ?? [];
    const expected = [
      ["Command", "Where", "Shortcut"],
      ...list.map((c) => [
        c.label,
        c.placement.map((p) => WHERE[p] ?? p).join(", "),
        c.shortcut === null ? "—" : (CHORD[c.shortcut] ?? c.shortcut),
      ]),
    ];
    assert.deepEqual(rows, expected);
  },
);
