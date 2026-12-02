#!/usr/bin/env node
// Generate the `AcademorixClient` interface, its method table and the fixture-adapter skeleton
// (REMAINING-TASKS 14.6, cbc6fc6270:docs/plans/api-hooks-generator.md, ADR 0018).
//
//   pnpm --filter @academorix/api gen:contract          write the files
//   pnpm --filter @academorix/api gen:contract:check    fail if a committed file is stale (CI, lint)
//
// Inputs (all read as text — no dependency, no Encore CLI, no secrets):
//   1. the contract parts: every exported `*Api` interface in `src/**/*.ts` outside generated/, http/, react/ and tests (plus EXTRA_PARTS) —
//      the narrowed signatures (branded ids, closed unions, screen-shaped read models) that the
//      wire types of the generated Encore client widen;
//   2. the method map: `src/core/http/routes*.ts` (`method: { service, endpoint, impl }`);
//   3. the Encore client metadata: `src/core/generated/encore-client.ts` and the per-service files it
//      re-exports (`encore/<service>.ts`, read back in order by `readClientText`): service,
//      function, verb, path, whether the call sends an `Idempotency-Key`;
//   4. the endpoint registry `services/endpoints.json` when it exists (row 14.17): `resource`
//      and `specialCategory` per `service.function`.
//
// Outputs (committed; do not hand-edit):
//   src/core/generated/academorix-client.ts   `AcademorixClient` (composed from the parts) and
//                                        `CONTRACT_METHODS`, typed against the interface so a
//                                        method added or removed without regenerating fails tsc
//   src/core/generated/fixture-client.ts      `createFixtureClient`: one entry per contract method,
//                                        typed as `AcademorixClient`, for tests and stories
//
// Product-neutral on purpose (it ships with `@figentra/encore-query`, row 14.13): the only
// names it knows are in CONFIG below.
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { readClientText } from "../../cli/src/core/api/functions/encore-client-split.function.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const pkg = resolve(here, "..");
const src = join(pkg, "src", "core");

const CONFIG = {
  /** The generated interface. */
  interfaceName: "AcademorixClient",
  /** Contract interfaces that do not end in `Api`. */
  extraParts: ["WearablesClient"],
  /** Listed first in `extends`; the rest follow in name order. */
  firstPart: "CoreApi",
  /** Methods with no endpoint by design: the adapter's own session plumbing. */
  sessionMethods: ["signIn", "signOut", "setToken", "demoAccounts", "devSeedSignIn"],
  encoreClient: join(src, "generated/encore-client.ts"),
  routesDir: join(src, "http"),
  /** The table that spreads the per-area ones (`routes-*.ts`). */
  routesRoot: "routes.ts",
  registry: resolve(pkg, "../../../services/endpoints.json"),
  outInterface: join(src, "generated/academorix-client.ts"),
  outFixture: join(src, "generated/fixture-client.ts"),
};

const check = process.argv.includes("--check");
const quiet = process.argv.includes("--quiet");

class GenError extends Error {}
const fail = (message) => {
  throw new GenError(message);
};

// --- a small TypeScript scanner ---------------------------------------------------------------

/** The source with comments and string contents blanked (same length, same line breaks). */
function blank(text, keepStrings = false) {
  const out = text.split("");
  const wipe = (from, to) => {
    for (let k = from; k < to; k++) if (out[k] !== "\n") out[k] = " ";
  };
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    const next = text[i + 1];
    if (c === "/" && next === "/") {
      let j = i;
      while (j < text.length && text[j] !== "\n") j++;
      wipe(i, j);
      i = j;
    } else if (c === "/" && next === "*") {
      const end = text.indexOf("*/", i + 2);
      const j = end === -1 ? text.length : end + 2;
      wipe(i, j);
      i = j;
    } else if (c === '"' || c === "'" || c === "`") {
      let j = i + 1;
      while (j < text.length && text[j] !== c) j += text[j] === "\\" ? 2 : 1;
      if (!keepStrings) wipe(i + 1, Math.min(j, text.length));
      i = j + 1;
    } else {
      i++;
    }
  }
  return out.join("");
}

/** Index of the bracket that closes the one at `open` (in blanked text). */
function closing(blanked, open) {
  const pairs = { "{": "}", "(": ")", "[": "]" };
  const stack = [];
  for (let i = open; i < blanked.length; i++) {
    const c = blanked[i];
    if (pairs[c]) stack.push(pairs[c]);
    else if (c === "}" || c === ")" || c === "]") {
      if (stack.pop() !== c) fail(`unbalanced brackets near offset ${i}`);
      if (stack.length === 0) return i;
    }
  }
  return fail(`unterminated block at offset ${open}`);
}

/** The members of an interface body: `{ name, text }` for each `;`-terminated declaration. */
function members(text, blanked, bodyStart, bodyEnd) {
  const out = [];
  let depth = 0;
  let from = bodyStart;
  for (let i = bodyStart; i < bodyEnd; i++) {
    const c = blanked[i];
    if (c === "{" || c === "(" || c === "[") depth++;
    else if (c === "}" || c === ")" || c === "]") depth--;
    else if (c === ";" && depth === 0) {
      const raw = blanked.slice(from, i);
      const lead = raw.length - raw.trimStart().length;
      out.push({ blanked: raw.trim(), text: text.slice(from + lead, i).trim() });
      from = i + 1;
    }
  }
  if (blanked.slice(from, bodyEnd).trim() !== "") {
    fail(`a contract member is not terminated by ";": ${text.slice(from, bodyEnd).trim()}`);
  }
  return out;
}

// --- 1. the contract parts --------------------------------------------------------------------

/**
 * Every source file that may declare a contract interface, relative to `src/` (posix): the root and the concern
 * folders (`academy/`, `platform/`, ...), not the generated client, the http and react layers or the tests.
 */
function contractFiles() {
  const skip = new Set(["generated", "http", "react", "__tests__", "node_modules"]);
  const out = [];
  const walk = (dir, prefix) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (!skip.has(entry.name)) walk(join(dir, entry.name), `${prefix}${entry.name}/`);
      } else if (
        entry.name.endsWith(".ts") &&
        !entry.name.endsWith(".test.ts") &&
        !entry.name.endsWith(".d.ts")
      )
        out.push(`${prefix}${entry.name}`);
    }
  };
  walk(src, "");
  return out.sort();
}

function readParts() {
  const isPart = (name) => name.endsWith("Api") || CONFIG.extraParts.includes(name);
  const parts = new Map();
  const files = contractFiles();
  for (const file of files) {
    const text = readFileSync(join(src, file), "utf8");
    const blanked = blank(text);
    const re = /^export interface (\w+)\s*(?:extends\s+([^{]+?))?\s*\{/gm;
    for (let m = re.exec(blanked); m; m = re.exec(blanked)) {
      const name = m[1];
      if (!isPart(name) || name === CONFIG.interfaceName) continue;
      if (parts.has(name)) fail(`contract interface ${name} is declared twice`);
      const open = m.index + m[0].length - 1;
      const close = closing(blanked, open);
      const methods = [];
      for (const member of members(text, blanked, open + 1, close)) {
        const head = /^(\w+)(\??)\s*([(<:])/.exec(member.blanked);
        if (!head) fail(`${file}: cannot read a member of ${name}: ${member.text}`);
        if (head[2] === "?" || head[3] !== "(") {
          fail(
            `${file}: ${name}.${head[1]} must be a required, non-generic method ` +
              `(the fixture skeleton and the method table assume one call signature)`,
          );
        }
        const end = closing(member.blanked, member.blanked.indexOf("("));
        const returns = member.blanked.slice(end + 1).replace(/^\s*:\s*/, "");
        methods.push({
          name: head[1],
          async: /^Promise\s*</.test(returns),
          // The contract's own marker for a write (`Idempotent & …`, an inline `idempotencyKey`).
          keyed: /\bIdempotent\b|\bidempotencyKey\b/.test(member.blanked),
        });
      }
      parts.set(name, {
        name,
        module: file.replace(/\.ts$/, ""),
        extends: (m[2] ?? "")
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
        methods,
      });
    }
  }
  for (const part of parts.values()) {
    for (const base of part.extends) {
      if (!parts.has(base)) {
        fail(`${part.name} extends ${base}, which is not a contract interface (*Api)`);
      }
    }
  }
  return parts;
}

// --- 2. the method map ------------------------------------------------------------------------

function readRoutes() {
  const entry = /(\w+):\s*\{\s*service:\s*"([^"]+)",\s*endpoint:\s*"((?:[^"\\]|\\.)*)"/g;
  /** One route file's entries, in source order. */
  const readFile = (file) => {
    const text = readFileSync(join(CONFIG.routesDir, file), "utf8");
    const found = [...blank(text, true).matchAll(entry)].map((m) => ({
      name: m[1],
      service: m[2],
      endpoint: m[3],
      file,
    }));
    const declared = (blank(text).match(/^\s+endpoint:\s*"/gm) ?? []).length;
    if (declared !== found.length) {
      fail(
        `${file}: ${declared} route(s) declare an endpoint but ${found.length} could be read — ` +
          `keep each entry as \`method: { service: "…", endpoint: "…", impl }\``,
      );
    }
    return { text, found };
  };

  // The root table lists its own entries, then spreads the per-area tables: a later spread wins,
  // as it does at runtime.
  const root = readFile(CONFIG.routesRoot);
  const tables = new Map();
  for (const file of readdirSync(CONFIG.routesDir).sort()) {
    if (!/^routes-[\w-]+\.ts$/.test(file)) continue;
    const { text, found } = readFile(file);
    const name = /^export const (\w+)\s*:/m.exec(text)?.[1];
    if (!name) fail(`${file}: no exported route table`);
    tables.set(name, found);
  }
  const routes = new Map();
  for (const route of root.found) routes.set(route.name, route);
  const spreads = [...blank(root.text).matchAll(/^ {2}\.\.\.(\w+),/gm)].map((m) => m[1]);
  for (const name of spreads) {
    const found = tables.get(name);
    if (!found) fail(`${CONFIG.routesRoot} spreads ${name}, which no routes-*.ts file exports`);
    for (const route of found) routes.set(route.name, route);
    tables.delete(name);
  }
  if (tables.size) {
    fail(`${[...tables.keys()].join(", ")}: exported but not spread into ${CONFIG.routesRoot}`);
  }
  return routes;
}

// --- 3. the Encore client metadata ------------------------------------------------------------

const shape = (verb, path) =>
  `${verb} ${path
    .split("?")[0]
    .replace(/\$\{[^}]*\}/g, ":")
    .replace(/[:*]\w*/g, ":")}`;

function readEncore() {
  const text = readClientText(CONFIG.encoreClient);
  const byShape = new Map();
  let count = 0;
  const spaces = [...text.matchAll(/^export namespace (\w+) \{/gm)];
  spaces.forEach((ns, n) => {
    const body = text.slice(ns.index, spaces[n + 1]?.index ?? text.length);
    const fns = [...body.matchAll(/^ {8}public async (\w+)\(/gm)];
    fns.forEach((fn, k) => {
      const chunk = body.slice(fn.index, fns[k + 1]?.index ?? body.length);
      const typed = /callTypedAPI\("(\w+)", `([^`]+)`/.exec(chunk);
      const raw = /callAPI\(method, `([^`]+)`/.exec(chunk);
      const stream = /createStream\w*\(`([^`]+)`/.exec(chunk);
      const verbs = typed
        ? [typed[1]]
        : raw
          ? [...(/method: ([^,)]+)/.exec(chunk)?.[1] ?? "").matchAll(/"(\w+)"/g)].map((v) => v[1])
          : stream
            ? ["GET"]
            : [];
      const path = typed?.[2] ?? raw?.[1] ?? stream?.[1];
      if (!path) return;
      count++;
      const entry = {
        id: `${ns[1]}.${fn[1]}`,
        service: ns[1],
        idempotent: chunk.includes('"idempotency-key"'),
        streaming: Boolean(stream),
      };
      for (const verb of verbs) {
        const key = shape(verb, path);
        byShape.set(key, [...(byShape.get(key) ?? []), entry]);
      }
    });
  });
  if (count === 0) fail(`no endpoint could be read from ${relative(pkg, CONFIG.encoreClient)}`);
  return { byShape, count };
}

function readRegistry() {
  if (!existsSync(CONFIG.registry)) return null;
  const json = JSON.parse(readFileSync(CONFIG.registry, "utf8"));
  return json && typeof json === "object" ? json : null;
}

// --- join -------------------------------------------------------------------------------------

function build() {
  const parts = readParts();
  const routes = readRoutes();
  const encore = readEncore();
  const registry = readRegistry();

  const extended = new Set([...parts.values()].flatMap((p) => p.extends));
  const top = [...parts.values()]
    .filter((p) => !extended.has(p.name))
    .sort((a, b) =>
      a.name === CONFIG.firstPart
        ? -1
        : b.name === CONFIG.firstPart
          ? 1
          : a.name.localeCompare(b.name),
    );
  if (!parts.has(CONFIG.firstPart)) fail(`${CONFIG.firstPart} was not found in src/`);

  const methods = new Map();
  for (const part of [...parts.values()].sort((a, b) => a.name.localeCompare(b.name))) {
    for (const method of part.methods) {
      const seen = methods.get(method.name);
      if (seen) {
        fail(`${method.name} is declared by both ${seen.part} and ${part.name}; keep one`);
      }
      methods.set(method.name, { ...method, part: part.name });
    }
  }
  for (const [name, route] of routes) {
    if (!methods.has(name)) {
      fail(`${route.file} routes "${name}", which no contract interface declares`);
    }
  }

  const unresolved = [];
  const table = [...methods.values()]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((method) => {
      const route = routes.get(method.name) ?? null;
      const calls = route
        ? [...route.endpoint.matchAll(/\b(GET|POST|PUT|PATCH|DELETE) (\/[^\s"+|→)]*)/g)]
        : [];
      const hits = [];
      for (const call of calls) {
        const found = encore.byShape.get(shape(call[1], call[2])) ?? [];
        const wanted = route.service.replace(/-/g, "_");
        const best = found.find((e) => e.service === wanted) ?? found[0];
        if (best && !hits.includes(best)) hits.push(best);
        if (!best) unresolved.push(`${method.name}: ${call[1]} ${call[2]}`);
      }
      const spec = hits.map((e) => registry?.[e.id]).find(Boolean) ?? null;
      return {
        name: method.name,
        part: method.part,
        async: method.async,
        service: route?.service ?? null,
        endpoint: route?.endpoint ?? null,
        encore: hits.map((e) => e.id),
        idempotent: method.keyed || hits.some((e) => e.idempotent),
        resource: typeof spec?.resource === "string" ? spec.resource : null,
        specialCategory: spec?.specialCategory === true,
      };
    });

  return { parts, top, table, unresolved, encoreCount: encore.count, routed: routes.size };
}

// --- emit -------------------------------------------------------------------------------------

const HEADER = [
  "// Code generated by packages/academorix/api/scripts/gen-contract.mjs. DO NOT EDIT.",
  "// Regenerate: pnpm --filter @academorix/api gen:contract",
  "",
].join("\n");

const str = (v) => (v === null ? "null" : JSON.stringify(v));

function emitInterface({ top, table }) {
  const L = [HEADER];
  for (const part of [...top].sort((a, b) => a.module.localeCompare(b.module))) {
    L.push(`import type { ${part.name} } from "../${part.module}";`);
  }
  L.push(
    "",
    "/*",
    " * The contract every adapter implements: the HTTP adapter (`../http`), the unavailable",
    " * client and the fixture adapter (`./fixture-client`). Composed from the contract parts —",
    " * `CoreApi` (`../client`) and each domain's `*Api` — which hold the signatures: they narrow",
    " * the wire types of `./encore-client` (branded ids, closed unions, screen-shaped read",
    " * models), so they are written once, next to the domain's types, and never repeated here.",
    " */",
    `export interface ${CONFIG.interfaceName}`,
    "  extends",
    ...top.map((p, i) => `    ${p.name}${i === top.length - 1 ? " {}" : ","}`),
    "",
    `export type ContractMethodName = keyof ${CONFIG.interfaceName};`,
    "",
    "/** What the generator knows about one contract method. */",
    "export interface ContractMethod {",
    "  /** The contract interface that declares it. */",
    "  readonly part: string;",
    "  /** The Encore service that serves it; null when no endpoint is mapped (`../http/routes`). */",
    "  readonly service: string | null;",
    "  /** `METHOD /path` as the method map states it; null when no endpoint is mapped. */",
    "  readonly endpoint: string | null;",
    "  /** The generated Encore client functions behind it (`service.function`), in call order. */",
    "  readonly encore: readonly string[];",
    "  /** A write: the input carries an idempotency key (sent as `Idempotency-Key`). */",
    "  readonly idempotent: boolean;",
    "  /** The endpoint registry's resource (`services/endpoints.json`, row 14.17), once it exists. */",
    "  readonly resource: string | null;",
    "  /** Special category (medical, safeguarding, pickup): never cached, never persisted. */",
    "  readonly specialCategory: boolean;",
    "}",
    "",
    "/** The contract interfaces the client is composed from. */",
    `export const CONTRACT_PARTS = [${top.map((p) => str(p.name)).join(", ")}] as const;`,
    "",
    "/** Adapter-local session plumbing: these never have an endpoint of their own. */",
    `export const SESSION_METHODS = [${CONFIG.sessionMethods.map(str).join(", ")}] as const satisfies readonly ContractMethodName[];`,
    "",
    "/**",
    " * Every contract method, by name. Checked against the interface both ways: a method missing",
    " * here, or one listed here that the interface lost, is a type error until regenerated.",
    " */",
    "export const CONTRACT_METHODS = {",
  );
  for (const m of table) {
    L.push(
      `  ${m.name}: { part: ${str(m.part)}, service: ${str(m.service)}, endpoint: ${str(m.endpoint)}, ` +
        `encore: [${m.encore.map(str).join(", ")}], idempotent: ${m.idempotent}, ` +
        `resource: ${str(m.resource)}, specialCategory: ${m.specialCategory} },`,
    );
  }
  L.push(
    "} as const satisfies Record<ContractMethodName, ContractMethod>;",
    "",
    "/** The names of every contract method, in name order. */",
    "export const CONTRACT_METHOD_NAMES = Object.keys(CONTRACT_METHODS) as readonly ContractMethodName[];",
    "",
  );
  return L.join("\n");
}

function emitFixture({ table }) {
  const L = [
    HEADER,
    'import { NotAvailableError } from "../errors";',
    `import type { ${CONFIG.interfaceName}, ContractMethodName } from "./academorix-client";`,
    "",
    "/*",
    " * The fixture adapter's skeleton: one entry per contract method, typed as the contract, so it",
    " * cannot drift from it (a method added to or dropped from the contract fails tsc here until",
    " * the file is regenerated). It holds no data: a test or a story passes handlers for the",
    " * methods it exercises (fake data only); every other method rejects with `NotAvailableError`,",
    " * exactly as the HTTP adapter does for a method without an endpoint. Screens never import it.",
    " */",
    "",
    "/** Handlers for the methods a test needs; each has the contract's exact signature. */",
    `export type FixtureHandlers = Partial<${CONFIG.interfaceName}>;`,
    "",
    "export interface FixtureCall {",
    "  readonly method: ContractMethodName;",
    "  readonly args: readonly unknown[];",
    "}",
    "",
    "export interface FixtureClientOptions {",
    "  /** Called before every method, handled or not (record calls, assert on inputs). */",
    "  onCall?(call: FixtureCall): void;",
    "}",
    "",
    "type AnyMethod = (...args: unknown[]) => unknown;",
    "",
    "export function createFixtureClient(",
    "  handlers: FixtureHandlers = {},",
    "  options: FixtureClientOptions = {},",
    `): ${CONFIG.interfaceName} {`,
    "  const run = <K extends ContractMethodName>(",
    "    method: K,",
    "    args: readonly unknown[],",
    "    sync = false,",
    `  ): ReturnType<${CONFIG.interfaceName}[K]> => {`,
    "    options.onCall?.({ method, args });",
    "    const handler = handlers[method] as unknown as AnyMethod | undefined;",
    "    const result = handler",
    "      ? handler(...args)",
    "      : sync",
    "        ? undefined",
    "        : Promise.reject(new NotAvailableError(method));",
    `    return result as ReturnType<${CONFIG.interfaceName}[K]>;`,
    "  };",
    "",
    `  const client: ${CONFIG.interfaceName} = {`,
  ];
  for (const m of table) {
    L.push(`    ${m.name}: (...args) => run(${str(m.name)}, args${m.async ? "" : ", true"}),`);
  }
  L.push("  };", "  return client;", "}", "");
  return L.join("\n");
}

// --- main -------------------------------------------------------------------------------------

try {
  const model = build();
  const outputs = [
    [CONFIG.outInterface, emitInterface(model)],
    [CONFIG.outFixture, emitFixture(model)],
  ];
  const stale = [];
  for (const [path, text] of outputs) {
    const current = existsSync(path) ? readFileSync(path, "utf8") : "";
    if (current === text) continue;
    if (check) stale.push(relative(process.cwd(), path));
    else writeFileSync(path, text);
  }
  if (stale.length) {
    console.error(
      `${stale.join(", ")} ${stale.length === 1 ? "is" : "are"} stale — run ` +
        "`pnpm --filter @academorix/api gen:contract` and commit the result.",
    );
    process.exit(1);
  }
  if (!quiet) {
    const mapped = model.table.filter((m) => m.endpoint !== null).length;
    const linked = model.table.filter((m) => m.encore.length > 0).length;
    process.stdout.write(
      `${check ? "current" : "wrote"}: ${model.table.length} contract methods in ` +
        `${model.parts.size} interfaces · ${mapped} mapped to an endpoint · ${linked} linked to ` +
        `the Encore client (${model.encoreCount} endpoints)\n`,
    );
    if (model.unresolved.length && process.argv.includes("--verbose")) {
      process.stdout.write(
        `not found in the Encore client (${model.unresolved.length}):\n` +
          model.unresolved.map((u) => `  ${u}\n`).join(""),
      );
    }
  }
} catch (err) {
  if (!(err instanceof GenError)) throw err;
  console.error(`gen-contract: ${err.message}`);
  process.exit(1);
}
