import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

import { MODULE_SERVER_GATES, type ModuleKey, type ModuleServerGate } from "@academorix/api";
import { newPublicId } from "@academorix/db";
import { ERROR_CODE_FIELD } from "@academorix/domain";

import { authAs } from "./synthetic-auth";

/*
 * Test helpers. Endpoint tests call services through `~encore/clients` with an explicit
 * `authData` — the same object the authHandler would produce — so isolation tests exercise
 * the real handlers, RLS and filters without any credential or secret.
 */
export { authAs, grant } from "./synthetic-auth";

/** A unique, valid slug / ltree label for a test tenant. */
export function testSlug(prefix = "t"): string {
  return `${prefix}${Math.random().toString(36).slice(2, 10)}`;
}

export const idem = () => `test-${newPublicId("event")}`;

// --- module gates (ACA-2583, services/platform/service-kit/module-gate.ts) ---------------------------------------
// Switch a module for one academy as a platform operator would, read a refusal's stable code, and
// list a file's exposed endpoints so a gate test notices a new endpoint that skips the gate.

/** A platform operator with a second factor: the only caller that may set a flag override. */
export const gateTestOperator = {
  ...authAs({ tenantID: null, operator: true }),
  secondFactor: "totp" as const,
};

/**
 * The override request that turns `key` on (true), off (false) or back to the catalogue default
 * (null) for one academy at the tenant layer. The test sends it with its own `config` client (a
 * lib module can't make the call: Encore attributes it to a service) and then resets its gate.
 */
export const moduleOverride = (tenantId: string, key: ModuleKey, value: boolean | null) => ({
  idempotencyKey: idem(),
  layer: "tenant" as const,
  tenantId,
  key,
  value,
  reason: "module gate test",
});

/**
 * The override request that turns `key` off (false) or back to the catalogue default (null) for every
 * academy at once, at the global layer: the one switch of a core module, whose flag no academy can
 * override (ACA-2630). Test files run one at a time (vite.config.ts `fileParallelism: false`), and
 * each test puts the default back before it ends.
 */
export const globalModuleOverride = (key: ModuleKey, value: boolean | null) => ({
  idempotencyKey: idem(),
  layer: "global" as const,
  key,
  value,
  reason: "module gate test",
});

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

/** A refusal's stable code (`details.fields[{ field: "code" }]`), else its transport code. */
export function refusalCode(e: unknown): string {
  if (!isRecord(e)) return String(e);
  const details = e.details;
  const fields: unknown[] =
    isRecord(details) && Array.isArray(details.fields) ? details.fields : [];
  for (const f of fields)
    if (isRecord(f) && f.field === ERROR_CODE_FIELD && typeof f.message === "string")
      return f.message;
  return typeof e.code === "string" ? e.code : String(e);
}

/** `ok` for an answer, else the refusal's stable code (`refusalCode`). */
export async function outcomeOf(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return "ok";
  } catch (e) {
    return refusalCode(e);
  }
}

/** One `export const <name> = api(...)` of a file: its name, whether it is exposed, its text. */
export interface DeclaredEndpoint {
  name: string;
  exposed: boolean;
  body: string;
}

/**
 * Where a top-level block that starts on line index `from` ends (exclusive): the first later line
 * that only closes it at column 0 (`);`, `}`), or the next top-level declaration. The same rule as
 * packages/academorix/cli/src/core/scripts/check/module-gates.script.mjs, so a helper defined between two endpoints is neither's.
 */
function blockEnd(lines: readonly string[], from: number): number {
  for (let i = from + 1; i < lines.length; i += 1) {
    const l = lines[i] ?? "";
    if (/^[)}][)};,]*\s*$/.test(l)) return i + 1;
    if (/^(export |const |let |function |async function |class |interface |type )/.test(l))
      return i;
  }
  return lines.length;
}

/** Every endpoint declared in `file` (an absolute path), in file order, each with its own text. */
export function declaredEndpoints(file: string): DeclaredEndpoint[] {
  const lines = readFileSync(file, "utf8").split("\n");
  const out: DeclaredEndpoint[] = [];
  lines.forEach((line, i) => {
    const m = /^export const (\w+) = api\b/.exec(line);
    const name = m?.[1];
    if (name === undefined) return;
    const body = lines.slice(i, blockEnd(lines, i)).join("\n");
    // The options object comes first and holds no nested braces.
    const options = body.slice(0, body.indexOf("}") + 1);
    out.push({ name, exposed: /expose:\s*true/.test(options), body });
  });
  return out;
}

/** The names of the exposed endpoints declared in `files`, sorted. */
export function exposedEndpoints(files: readonly string[]): string[] {
  return files
    .flatMap((f) => declaredEndpoints(f))
    .filter((e) => e.exposed)
    .map((e) => e.name)
    .sort();
}

/** The services folder (this file sits in services/platform/service-kit). */
const SERVICES_ROOT = join(__dirname, "../..");

type ServerRow = Extract<ModuleServerGate, { gate: "server" }>;

/** A `server` row of MODULE_SERVER_GATES, or null for a module the shared gate does not answer. */
function serverRow(key: ModuleKey): ServerRow | null {
  const row: ModuleServerGate = MODULE_SERVER_GATES[key];
  return row.gate === "server" ? row : null;
}

/** Every `server` row but `key`'s, with its key. */
function otherServerRows(key: ModuleKey): { key: string; row: ServerRow }[] {
  const out: { key: string; row: ServerRow }[] = [];
  for (const [k, r] of Object.entries(MODULE_SERVER_GATES)) {
    const row: ModuleServerGate = r;
    if (k !== key && row.gate === "server") out.push({ key: k, row });
  }
  return out;
}

/** Every non-test TypeScript source under a row path (a services-relative file or directory). */
function sourcesUnder(path: string): string[] {
  const abs = join(SERVICES_ROOT, path);
  if (!statSync(abs).isDirectory()) return [abs];
  const out: string[] = [];
  for (const name of readdirSync(abs).sort()) {
    if (name.startsWith(".") || ["node_modules", "migrations", "encore.gen"].includes(name))
      continue;
    const p = join(abs, name);
    if (statSync(p).isDirectory()) out.push(...sourcesUnder(relative(SERVICES_ROOT, p)));
    else if (name.endsWith(".ts") && !/\.(test|spec|d)\.ts$/.test(name)) out.push(p);
  }
  return out;
}

/** Every non-test source in the module's MODULE_SERVER_GATES paths (absolute), sorted. */
export function moduleFiles(key: ModuleKey): string[] {
  const row = serverRow(key);
  return row ? [...new Set(row.paths.flatMap(sourcesUnder))].sort() : [];
}

/** Is the absolute `file` inside one of the row's paths? */
const inRowPaths = (row: ServerRow, file: string) => {
  const rel = relative(SERVICES_ROOT, file).split(sep).join("/");
  return row.paths.some((p) => rel === p || rel.startsWith(`${p}/`));
};

/** Does `text` call the gate for `key` (`requireModule("<key>"`, the money gate's desk variant)? */
const callsGate = (text: string, key: string) =>
  new RegExp(`\\brequireModule(?:ForAcademy)?\\(\\s*"${key}"`).test(text) ||
  (key === "payments" && /\.requirePaymentsOrDesk\(/.test(text));

/** The text of each top-level definition of `fn` in `text` (`function fn(`, `const fn =`). */
function helperDefinitions(text: string, fn: string): string[] {
  const lines = text.split("\n");
  const head = new RegExp(
    `^(?:export\\s+)?(?:(?:async\\s+)?function\\s+${fn}\\b|const\\s+${fn}\\s*[=:])`,
  );
  return lines.flatMap((l, i) =>
    head.test(l) ? [lines.slice(i, blockEnd(lines, i)).join("\n")] : [],
  );
}

const helperAnswers = new Map<string, boolean>();

/** Does any service source define `fn` with the gate call for `key` in its body? (read once) */
function helperGatedAnywhere(key: string, fn: string): boolean {
  const id = `${key}\u0000${fn}`;
  const known = helperAnswers.get(id);
  if (known !== undefined) return known;
  const answer = sourcesUnder(".").some((f) =>
    helperDefinitions(readFileSync(f, "utf8"), fn).some((d) => callsGate(d, key)),
  );
  helperAnswers.set(id, answer);
  return answer;
}

/**
 * Does the endpoint `e` of `file` go through one of the row's `calls` (a helper that calls the
 * gate for `key` first)? The helper is the one defined in `file`, else one imported by name from
 * any service source that defines it with the gate call.
 */
function viaHelper(key: string, row: ServerRow, file: string, e: DeclaredEndpoint): boolean {
  const text = readFileSync(file, "utf8");
  return (row.calls ?? []).some((fn) => {
    if (!new RegExp(`(?<!function\\s+)\\b${fn}\\(`).test(e.body)) return false;
    const local = helperDefinitions(text, fn);
    if (local.length) return local.some((d) => callsGate(d, key));
    const imported = new RegExp(`\\bimport\\s*\\{[^}]*\\b${fn}\\b[^}]*\\}\\s*from`);
    return imported.test(text) && helperGatedAnywhere(key, fn);
  });
}

/** Is the endpoint `e` of `file` gated as `key` (its own text, or a helper of the row's `calls`)? */
const gatedAs = (key: string, row: ServerRow | null, file: string, e: DeclaredEndpoint) =>
  callsGate(e.body, key) || (row !== null && viaHelper(key, row, file, e));

/**
 * The exposed endpoints in `files` whose handler calls the module gate for `key` (a literal
 * `requireModule("<key>"` in the endpoint's own text, or a helper of the row's `calls`), sorted.
 */
export function endpointsGatedAs(files: readonly string[], key: ModuleKey): string[] {
  const row = serverRow(key);
  return files
    .flatMap((f) => declaredEndpoints(f).map((e) => ({ f, e })))
    .filter(({ f, e }) => e.exposed && gatedAs(key, row, f, e))
    .map(({ e }) => e.name)
    .sort();
}

/**
 * The endpoints that belong to the module, sorted: every exposed endpoint in its
 * MODULE_SERVER_GATES paths, minus the row's open-on-purpose list and minus the endpoints another
 * `server` row gates whose paths list the same file (packages/academorix/cli/src/core/scripts/check/module-gates.script.mjs reads the map
 * the same way). A gate test compares `endpointsGatedAs(moduleFiles(key), key)` with this, so a
 * new endpoint, or a new file under a listed directory, fails it until it is gated or listed.
 */
export function moduleEndpoints(key: ModuleKey): string[] {
  const row = serverRow(key);
  const open = new Set(Object.keys(row?.open ?? {}));
  const others = otherServerRows(key);
  return moduleFiles(key)
    .flatMap((f) => declaredEndpoints(f).map((e) => ({ f, e })))
    .filter(({ e }) => e.exposed && !open.has(e.name))
    .filter(
      ({ f, e }) =>
        gatedAs(key, row, f, e) ||
        !others.some((o) => inRowPaths(o.row, f) && gatedAs(o.key, o.row, f, e)),
    )
    .map(({ e }) => e.name)
    .sort();
}
