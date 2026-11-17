#!/usr/bin/env node
// repo-check adapter: do the hand-written services' stub files match what the generator would write?
// (platform foundations F10, report-only)
//
// A service that is not declared (no service.declaration.ts) keeps six stubs by hand: db.ts, orm.ts, cache.ts,
// audit-publish.ts, support-recorder.ts and erasure.ts. tools/scripts/gen-service.mjs writes the same six files
// for a declared service. This check reads each hand-written stub, takes the few values that belong to the
// service (the database name, the entity list, the idempotency hours, the recorder names, the erasure name),
// renders the generator's template with them and compares the TOKENS of the two texts: whitespace, comments and
// trailing commas are not drift, code is. The result tells a person how far a service is from being declared
// (nothing to do, or a list of what to move). A declared (generated) service is skipped: `gen-service --check`
// owns it. A stub the service does not have is not reported.
//
// Findings (all `info`, never blocking), one per service that has drift, plus one summary:
//   stub-drift   rule `stub-drift`: which stubs differ and the first difference of each
//   summary      rule `summary`: how many services were read, in shape, with drift, skipped as generated
//
//   node tools/scripts/checks/service-shape.mjs [--root <dir>] [--detail] [--format json]
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { finding, report } from "../lib/findings.mjs";
import { loadTypeScript } from "../lib/handler-facts.mjs";
import {
  auditPublish,
  cache,
  db,
  erasure,
  orm,
  supportRecorder,
} from "../lib/gen-service/emit.mjs";
import { DECLARATION_FILE } from "../lib/gen-service/registry.mjs";

export const CHECK_ID = "service-shape";
/** The stubs compared, in the order they are reported. */
export const STUBS = [
  "db.ts",
  "orm.ts",
  "cache.ts",
  "audit-publish.ts",
  "support-recorder.ts",
  "erasure.ts",
];

const toolsRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const SKIP_DIRS = new Set(["node_modules", "encore.gen", ".encore"]);
const byCodePoint = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** The ids (`academy/people`) of every service folder under `root/services`: it holds encore.service.ts. */
export function findServices(root) {
  const base = join(root, "services");
  if (!existsSync(base)) return [];
  const out = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir).sort(byCodePoint)) {
      if (SKIP_DIRS.has(name)) continue;
      const p = join(dir, name);
      if (!statSync(p).isDirectory()) continue;
      if (existsSync(join(p, "encore.service.ts")))
        out.push(relative(base, p).split("\\").join("/"));
      else walk(p);
    }
  };
  walk(base);
  return out;
}

// ---- tokens -------------------------------------------------------------------------------------

/** The tokens of `text` (no whitespace, no comments, no comma before a closing bracket). */
export function tokensOf(ts, text) {
  const scanner = ts.createScanner(ts.ScriptTarget.Latest, true, ts.LanguageVariant.Standard, text);
  const out = [];
  for (let k = scanner.scan(); k !== ts.SyntaxKind.EndOfFileToken; k = scanner.scan())
    out.push({ kind: k, text: scanner.getTokenText() });
  const closers = new Set([
    ts.SyntaxKind.CloseParenToken,
    ts.SyntaxKind.CloseBracketToken,
    ts.SyntaxKind.CloseBraceToken,
  ]);
  return out
    .filter((t, i) => !(t.kind === ts.SyntaxKind.CommaToken && closers.has(out[i + 1]?.kind)))
    .map((t) => t.text);
}

/** `null` when the two token lists are equal, else a short note on the first difference. */
export function firstDifference(actual, expected) {
  let i = 0;
  while (i < actual.length && i < expected.length && actual[i] === expected[i]) i++;
  if (i === actual.length && i === expected.length) return null;
  const show = (list) => {
    if (i >= list.length) return "the end of the file";
    const s = list.slice(Math.max(0, i - 2), i + 6).join(" ");
    return s === "" ? "the end of the file" : `\`${s.length > 90 ? `${s.slice(0, 90)}…` : s}\``;
  };
  return `the file has ${show(actual)} where the template has ${show(expected)}`;
}

// ---- what one stub says about its service -----------------------------------------------------------

const unreadable = (why) => ({ unreadable: why });

/**
 * The template text for one stub of service `id`, with the values read from the stub (and from encore.service.ts
 * for the service name). Returns `{ expected }` or `{ unreadable }` (the stub is not in a shape the template
 * can be filled from: that is drift too).
 */
export function expectedFor({ id, stub, text: raw, serviceName, ts }) {
  if (stub === "support-recorder.ts") return { expected: supportRecorder() };
  // with `ts`, the values are read from the tokens, so a comment or a line break inside a call is no obstacle
  const text = ts ? tokensOf(ts, raw).join(" ") : raw;
  if (stub === "db.ts") {
    const m =
      /new\s+SQLDatabase\s*\(\s*"([^"]+)"\s*,\s*\{\s*migrations\s*:\s*"([^"]+)"\s*\}\s*\)/.exec(
        text,
      );
    if (!m)
      return unreadable('the SQLDatabase call is not `new SQLDatabase("name", { migrations })`');
    return { expected: db({ database: { name: m[1], migrations: m[2] } }) };
  }
  if (stub === "orm.ts") {
    const m = /entities\s*:\s*\[([^\]]*)\]/.exec(text);
    if (!m) return unreadable("the entities are not a literal list (`entities: [A, B]`)");
    const names = m[1]
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (names.some((n) => !/^[A-Za-z_$][\w$]*$/.test(n)))
      return unreadable("the entities list holds more than names");
    return { expected: orm({ database: { entities: names } }) };
  }
  if (stub === "cache.ts") {
    const hours = /expireInHours\s*\(\s*(\d+)\s*\)/.exec(text);
    const name = /keyPattern\s*:\s*"([^"]+)\/idem\//.exec(text);
    if (!hours) return unreadable("no `expireInHours(<hours>)` idempotency keyspace");
    return {
      expected: cache(
        { name: name?.[1] ?? serviceName, idempotency: { hours: Number(hours[1]) } },
        id,
      ),
    };
  }
  if (stub === "audit-publish.ts") {
    const recorders = [
      ...text.matchAll(/export\s+(?:async\s+function|const)\s+(recordAudit|recordSystemAudit)\b/g),
    ].map((m) => m[1]);
    const unique = [...new Set(recorders)];
    if (!unique.length) return unreadable("no `recordAudit` or `recordSystemAudit` export");
    return { expected: auditPublish({ audit: { recorders: unique } }, id) };
  }
  if (stub === "erasure.ts") {
    const m =
      /handleTenantErasure\s*\(\s*\(\s*m\s*\)\s*=>\s*tenantErasureHandled\s*\.\s*publish\s*\(\s*m\s*\)\s*,\s*"([^"]+)"/.exec(
        text,
      );
    if (!m) return unreadable('no `handleTenantErasure((m) => ..., "name", ...)` call');
    return {
      expected: erasure(
        { name: m[1], erasure: { mode: "standard", summary: "x", name: m[1] } },
        id,
      ),
    };
  }
  return unreadable(`${stub} is not a stub this check knows`);
}

/** The service name from encore.service.ts (`new Service("name"`), else the folder's leaf. */
export function serviceNameOf(text, id) {
  return /new Service\(\s*"([^"]+)"/.exec(text ?? "")?.[1] ?? id.split("/").at(-1);
}

// ---- the analysis --------------------------------------------------------------------------------

/**
 * `{ services: [{ id, stubs: [{ name, status: "same"|"differs"|"unreadable", detail }] }], generated: [id] }`.
 * `generated` lists the declared services that were skipped.
 */
export function analyse(root, ts = loadTypeScript(toolsRoot)) {
  const services = [];
  const generated = [];
  for (const id of findServices(root)) {
    const dir = join(root, "services", id);
    if (existsSync(join(dir, DECLARATION_FILE))) {
      generated.push(id);
      continue;
    }
    const serviceText = readFileSync(join(dir, "encore.service.ts"), "utf8");
    const serviceName = serviceNameOf(serviceText, id);
    const stubs = [];
    for (const name of STUBS) {
      const p = join(dir, name);
      if (!existsSync(p)) continue;
      const text = readFileSync(p, "utf8");
      const r = expectedFor({ id, stub: name, text, serviceName, ts });
      if (r.unreadable) {
        stubs.push({ name, status: "unreadable", detail: r.unreadable });
        continue;
      }
      const diff = firstDifference(tokensOf(ts, text), tokensOf(ts, r.expected));
      stubs.push(
        diff === null ? { name, status: "same" } : { name, status: "differs", detail: diff },
      );
    }
    services.push({ id, stubs });
  }
  return { services, generated };
}

/** Findings of an analysis; `detail` puts each stub's first difference in the message. */
export function findingsOf({ services, generated }, { detail = true } = {}) {
  const out = [];
  let inShape = 0;
  for (const s of services) {
    const off = s.stubs.filter((x) => x.status !== "same");
    if (!off.length) {
      inShape++;
      continue;
    }
    const lines = off.map((x) =>
      detail
        ? `${x.name} (${x.status === "unreadable" ? `not in the template's shape: ${x.detail}` : x.detail})`
        : x.name,
    );
    out.push(
      finding({
        check: CHECK_ID,
        rule: "stub-drift",
        severity: "info",
        path: `services/${s.id}`,
        message: `${off.length} of ${s.stubs.length} stubs differ from what gen-service would write: ${lines.join("; ")}.`,
        fix: `Declare the service (service.declaration.ts, see docs/plans/encore-generator-study-2026-11.md) and run node tools/scripts/gen-service.mjs ${s.id}.`,
      }),
    );
  }
  out.push(
    finding({
      check: CHECK_ID,
      rule: "summary",
      severity: "info",
      path: null,
      message: `${services.length} hand-written services read: ${inShape} in the template's shape, ${services.length - inShape} with drift; ${generated.length} generated services skipped.`,
    }),
  );
  return out;
}

export async function run({ root }) {
  return findingsOf(analyse(root), { detail: true });
}

function main(argv) {
  const i = argv.indexOf("--root");
  const root = i >= 0 ? resolve(argv[i + 1]) : toolsRoot;
  return report(findingsOf(analyse(root), { detail: argv.includes("--detail") }), { argv });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  process.exit(main(process.argv.slice(2)));
