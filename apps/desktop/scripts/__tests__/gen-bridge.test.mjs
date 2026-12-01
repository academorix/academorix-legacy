// Academorix file contract:
// Purpose: the bridge contract test: bridge:gen --check is clean, the preload exposes only allow-listed names and no
//          ipcRenderer, a stale output fails the check, and bad declarations are refused with their place.
// Boundary: reads the real sources; writes only to a temporary copy.
// Runtime: node --test.
// Governing contract: scripts/gen-bridge.mjs; README "The bridge".

import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import {
  DESKTOP_ROOT,
  OUTPUTS,
  generate,
  readDeclarations,
  run,
  staleOutputs,
} from "../gen-bridge.mjs";

const quiet = () => {
  const error = console.error;
  console.error = () => undefined;
  return () => {
    console.error = error;
  };
};

test("bridge:gen --check is clean on the committed outputs", () => {
  assert.deepEqual(staleOutputs(), []);
  assert.equal(run(["--check"]), 0);
});

test("every bridge has its windows and a parser; every event its windows", () => {
  const { bridges, events } = readDeclarations(DESKTOP_ROOT);
  assert.deepEqual(
    bridges.map((b) => b.id),
    [
      "auth.clear_token",
      "auth.get_token",
      "auth.set_token",
      "auth.settle",
      "auth.sign_out",
      "badge.set",
      "launcher.set_today",
      "menu.set_commands",
      "menu.set_state",
      "menu.set_text",
      "menu.set_typing",
      "notify.allow",
      "notify.show",
      "notify.state",
      "peripherals.configure",
      "peripherals.devices",
      "peripherals.drawer.open",
      "peripherals.label.print",
      "peripherals.receipt.print",
      "shell.open_at_login",
      "shell.prefs",
      "shell.ready",
      "shell.set_open_at_login",
      "shell.set_prefs",
      "welcome.finish",
      "welcome.status",
    ],
  );
  for (const b of bridges) assert.deepEqual(b.windows, ["main"], b.id);
  assert.deepEqual(
    events.map((e) => e.id),
    [
      "desktop:menu",
      "desktop:navigate",
      "desktop:palette",
      "desktop:welcome",
      "menu:command",
      "peripherals.scan",
    ],
  );
});

test("desk hardware's keys are registered apart from the shell's, beside start(), with the same checks", () => {
  const dispatch = generate().get(OUTPUTS.dispatch) ?? "";
  const listed = (name) => {
    const m = new RegExp(`export const ${name}: readonly BridgeKey\\[\\] = \\[([^\\]]*)\\]`).exec(
      dispatch,
    );
    return m ? [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]) : null;
  };
  const shell = listed("SHELL_KEYS");
  const peripherals = listed("PERIPHERALS_KEYS");
  assert.ok(shell && peripherals);
  assert.ok(shell.length > 0 && shell.every((k) => !k.startsWith("peripherals.")));
  assert.deepEqual(peripherals, [
    "peripherals.configure",
    "peripherals.devices",
    "peripherals.drawer.open",
    "peripherals.label.print",
    "peripherals.receipt.print",
  ]);
  const { bridges } = readDeclarations(DESKTOP_ROOT);
  assert.deepEqual([...shell, ...peripherals].sort(), bridges.map((b) => b.id).sort());
  // One register function per group, each through the same admitting registerGroup.
  assert.match(dispatch, /export function registerBridges<E>\(/);
  assert.match(dispatch, /export function registerPeripheralsBridges<E>\(/);
  assert.match(dispatch, /registerGroup\(SHELL_KEYS, ipc, bridges, admit, refused\);/);
  assert.match(dispatch, /registerGroup\(PERIPHERALS_KEYS, ipc, bridges, admit, refused\);/);
  assert.match(dispatch, /const ctx = admit\(event, key\);\s*if \(!ctx\) \{\s*refused\(key\);/);
});

test("the preload exposes only the allow-listed names, never ipcRenderer or a generic send", () => {
  const preload = readFileSync(join(DESKTOP_ROOT, OUTPUTS.preload), "utf8");
  const { bridges, events } = readDeclarations(DESKTOP_ROOT);
  for (const b of bridges) assert.ok(preload.includes(JSON.stringify(b.id)), b.id);
  for (const e of events) assert.ok(preload.includes(JSON.stringify(e.id)), e.id);
  assert.match(preload, /exposeInMainWorld\("academorixDesktop", \{/);
  assert.match(preload, /KEYS\.has\(key\)/);
  assert.match(preload, /if \(!EVENTS\.has\(event\)\) return/);
  assert.doesNotMatch(preload, /exposeInMainWorld\([^)]*ipcRenderer/);
  assert.doesNotMatch(preload, /\.send\(/);
  assert.doesNotMatch(preload, /sendSync|postMessage/);
  const exposed = preload.slice(preload.indexOf("exposeInMainWorld"));
  assert.deepEqual(
    [...exposed.matchAll(/^ {2}(\w+):/gm)].map((m) => m[1]),
    ["invoke", "on"],
  );
});

test("the console's client lists the same names, types only", () => {
  const client = readFileSync(join(DESKTOP_ROOT, OUTPUTS.consoleClient), "utf8");
  assert.match(client, /export type DesktopBridgeKey =/);
  assert.match(client, /export type DesktopEventName =/);
  assert.doesNotMatch(client, /export (const|function|let|class)/);
});

function copy() {
  const dir = join(mkdtempSync(join(tmpdir(), "desktop-gen-")), "desktop");
  mkdirSync(dir, { recursive: true });
  cpSync(join(DESKTOP_ROOT, "src"), join(dir, "src"), { recursive: true });
  const consoleLib = join(dir, "../console/src/lib");
  mkdirSync(consoleLib, { recursive: true });
  cpSync(
    join(DESKTOP_ROOT, OUTPUTS.consoleClient),
    join(consoleLib, "desktop-bridge.generated.ts"),
  );
  return dir;
}

test("a stale output fails the check, and gen makes it fresh again", () => {
  const dir = copy();
  writeFileSync(join(dir, OUTPUTS.allowList), "// edited by hand\n");
  const restore = quiet();
  try {
    assert.equal(run(["--check"], dir), 1);
  } finally {
    restore();
  }
  assert.deepEqual(staleOutputs(dir), [OUTPUTS.allowList]);
  assert.equal(run([], dir), 0);
  assert.deepEqual(staleOutputs(dir), []);
});

test("a new bridge without regenerating is stale everywhere it shows", () => {
  const dir = copy();
  const file = join(dir, "src/bridges/extra.bridge.ts");
  writeFileSync(
    file,
    'defineBridge({ key: "files.save", windows: ["main"], parse: (i: unknown) => i, handle: () => null });\n',
  );
  assert.deepEqual(staleOutputs(dir).sort(), Object.values(OUTPUTS).sort());
  assert.ok(generate(dir).get(OUTPUTS.preload)?.includes('"files.save"'));
});

test("bad declarations are refused with their place", () => {
  const cases = [
    [
      'const k = "a.b"; defineBridge({ key: k, windows: ["main"], parse: noInput("a.b"), handle: () => 1 });',
      /key must be a string literal/,
    ],
    [
      'defineBridge({ key: "a.b", windows: ["kiosk"], parse: noInput("a.b"), handle: () => 1 });',
      /windows must be/,
    ],
    [
      'defineBridge({ key: "a.b", windows: [], parse: noInput("a.b"), handle: () => 1 });',
      /windows must be/,
    ],
    ['defineBridge({ key: "a.b", windows: ["main"], handle: () => 1 });', /has no parse/],
    [
      'defineBridge({ key: "Bad Key", windows: ["main"], parse: noInput("x"), handle: () => 1 });',
      /key must be/,
    ],
    ['defineEvent({ name: "other:x", windows: ["main"] });', /name must be/],
    ['defineEvent({ name: "peripherals.Scan", windows: ["main"] });', /name must be/],
    ['defineEvent({ name: "menu:Command", windows: ["main"] });', /name must be/],
    ['defineEvent({ name: "menus:command", windows: ["main"] });', /name must be/],
    [
      'defineBridge({ key: "auth.get_token", windows: ["main"], parse: noInput("x"), handle: () => 1 });',
      /declared twice/,
    ],
    ["defineBridge(spec);", /object literal/],
  ];
  for (const [source, error] of cases) {
    const dir = copy();
    writeFileSync(join(dir, "src/bridges/bad.bridge.ts"), `${source}\n`);
    assert.throws(
      () => readDeclarations(dir),
      (e) => error.test(e.message) && /bad\.bridge\.ts:1/.test(e.message),
      source,
    );
  }
});
