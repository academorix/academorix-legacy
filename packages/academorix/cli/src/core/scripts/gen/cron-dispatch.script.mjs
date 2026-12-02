#!/usr/bin/env node
// Academorix file contract:
// Purpose: writes the cron gateway's dispatch table (cron name -> the `~encore/clients` call of its endpoint) from every `new CronJob(` the Encore app declares under services/, and with --check fails when a declared cron is missing from the committed table or the table names one that is gone (ACA-3137).
// Boundary: reads source text only, the same literals Encore's parser reads (`new Service("<name>")`, `new CronJob("<name>", { endpoint })`, `export const <endpoint> = api(`); never runs a service, never connects to anything, never reads a secret.
// Runtime: node
// Governing contract: services/platform/cron-gateway/AGENTS.md
/**
 * Usage (from anywhere in the repository):
 *
 *   pnpm academorix gen cron-dispatch            rewrite the table
 *   pnpm academorix gen cron-dispatch --check    exit 1 when the committed table is stale (a cron added, renamed,
 *                                                moved or removed), naming the missing and extra crons
 *
 * Self-hosted production has no Encore cron trigger (the self-host image runs the services, never the crons;
 * infra/selfhost/CRONS-PROD.md on the ACA-3137 part B branch). Its scheduler calls the one key-guarded gateway endpoint,
 * `POST /internal/cron/:name`, and the gateway makes the same internal call Encore Cloud's trigger makes. This table
 * is the allow-list: a cron missing from it never runs on self-host, so the check belongs in every gate.
 *
 * Deterministic: no clock, no random value; rows sorted by cron name, clients by name. The output is already in the
 * repository's oxfmt shape (printWidth 100, double quotes, trailing commas).
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
/** The repository root (this file is packages/academorix/cli/src/core/scripts/gen/). */
export const REPO_ROOT = resolve(here, "../../../../../../..");

/** The committed table, relative to the repository root. */
export const OUTPUT_PATH =
  "services/platform/cron-gateway/src/modules/cron_gateway/generated/cron-dispatch.registry.ts";

/** Folders never scanned: dependencies, Encore's generated code, tests and the backend's own tools. */
const SKIP_DIRS = new Set(["node_modules", "encore.gen", ".encore", "__tests__", "scripts"]);

const IDENT = /^[A-Za-z_$][\w$]*$/;
const CRON_NAME = /^[a-z0-9][a-z0-9-]*$/;

/** Code-point order, so the output never depends on the machine's locale. */
const byCodePoint = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** Every non-test TypeScript source file under `dir`, sorted. */
export function sourceFiles(dir) {
  const files = [];
  const walk = (d) => {
    for (const entry of readdirSync(d)) {
      if (SKIP_DIRS.has(entry) || entry.startsWith(".")) continue;
      const path = join(d, entry);
      let info;
      try {
        info = statSync(path);
      } catch {
        continue;
      }
      if (info.isDirectory()) walk(path);
      else if (/\.tsx?$/.test(entry) && !/\.(test|spec|d)\.tsx?$/.test(entry)) files.push(path);
    }
  };
  walk(dir);
  return files.sort(byCodePoint);
}

/**
 * The text with comments blanked out (same length, newlines kept), so a commented example never counts and an
 * index into the result is an index into the source. Strings are kept: `//` inside a string literal is not a comment.
 */
export function stripComments(text) {
  let out = "";
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    const next = text[i + 1];
    if (c === '"' || c === "'" || c === "`") {
      let j = i + 1;
      while (j < text.length && text[j] !== c) j += text[j] === "\\" ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j + 1;
    } else if (c === "/" && next === "/") {
      let j = i;
      while (j < text.length && text[j] !== "\n") j += 1;
      out += " ".repeat(j - i);
      i = j;
    } else if (c === "/" && next === "*") {
      const end = text.indexOf("*/", i + 2);
      const j = end < 0 ? text.length : end + 2;
      out += text.slice(i, j).replace(/[^\n]/g, " ");
      i = j;
    } else {
      out += c;
      i += 1;
    }
  }
  return out;
}

/** The `{ ... }` object literal that opens at index `open`, braces balanced; "" when unbalanced. */
function objectAt(text, open) {
  let depth = 0;
  for (let k = open; k < text.length; k++) {
    if (text[k] === "{") depth += 1;
    else if (text[k] === "}" && --depth === 0) return text.slice(open, k + 1);
  }
  return "";
}

/** `services/<product>/<service>`: the nearest folder at or above `file` that holds an encore.service.ts. */
function serviceFolderOf(root, file) {
  const servicesDir = join(root, "services");
  let d = dirname(file);
  while (d.startsWith(servicesDir) && d !== servicesDir) {
    if (existsSync(join(d, "encore.service.ts"))) return d;
    d = dirname(d);
  }
  return null;
}

/** The Encore service name a folder declares: `new Service("<name>"` in its encore.service.ts. */
function serviceNameOf(folder, cache) {
  if (cache.has(folder)) return cache.get(folder);
  const text = stripComments(readFileSync(join(folder, "encore.service.ts"), "utf8"));
  const name = /new\s+Service\s*\(\s*"([\w-]+)"/.exec(text)?.[1] ?? null;
  cache.set(folder, name);
  return name;
}

/** The `~encore/clients` export of a service: Encore writes a hyphen as an underscore (`video_analysis`). */
export const clientOf = (service) => service.replace(/-/g, "_");

/** Whether `text` (comments stripped) defines `const <name> = api(` (optionally exported, optionally typed). */
function definesEndpoint(text, name) {
  return new RegExp(
    `\\bconst\\s+${name.replace(/\$/g, "\\$")}\\s*(?::[^=]+)?=\\s*api\\s*[(<.]`,
  ).test(text);
}

/** The local binding `ident` of an `import { a as ident } from "./x"`: { exported, from } or null. */
function importOf(text, ident) {
  for (const m of text.matchAll(/import\s+(?:type\s+)?\{([^}]*)\}\s*from\s*"([^"]+)"/g)) {
    for (const part of m[1].split(",")) {
      const [exported, local] = part
        .trim()
        .replace(/^type\s+/, "")
        .split(/\s+as\s+/)
        .map((s) => s.trim());
      if ((local ?? exported) === ident && exported) return { exported, from: m[2] };
    }
  }
  return null;
}

/** The file a relative import names (`./x` -> x.ts, x.tsx or x/index.ts), or null. */
function resolveImport(file, spec) {
  if (!spec.startsWith(".")) return null;
  const base = resolve(dirname(file), spec.replace(/\.js$/, ""));
  for (const cand of [`${base}.ts`, `${base}.tsx`, join(base, "index.ts")])
    if (existsSync(cand)) return cand;
  return null;
}

/**
 * Every cron the app declares: { name, service, client, endpoint, file } sorted by name. Throws (with every
 * problem listed) when a cron's endpoint cannot be resolved to an `api(` export of a service, or a name is declared twice.
 */
export function scanCrons(root = REPO_ROOT) {
  const files = sourceFiles(join(root, "services"));
  const texts = new Map(files.map((f) => [f, stripComments(readFileSync(f, "utf8"))]));
  const names = new Map();
  const rows = [];
  const problems = [];
  const rel = (f) => relative(root, f);

  /** Every file of a service folder that defines `const <name> = api(`. */
  const definersIn = (folder, name) =>
    files.filter((f) => f.startsWith(`${folder}/`) && definesEndpoint(texts.get(f), name));

  for (const [file, text] of texts) {
    for (const m of text.matchAll(/new\s+CronJob\s*\(\s*"([^"]+)"\s*,\s*\{/g)) {
      const name = m[1];
      const where = `${rel(file)}: cron "${name}"`;
      if (!CRON_NAME.test(name)) {
        problems.push(`${where}: a cron name is lowercase words joined by hyphens`);
        continue;
      }
      if (names.has(name)) {
        problems.push(`${where}: also declared in ${names.get(name)}`);
        continue;
      }
      names.set(name, rel(file));
      const opts = objectAt(text, m.index + m[0].length - 1);
      const ident = /\bendpoint\s*:\s*([A-Za-z_$][\w$]*)\s*[,}\n]/.exec(opts)?.[1];
      if (!ident) {
        problems.push(`${where}: no \`endpoint: <identifier>\` in its options`);
        continue;
      }
      // The endpoint is defined in this file, or imported into it (one hop, an alias followed).
      let endpoint = ident;
      let endpointFile = definesEndpoint(text, ident) ? file : null;
      if (!endpointFile) {
        const imp = importOf(text, ident);
        if (imp) {
          endpoint = imp.exported;
          const target = resolveImport(file, imp.from);
          if (target && texts.has(target) && definesEndpoint(texts.get(target), endpoint))
            endpointFile = target;
          else if (target) {
            // a barrel: the one file of the target's service that defines it
            const folder = serviceFolderOf(root, target);
            const found = folder ? definersIn(folder, endpoint) : [];
            if (found.length === 1) endpointFile = found[0];
          }
        }
      }
      if (!endpointFile) {
        const folder = serviceFolderOf(root, file);
        const found = folder ? definersIn(folder, endpoint) : [];
        if (found.length === 1) endpointFile = found[0];
      }
      if (!endpointFile) {
        problems.push(
          `${where}: endpoint ${ident} is no \`const ${endpoint} = api(\` of a service`,
        );
        continue;
      }
      const folder = serviceFolderOf(root, endpointFile);
      const service = folder ? serviceNameOf(folder, new Map()) : null;
      if (!service) {
        problems.push(`${where}: ${rel(endpointFile)} is in no service folder (encore.service.ts)`);
        continue;
      }
      if (!IDENT.test(endpoint)) {
        problems.push(`${where}: endpoint name ${endpoint} is not an identifier`);
        continue;
      }
      rows.push({ name, service, client: clientOf(service), endpoint, file: rel(file) });
    }
  }
  if (problems.length)
    throw new Error(`cron-dispatch: ${problems.length} problem(s)\n  ${problems.join("\n  ")}`);
  return rows.sort((a, b) => byCodePoint(a.name, b.name));
}

const HEADER = [
  "// GENERATED by pnpm academorix gen cron-dispatch from every `new CronJob(` under services/. Do not edit: run it again.",
  "// Academorix file contract:",
  "// Purpose: the cron gateway's allow-list: each cron job the Encore app declares, by name, mapped to the internal call of its endpoint (the call Encore Cloud's cron trigger makes).",
  "// Boundary: data only, written by packages/academorix/cli/src/core/scripts/gen/cron-dispatch.script.mjs; `pnpm academorix gen cron-dispatch --check` fails when a cron is missing or extra.",
  "// Runtime: node (Encore service platform/cron-gateway)",
  "// Governing contract: services/platform/cron-gateway/AGENTS.md",
];

/** The table's text for `rows` (from scanCrons). */
export function render(rows) {
  const clients = [...new Set(rows.map((r) => r.client))].sort(byCodePoint);
  const lines = [...HEADER, "import {"];
  for (const c of clients) lines.push(`  ${c},`);
  lines.push('} from "~encore/clients";', "");
  lines.push(
    `/** Every cron job of the app (${rows.length}), by name: \`() => <service>.<endpoint>()\`, an internal call with no request. */`,
  );
  lines.push("export const CRON_DISPATCH = {");
  for (const r of rows) lines.push(`  "${r.name}": () => ${r.client}.${r.endpoint}(),`);
  lines.push("} as const satisfies Readonly<Record<string, () => Promise<unknown>>>;", "");
  lines.push('/** A cron job\'s name, as its `new CronJob("<name>", …)` declares it. */');
  lines.push("export type CronName = keyof typeof CRON_DISPATCH;", "");
  lines.push("/** How many cron jobs the table covers. */");
  lines.push(`export const CRON_COUNT = ${rows.length};`, "");
  return lines.join("\n");
}

/** The cron names a committed table maps (its `"<name>": () =>` keys), in file order. */
export function namesIn(text) {
  return [...text.matchAll(/^\s+"([a-z0-9-]+)": \(\) =>/gm)].map((m) => m[1]);
}

/**
 * The difference between the declared crons and a committed table's text: names missing from the table, names it
 * has that no cron declares, and whether anything else differs (an endpoint moved, a client renamed, the header).
 */
export function compare(rows, committed) {
  const declared = new Set(rows.map((r) => r.name));
  const inTable = new Set(namesIn(committed ?? ""));
  return {
    missing: [...declared].filter((n) => !inTable.has(n)),
    extra: [...inTable].filter((n) => !declared.has(n)),
    stale: committed !== render(rows),
  };
}

/** Runs the generator: writes the table, or with `check` reports drift. Returns the exit code. */
export function main(
  argv = process.argv.slice(2),
  { root = REPO_ROOT, log = console.log, err = console.error } = {},
) {
  const check = argv.includes("--check");
  let rows;
  try {
    rows = scanCrons(root);
  } catch (e) {
    err(e.message);
    return 1;
  }
  const out = join(root, OUTPUT_PATH);
  const committed = existsSync(out) ? readFileSync(out, "utf8") : null;
  if (check) {
    const { missing, extra, stale } = compare(rows, committed);
    if (!stale) {
      log(`cron-dispatch: ${rows.length} crons, the table is current`);
      return 0;
    }
    if (committed === null) err(`cron-dispatch: ${OUTPUT_PATH} does not exist`);
    else {
      for (const n of missing) err(`cron-dispatch: missing from the table: ${n}`);
      for (const n of extra) err(`cron-dispatch: in the table but declared nowhere: ${n}`);
      if (!missing.length && !extra.length)
        err("cron-dispatch: the table differs (an endpoint, a service or the header changed)");
    }
    err("cron-dispatch: run `pnpm academorix gen cron-dispatch` and commit the table");
    return 1;
  }
  const text = render(rows);
  if (committed === text) {
    log(`cron-dispatch: ${rows.length} crons, unchanged`);
    return 0;
  }
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, text);
  log(`cron-dispatch: wrote ${OUTPUT_PATH} (${rows.length} crons)`);
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  process.exit(main());
