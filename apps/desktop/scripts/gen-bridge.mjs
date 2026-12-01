#!/usr/bin/env node
// Academorix file contract:
// Purpose: `pnpm --filter @academorix/desktop bridge:gen` reads every defineBridge / defineEvent literal in src/bridges and
//          writes the preload, the allow-list, the main dispatch and the console's typed client; `--check` fails while
//          any of them is stale (the contract test runs it).
// Boundary: reads src/bridges/*.bridge.ts and src/constants/windows.constant.ts with a small tokenizer (literals only);
//           writes only the four outputs below. Never evaluates the sources.
// Runtime: node (Node 24, mise.toml).
// Governing contract: apps/desktop/README.md ("The bridge"); plan §1.1 (generated bridge, contract test).

import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
export const DESKTOP_ROOT = join(HERE, "..");

/** The four outputs, relative to the desktop app's folder. */
export const OUTPUTS = {
  preload: "src/bridges/generated/preload.cts",
  allowList: "src/bridges/generated/allow-list.constant.ts",
  dispatch: "src/bridges/generated/dispatch.function.ts",
  consoleClient: "../academorix/console/src/functions/desktop-bridge.generated.ts",
};

const KEY_SHAPE = /^[a-z]+(?:\.[a-z_]+)+$/;
/**
 * `desktop:` for the shell's events, `menu:` for a click on a command the console's modules declared (`menu:command`,
 * ACA-2856), or a desk hardware event (`peripherals.scan`, ACA-2792).
 */
const EVENT_SHAPE = /^(?:(?:desktop|menu):[a-z-]+|peripherals\.[a-z_]+)$/;

/**
 * The keys registered apart from the shell's: each group's keys (by prefix) get their own generated register function,
 * called beside main.ts start() (desk hardware, ACA-2792: start() is not edited for it). Every other key is the shell's
 * and is registered by `registerBridges`. The preload and the allow-list hold every key of every group.
 */
export const GROUPS = [
  { prefix: "peripherals.", register: "registerPeripheralsBridges", keys: "PERIPHERALS_KEYS" },
];

/**
 * A small tokenizer for the declaration files: identifiers, string literals (with their value), punctuation; comments
 * and whitespace dropped. Enough to read object literals of literals; it never evaluates anything.
 */
export function tokenize(src) {
  const out = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) {
      i++;
    } else if (c === "/" && src[i + 1] === "/") {
      const end = src.indexOf("\n", i);
      i = end === -1 ? src.length : end;
    } else if (c === "/" && src[i + 1] === "*") {
      const end = src.indexOf("*/", i + 2);
      i = end === -1 ? src.length : end + 2;
    } else if (c === '"' || c === "'" || c === "`") {
      let j = i + 1;
      let value = "";
      let plain = true;
      while (j < src.length && src[j] !== c) {
        if (src[j] === "\\") {
          value += src[j + 1] ?? "";
          j += 2;
          continue;
        }
        if (c === "`" && src[j] === "$" && src[j + 1] === "{") plain = false;
        value += src[j];
        j++;
      }
      out.push({ t: plain ? "str" : "tpl", v: value, at: i });
      i = j + 1;
    } else if (/[A-Za-z_$]/.test(c)) {
      const m = /^[A-Za-z_$][\w$]*/.exec(src.slice(i));
      out.push({ t: "id", v: m[0], at: i });
      i += m[0].length;
    } else if (/\d/.test(c)) {
      const m = /^[\d.]+/.exec(src.slice(i));
      out.push({ t: "num", v: m[0], at: i });
      i += m[0].length;
    } else {
      out.push({ t: "p", v: c, at: i });
      i++;
    }
  }
  return out;
}

const OPEN = new Set(["(", "{", "["]);
const CLOSE = new Set([")", "}", "]"]);

/** The top-level properties of the object literal opening at tokens[start] (a "{"): name -> value tokens. */
function objectProperties(tokens, start) {
  const props = new Map();
  let depth = 0;
  let name = null;
  let value = [];
  let expectName = true;
  for (let i = start; i < tokens.length; i++) {
    const tok = tokens[i];
    if (tok.t === "p" && OPEN.has(tok.v)) {
      depth++;
      if (depth === 1) continue;
    } else if (tok.t === "p" && CLOSE.has(tok.v)) {
      depth--;
      if (depth === 0) {
        if (name !== null) props.set(name, value);
        return props;
      }
    }
    if (depth === 1 && tok.t === "p" && tok.v === ",") {
      if (name !== null) props.set(name, value);
      name = null;
      value = [];
      expectName = true;
      continue;
    }
    if (depth === 1 && expectName && (tok.t === "id" || tok.t === "str")) {
      name = tok.v;
      expectName = false;
      const next = tokens[i + 1];
      if (next && next.t === "p" && next.v === ":") i++;
      continue;
    }
    if (name !== null) value.push(tok);
  }
  return props;
}

const stringValue = (value) =>
  value && value.length === 1 && value[0].t === "str" ? value[0].v : null;

/** `[ "a", "b" ]` as a list of strings, or null when it is anything else. */
function stringList(value) {
  if (!value || value.length < 2 || value[0].v !== "[" || value.at(-1).v !== "]") return null;
  const inner = value.slice(1, -1).filter((t) => !(t.t === "p" && t.v === ","));
  return inner.every((t) => t.t === "str") ? inner.map((t) => t.v) : null;
}

/** The window labels `src/constants/windows.constant.ts` declares (`WINDOW_LABELS: … = [...]`). */
export function readWindowLabels(root) {
  const file = join(root, "src/constants/windows.constant.ts");
  const m = /WINDOW_LABELS: readonly WindowLabel\[\] = \[([^\]]*)\]/.exec(
    readFileSync(file, "utf8"),
  );
  const labels = m ? [...m[1].matchAll(/"([a-z-]+)"/g)].map((x) => x[1]) : [];
  if (!labels.length) throw new Error(`${relative(root, file)}: no WINDOW_LABELS list`);
  return labels;
}

/** Every bridge and event declared in `src/bridges/*.bridge.ts`, checked. */
export function readDeclarations(root) {
  const dir = join(root, "src/bridges");
  const windows = new Set(readWindowLabels(root));
  const bridges = [];
  const events = [];
  const problems = [];
  const files = readdirSync(dir)
    .filter((f) => f.endsWith(".bridge.ts"))
    .sort();
  for (const name of files) {
    const src = readFileSync(join(dir, name), "utf8");
    const tokens = tokenize(src);
    for (let i = 0; i < tokens.length - 1; i++) {
      const tok = tokens[i];
      const isBridge = tok.v === "defineBridge";
      if (tok.t !== "id" || (!isBridge && tok.v !== "defineEvent")) continue;
      if (tokens[i + 1].t !== "p" || tokens[i + 1].v !== "(") continue;
      const where = `${name}:${src.slice(0, tok.at).split("\n").length}`;
      const arg = tokens[i + 2];
      if (!arg || arg.t !== "p" || arg.v !== "{") {
        problems.push(`${where}: the argument must be an object literal`);
        continue;
      }
      const props = objectProperties(tokens, i + 2);
      const id = stringValue(props.get(isBridge ? "key" : "name"));
      const shape = isBridge ? KEY_SHAPE : EVENT_SHAPE;
      if (!id || !shape.test(id)) {
        problems.push(
          `${where}: ${isBridge ? "key" : "name"} must be a string literal like ${shape}`,
        );
        continue;
      }
      const labels = stringList(props.get("windows"));
      if (!labels || !labels.length || labels.some((w) => !windows.has(w))) {
        problems.push(
          `${where}: windows must be a non-empty literal list of ${[...windows].join(", ")}`,
        );
        continue;
      }
      if (isBridge && !props.has("parse")) {
        problems.push(`${where}: ${id} has no parse (every bridge checks its input)`);
        continue;
      }
      (isBridge ? bridges : events).push({ id, windows: [...new Set(labels)].sort(), where });
    }
  }
  for (const [kind, declared] of [
    ["key", bridges],
    ["event", events],
  ]) {
    const seen = new Map();
    for (const d of declared) {
      if (seen.has(d.id))
        problems.push(`${d.where}: ${kind} ${d.id} is declared twice (${seen.get(d.id)})`);
      seen.set(d.id, d.where);
    }
  }
  if (problems.length) throw new Error(`bridge:gen\n  ${problems.join("\n  ")}`);
  const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  return { bridges: bridges.sort(byId), events: events.sort(byId) };
}

const q = (s) => JSON.stringify(s);
const WIDTH = 100;

/** `prefix[a, b]suffix` on one line when it fits in the print width, else one element per line. */
function list(prefix, items, suffix, indent = "") {
  const one = `${indent}${prefix}[${items.map(q).join(", ")}]${suffix}`;
  if (one.length <= WIDTH) return one;
  return [
    `${indent}${prefix}[`,
    ...items.map((i) => `${indent}  ${q(i)},`),
    `${indent}]${suffix}`,
  ].join("\n");
}

/** `export type Name = "a" | "b";` on one line when it fits, else one member per line. */
function union(name, items) {
  const one = `export type ${name} = ${items.map(q).join(" | ")};`;
  if (one.length <= WIDTH) return one;
  return [
    `export type ${name} =`,
    ...items.map((i, n) => `  | ${q(i)}${n === items.length - 1 ? ";" : ""}`),
  ].join("\n");
}

const HEADER = (purpose, boundary, runtime) =>
  [
    "// Academorix file contract:",
    `// Purpose: GENERATED by apps/desktop/scripts/gen-bridge.mjs (pnpm --filter @academorix/desktop bridge:gen): ${purpose}`,
    `// Boundary: ${boundary} Do not edit: change a src/bridges/*.bridge.ts declaration and run bridge:gen.`,
    `// Runtime: ${runtime}`,
    '// Governing contract: apps/desktop/README.md ("The bridge"); ADR 0251 (IPC allow-list).',
    "",
  ].join("\n");

function preload({ bridges, events }) {
  return [
    HEADER(
      "the preload.",
      "exposes invoke(key, input) and on(event, listener) for the allow-listed names only; no ipcRenderer, no generic send.",
      "Electron preload (sandboxed, CommonJS).",
    ),
    'import electron = require("electron");',
    "",
    list(
      "const KEYS: ReadonlySet<string> = new Set(",
      bridges.map((b) => b.id),
      ");",
    ),
    list(
      "const EVENTS: ReadonlySet<string> = new Set(",
      events.map((e) => e.id),
      ");",
    ),
    "",
    'electron.contextBridge.exposeInMainWorld("academorixDesktop", {',
    "  invoke: (key: string, input?: unknown): Promise<unknown> =>",
    "    KEYS.has(key)",
    "      ? electron.ipcRenderer.invoke(`bridge:${key}`, input)",
    '      : Promise.reject(new Error("not an app command")),',
    "  on: (event: string, listener: (payload: unknown) => void): (() => void) => {",
    "    if (!EVENTS.has(event)) return () => undefined;",
    "    const relay = (_event: unknown, payload: unknown) => listener(payload);",
    "    electron.ipcRenderer.on(event, relay);",
    "    return () => {",
    "      electron.ipcRenderer.removeListener(event, relay);",
    "    };",
    "  },",
    "});",
    "",
  ].join("\n");
}

function record(name, type, items) {
  return [
    `export const ${name}: Readonly<Record<${type}, readonly WindowLabel[]>> = {`,
    ...items.map((d) => `  ${q(d.id)}: [${d.windows.map(q).join(", ")}],`),
    "};",
  ].join("\n");
}

function allowList({ bridges, events }) {
  return [
    HEADER(
      "the allow-list.",
      "the keys main answers and the events it sends, with the windows allowed for each.",
      "Electron main process.",
    ),
    'import type { WindowLabel } from "../../constants/windows.constant.ts";',
    "",
    union(
      "BridgeKey",
      bridges.map((b) => b.id),
    ),
    "",
    list(
      "export const BRIDGE_KEYS: readonly BridgeKey[] = ",
      bridges.map((b) => b.id),
      ";",
    ),
    "",
    record("BRIDGE_WINDOWS", "BridgeKey", bridges),
    "",
    union(
      "DesktopEvent",
      events.map((e) => e.id),
    ),
    "",
    record("DESKTOP_EVENTS", "DesktopEvent", events),
    "",
  ].join("\n");
}

/** The group of `id`: one of GROUPS, or null for a shell key. */
const groupOf = (id) => GROUPS.find((g) => id.startsWith(g.prefix)) ?? null;

const REGISTER_PARAMS = [
  "  ipc: IpcPort<E>,",
  "  bridges: readonly RegisteredBridge[],",
  "  admit: (event: E, key: BridgeKey) => BridgeContext | null,",
  "  refused: (key: BridgeKey) => void,",
];

function dispatch({ bridges }) {
  const shell = bridges.filter((b) => groupOf(b.id) === null).map((b) => b.id);
  const groups = GROUPS.map((g) => ({
    g,
    ids: bridges.filter((b) => groupOf(b.id) === g).map((b) => b.id),
  }));
  return [
    HEADER(
      "the main-process dispatch.",
      "one IPC channel per key; each call is admitted (sender, origin, window) before the bridge parses its input.",
      "Electron main process.",
    ),
    'import type { BridgeContext, RegisteredBridge } from "../bridge.kind.ts";',
    'import { BRIDGE_WINDOWS, type BridgeKey } from "./allow-list.constant.ts";',
    "",
    "export interface IpcPort<E> {",
    "  handle(channel: string, listener: (event: E, input: unknown) => Promise<unknown>): void;",
    "}",
    "",
    "/** The shell's keys: registered by main.ts start() through `registerBridges`. */",
    list("export const SHELL_KEYS: readonly BridgeKey[] = ", shell, ";"),
    ...groups.flatMap(({ g, ids }) => [
      "",
      `/** The ${g.prefix}* keys: registered beside main.ts start() through \`${g.register}\`. */`,
      list(`export const ${g.keys}: readonly BridgeKey[] = `, ids, ";"),
    ]),
    "",
    "/** Registers `keys`; throws at start-up when a bridge is missing, extra or out of step with the allow-list. */",
    "function registerGroup<E>(",
    "  keys: readonly BridgeKey[],",
    ...REGISTER_PARAMS,
    "): void {",
    "  const byKey = new Map(bridges.map((b) => [b.key, b]));",
    "  const extra = bridges.filter((b) => !keys.some((k) => k === b.key)).map((b) => b.key);",
    '  if (extra.length) throw new Error(`not in the allow-list (run bridge:gen): ${extra.join(", ")}`);',
    "  for (const key of keys) {",
    "    const bridge = byKey.get(key);",
    "    if (!bridge) throw new Error(`bridge ${key} has no handler`);",
    "    if (bridge.windows.join() !== BRIDGE_WINDOWS[key].join())",
    "      throw new Error(`bridge ${key}: windows out of step (run bridge:gen)`);",
    "    ipc.handle(`bridge:${key}`, async (event, input) => {",
    "      const ctx = admit(event, key);",
    "      if (!ctx) {",
    "        refused(key);",
    '        throw new Error("refused");',
    "      }",
    "      return bridge.run(input, ctx);",
    "    });",
    "  }",
    "}",
    "",
    "/** Registers the shell's keys; throws at start-up when a bridge is missing, extra or out of step. */",
    "export function registerBridges<E>(",
    ...REGISTER_PARAMS,
    "): void {",
    "  registerGroup(SHELL_KEYS, ipc, bridges, admit, refused);",
    "}",
    ...groups.flatMap(({ g }) => [
      "",
      `/** Registers the ${g.prefix}* keys; throws at start-up when a bridge is missing, extra or out of step. */`,
      `export function ${g.register}<E>(`,
      ...REGISTER_PARAMS,
      "): void {",
      `  registerGroup(${g.keys}, ipc, bridges, admit, refused);`,
      "}",
    ]),
    "",
  ].join("\n");
}

function consoleClient({ bridges, events }) {
  return [
    "// Academorix file contract:",
    "// Purpose: GENERATED by apps/desktop/scripts/gen-bridge.mjs (bridge:gen): the Electron shell's command and event names.",
    "// Boundary: types only, so nothing reaches a bundle; the console calls the shell through lib/electron-shell.ts.",
    "// Runtime: the console inside the Electron desktop app.",
    '// Governing contract: apps/desktop/README.md ("The bridge").',
    "",
    "/** Every command the Electron shell's main process answers. */",
    union(
      "DesktopBridgeKey",
      bridges.map((b) => b.id),
    ),
    "",
    "/** Every event the shell may send to the console. */",
    union(
      "DesktopEventName",
      events.map((e) => e.id),
    ),
    "",
  ].join("\n");
}

/** Every output's expected text, by path relative to `root`. */
export function generate(root = DESKTOP_ROOT) {
  const decl = readDeclarations(root);
  return new Map([
    [OUTPUTS.preload, preload(decl)],
    [OUTPUTS.allowList, allowList(decl)],
    [OUTPUTS.dispatch, dispatch(decl)],
    [OUTPUTS.consoleClient, consoleClient(decl)],
  ]);
}

/** The outputs whose text on disk differs from what the declarations make. */
export function staleOutputs(root = DESKTOP_ROOT) {
  const stale = [];
  for (const [rel, text] of generate(root)) {
    const file = join(root, rel);
    if (!existsSync(file) || readFileSync(file, "utf8") !== text) stale.push(rel);
  }
  return stale;
}

export function run(argv, root = DESKTOP_ROOT) {
  if (argv.includes("--check")) {
    const stale = staleOutputs(root);
    if (stale.length) {
      console.error(
        `bridge:gen --check: stale (run pnpm --filter @academorix/desktop bridge:gen):\n  ${stale.join("\n  ")}`,
      );
      return 1;
    }
    return 0;
  }
  for (const [rel, text] of generate(root)) {
    const file = join(root, rel);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])
  process.exit(run(process.argv.slice(2)));
