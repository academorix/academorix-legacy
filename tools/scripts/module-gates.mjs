#!/usr/bin/env node
// Every module the clients can hide is refused by the server too (ACA-2583).
//
//   pnpm modules:gates:check               report; exit 1 on any error finding (--strict)
//   node tools/scripts/module-gates.mjs    report only
//   ... --format json                      the findings document (lib/findings.mjs)
//
// Reads, with no workspace install:
//   packages/academorix/api/src/flags.ts        the module keys and their defaults (MODULE_FLAGS)
//   packages/academorix/api/src/flags.gates.ts  MODULE_SERVER_GATES: one row per module (Node 24
//                                               runs the TS module directly, type stripping)
//   services/**/*.ts                            the endpoints and the gate calls (tests excluded)
//
// Rules (check id "module-gates"; every finding is an error):
//   module-without-row      a module of MODULE_FLAGS has no row
//   row-without-module      a row names no module
//   shipped-off-ungated     an `on-everywhere` row for a module that ships off somewhere
//                           (`pilot: false` or `staging: false`): it needs a server gate
//   path-missing            a row's path is not under services/
//   path-without-endpoints  a `server` / `own` path holds no exposed endpoint (a stale row)
//   path-not-gated          a `server` path never calls requireModule("<key>") (or
//                           requireModuleForAcademy), an `own` path none of its `calls`
//   flag-not-read           an `own` row's `reads` file does not read `moduleFlag({ key })`
//   path-has-endpoints      a `none` row's path holds an exposed endpoint
//   gate-call-unmapped      a gate call for a key sits outside every path of that key's row
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { finding, report } from "./lib/findings.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../..");

export const FLAGS_PATH = "packages/academorix/api/src/flags.ts";
export const GATES_PATH = "packages/academorix/api/src/flags.gates.ts";
export const SERVICES = "services";
const CHECK = "module-gates";
const KINDS = ["server", "own", "none", "on-everywhere"];

/**
 * The modules of MODULE_FLAGS in flags.ts, as [{ key, line, pilot, staging }]: the entries at
 * two-space indent inside `export const MODULE_FLAGS = {`, with `pilot` (true / false) and
 * `staging` (false when the entry says `staging: false`, else true) read from each entry's text.
 * Throws when the object is missing, empty, or an entry has no `pilot`.
 */
export function parseModules(text) {
  const lines = text.split("\n");
  const start = lines.findIndex((l) => /^export const MODULE_FLAGS\b[^=]*=\s*\{\s*$/.test(l));
  if (start < 0) throw new Error(`${FLAGS_PATH}: \`export const MODULE_FLAGS = {\` not found`);
  const entries = [];
  let closed = false;
  for (let i = start + 1; i < lines.length; i += 1) {
    if (lines[i].startsWith("}")) {
      closed = true;
      break;
    }
    const m = /^ {2}([A-Za-z_$][A-Za-z0-9_$]*):\s/.exec(lines[i]);
    if (m) entries.push({ key: m[1], line: i + 1, text: lines[i] });
    else if (entries.length) entries[entries.length - 1].text += `\n${lines[i]}`;
  }
  if (!closed) throw new Error(`${FLAGS_PATH}: MODULE_FLAGS is not closed`);
  if (!entries.length) throw new Error(`${FLAGS_PATH}: MODULE_FLAGS holds no module`);
  return entries.map(({ key, line, text: t }) => {
    const pilot = /\bpilot:\s*(true|false)\b/.exec(t);
    if (!pilot)
      throw new Error(`${FLAGS_PATH}:${line}: module "${key}" has no pilot: true | false`);
    return { key, line, pilot: pilot[1] === "true", staging: !/\bstaging:\s*false\b/.test(t) };
  });
}

/** Source text without comment lines (`//`, `/*`, ` *`), so a gate named in a comment never counts. */
export const codeOnly = (text) =>
  text
    .split("\n")
    .filter((l) => !/^\s*(\/\/|\/\*|\*)/.test(l))
    .join("\n");

/** The exposed endpoints declared in one source text: [{ name, line }]. */
export function exposedEndpoints(text) {
  const out = [];
  // `api(`, `api.raw(`, `api.streamInOut<A, B>(`, then line comments, then the options object.
  const re =
    /^export const (\w+)\s*=\s*api(?:\.\w+)?(?:<[^()]*?>)?\(\s*(?:\/\/[^\n]*\n\s*)*\{([^}]*)\}/gm;
  for (const m of text.matchAll(re))
    if (/\bexpose:\s*true\b/.test(m[2]))
      out.push({ name: m[1], line: text.slice(0, m.index).split("\n").length });
  return out;
}

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The shared gate's calls in one source text: [{ key, line }]. */
export function gateCalls(text) {
  const out = [];
  const code = codeOnly(text);
  for (const m of code.matchAll(/\brequireModule(?:ForAcademy)?\(\s*"([A-Za-z]\w*)"/g))
    out.push({ key: m[1], line: code.slice(0, m.index).split("\n").length });
  return out;
}

/** Does the source text call `fn(` (a call, not its own declaration)? */
export const callsFunction = (text, fn) =>
  new RegExp(`(?<!function\\s+)\\b${escape(fn)}\\(`).test(codeOnly(text));

/** Does the source text read the module flag `key` (`moduleFlag({ key: "<key>" }`)? */
export const readsFlag = (text, key) =>
  new RegExp(`moduleFlag\\(\\s*\\{\\s*key:\\s*"${escape(key)}"`).test(codeOnly(text));

/** Is the file `file` (services-relative, `/` separators) inside the row path `path`? */
export const within = (file, path) => file === path || file.startsWith(`${path}/`);

/**
 * The findings. `modules` from parseModules, `gates` = MODULE_SERVER_GATES, `files` = every
 * non-test service source as [{ path, text }] (services-relative, `/` separators), `exists(path)`
 * whether a row path is a file or directory under services/.
 */
export function checkModuleGates({ modules, gates, files, exists }) {
  const out = [];
  const add = (rule, message, fix, path = GATES_PATH, line = null) =>
    out.push(finding({ check: CHECK, rule, severity: "error", path, line, message, fix }));
  const byKey = new Map(modules.map((m) => [m.key, m]));
  const filesIn = (path) => files.filter((f) => within(f.path, path));

  for (const m of modules)
    if (!Object.hasOwn(gates, m.key))
      add(
        "module-without-row",
        `Module \`${m.key}\` has no row in MODULE_SERVER_GATES, so nothing says where the server refuses it.`,
        "Add its row: the paths that gate it (server / own), or why it has no endpoint (none).",
        FLAGS_PATH,
        m.line,
      );

  for (const [key, row] of Object.entries(gates)) {
    const m = byKey.get(key);
    if (!m) {
      add(
        "row-without-module",
        `MODULE_SERVER_GATES has a row for \`${key}\`, which is not a module of MODULE_FLAGS.`,
        "Remove the row, or add the module to MODULE_FLAGS.",
      );
      continue;
    }
    if (!row || !KINDS.includes(row.gate)) {
      add(
        "row-invalid",
        `The row for \`${key}\` has no known gate kind (${KINDS.join(", ")}).`,
        "Give it one.",
      );
      continue;
    }
    if (row.gate === "on-everywhere") {
      if (!m.pilot || !m.staging)
        add(
          "shipped-off-ungated",
          `Module \`${key}\` ships off (${m.pilot ? "staging: false" : "pilot: false"}) but its row says on-everywhere: the clients hide it and the server still answers.`,
          `Gate its endpoints with requireModule("${key}", …) and make the row \`server\` with their paths.`,
          FLAGS_PATH,
          m.line,
        );
      continue;
    }
    const paths = Array.isArray(row.paths) ? row.paths : [];
    if (!paths.length)
      add("row-invalid", `The row for \`${key}\` lists no path.`, "List the paths it covers.");
    for (const p of paths) {
      if (!exists(p)) {
        add(
          "path-missing",
          `services/${p} (module \`${key}\`) does not exist.`,
          "Fix the path in the row.",
        );
        continue;
      }
      const inPath = filesIn(p);
      const endpoints = inPath.flatMap((f) => exposedEndpoints(f.text));
      if (row.gate === "none") {
        if (endpoints.length)
          add(
            "path-has-endpoints",
            `Module \`${key}\` is declared without endpoints (${row.reason}), but services/${p} exposes ${endpoints.map((e) => e.name).join(", ")}.`,
            `Gate them with requireModule("${key}", …) and make the row \`server\`.`,
          );
        continue;
      }
      if (!endpoints.length) {
        add(
          "path-without-endpoints",
          `services/${p} (module \`${key}\`) exposes no endpoint: the row is stale.`,
          "Remove the path from the row, or point it at the files that hold the module's endpoints.",
        );
        continue;
      }
      const gated =
        row.gate === "server"
          ? inPath.some((f) => gateCalls(f.text).some((c) => c.key === key))
          : inPath.some((f) => (row.calls ?? []).some((fn) => callsFunction(f.text, fn)));
      if (!gated)
        add(
          "path-not-gated",
          row.gate === "server"
            ? `services/${p} exposes ${endpoints.length} endpoint(s) of module \`${key}\` and never calls requireModule("${key}", …): the server answers while the clients hide it.`
            : `services/${p} exposes ${endpoints.length} endpoint(s) of module \`${key}\` and calls none of ${(row.calls ?? []).join(", ")}.`,
          `Start each exposed endpoint with \`await gate.requireModule("${key}", a.tenantID)\` (services/lib/module-gate.ts).`,
        );
    }
    if (row.gate === "own") {
      const reads = files.find((f) => f.path === row.reads);
      if (!reads || !readsFlag(reads.text, key))
        add(
          "flag-not-read",
          `The row for \`${key}\` says services/${row.reads} reads the flag, but it does not read moduleFlag({ key: "${key}" }).`,
          "Point `reads` at the file that reads the flag.",
        );
    }
  }

  for (const f of files)
    for (const c of gateCalls(f.text)) {
      const row = gates[c.key];
      const paths = row && row.gate === "server" ? row.paths : [];
      if (!paths.some((p) => within(f.path, p)))
        add(
          "gate-call-unmapped",
          `services/${f.path} gates module \`${c.key}\`, but the module's row in MODULE_SERVER_GATES does not list this path.`,
          "Add the path to the module's `server` row.",
          `${SERVICES}/${f.path}`,
          c.line,
        );
    }
  return out;
}

/** Every non-test TypeScript source under services/, as [{ path, text }]. */
export function readServiceFiles(repoRoot = root) {
  const base = join(repoRoot, SERVICES);
  const out = [];
  const skip = new Set(["node_modules", "encore.gen", ".encore", "dist", "migrations"]);
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      if (skip.has(name) || name.startsWith(".")) continue;
      const p = join(dir, name);
      const s = statSync(p);
      if (s.isDirectory()) walk(p);
      else if (name.endsWith(".ts") && !/\.(test|spec)\.ts$/.test(name) && !name.endsWith(".d.ts"))
        out.push({ path: relative(base, p).split(sep).join("/"), text: readFileSync(p, "utf8") });
    }
  };
  walk(base);
  return out;
}

export const filesExist = (repoRoot = root) =>
  existsSync(join(repoRoot, FLAGS_PATH)) && existsSync(join(repoRoot, GATES_PATH));

/** The findings for the repository on disk. */
export async function checkFromDisk({ root: repoRoot = root } = {}) {
  const modules = parseModules(readFileSync(join(repoRoot, FLAGS_PATH), "utf8"));
  const { MODULE_SERVER_GATES: gates } = await import(
    pathToFileURL(join(repoRoot, GATES_PATH)).href
  );
  return checkModuleGates({
    modules,
    gates,
    files: readServiceFiles(repoRoot),
    exists: (p) => existsSync(join(repoRoot, SERVICES, p)),
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  try {
    process.exit(report(await checkFromDisk(), { argv }));
  } catch (error) {
    console.error(String(error.message));
    process.exit(1);
  }
}
