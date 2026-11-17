#!/usr/bin/env node
// One contract part of @academorix/api, generated (platform foundations, F16; ADR 0050).
//
//   node tools/scripts/gen-contract-part.mjs <domain>            write the part and its route table
//   node tools/scripts/gen-contract-part.mjs <domain> --check    fail if a committed file is stale
//   node tools/scripts/gen-contract-part.mjs <domain> --report   print the findings (never fails)
//   node tools/scripts/gen-contract-part.mjs --all [--check]     every domain that has a table
//
// The typed contract of @academorix/api is made of contract parts (packages/academorix/api/src/*.ts,
// each an exported `*Api` interface plus the wire types it speaks) and route tables
// (src/http/routes*.ts). packages/academorix/api/scripts/gen-contract.mjs reads them as text and
// compiles src/generated/academorix-client.ts. This script writes one part and its route table
// instead of a person, so the contract has one source: the catalogue.
//
// Inputs, all committed files (no running Encore, no type checker, no secrets):
//   docs/api/actions.json                                  per endpoint: verb, path, service,
//                                                          idempotency, input and output type names
//   packages/academorix/domain/src/ids.ts                  the id table: an `Id<"kind">` in the
//                                                          table must name a kind that exists
//   tools/scripts/data/contract-parts/<domain>.json        the small table a person writes: the
//                                                          closed unions, the wire types, the
//                                                          one-line summaries and the narrowed
//                                                          argument types the catalogue cannot know
//
// Outputs (committed; do not hand-edit):
//   the part file and the route table the domain's table names
//
// The output is deterministic: no date, no duration, the order of the table. Differences between
// the table and the catalogue (a field the endpoint does not have, a wire name that moved) are
// reported as findings (check id "contract-part"); they never fail the run. A catalogue row that
// is missing, or a table that cannot be written as TypeScript, does.
import { existsSync, readdirSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { finding, report } from "./lib/findings.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../..");

export const CHECK_ID = "contract-part";
export const TABLES_DIR = "tools/scripts/data/contract-parts";
export const CATALOGUE_PATH = "docs/api/actions.json";
export const IDS_PATH = "packages/academorix/domain/src/ids.ts";
const SELF = "tools/scripts/gen-contract-part.mjs";
const WIDTH = 100;

export class GenError extends Error {}
const fail = (message) => {
  throw new GenError(message);
};

// ---- reading the inputs ------------------------------------------------------------------------

/** The catalogue as a map `service.name` -> row. */
export function indexCatalogue(catalogue) {
  const map = new Map();
  for (const row of catalogue.actions ?? []) map.set(row.key, row);
  return map;
}

/** The id kinds in `ID_PREFIX` (`athlete`, `staffInvite`, ...), read as text. */
export function readIdKinds(text) {
  const body = /export const ID_PREFIX = \{([\s\S]*?)\n\} as const/.exec(text)?.[1];
  if (body === undefined) fail(`${IDS_PATH}: ID_PREFIX was not found`);
  const kinds = new Set();
  for (const m of body.matchAll(/^\s{2}(\w+):\s*"/gm)) kinds.add(m[1]);
  return kinds;
}

/** The string members of `export const NAME ... = [ ... ]` in a source text, or null. */
export function readStringList(text, name) {
  const m = new RegExp(`export const ${name}\\b[^=]*=\\s*\\[([^\\]]*)\\]`).exec(text);
  if (!m) return null;
  return [...m[1].matchAll(/"([^"]*)"/g)].map((s) => s[1]);
}

/** The top-level field names of a catalogue input type such as `{ a: string; b?: number }`. */
export function inputFieldNames(type) {
  if (typeof type !== "string") return [];
  const names = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < type.length; i++) {
    const c = type[i];
    if (c === "{" || c === "(" || c === "[" || c === "<") depth++;
    else if (c === "}" || c === ")" || c === "]" || c === ">") depth--;
    else if ((c === ";" || c === ",") && depth === 1) {
      const name = /^\s*(\w+)\??\s*:/.exec(type.slice(start, i))?.[1];
      if (name) names.push(name);
      start = i + 1;
    }
    if (i === 0) start = 1;
  }
  const last = /^\s*(\w+)\??\s*:/.exec(type.slice(start))?.[1];
  if (last) names.push(last);
  return names;
}

const pathParams = (path) => [...path.matchAll(/:(\w+)/g)].map((m) => m[1]);

// ---- writing TypeScript ------------------------------------------------------------------------

const header = (table, what) =>
  [
    `// Code generated by ${SELF} from ${TABLES_DIR}/${table.domain}.json and ${CATALOGUE_PATH}. DO NOT EDIT.`,
    `// Regenerate: node ${SELF} ${table.domain}`,
    `// ${what}`,
    "",
  ].join("\n");

const doc = (text, indent = "") => (text ? [`${indent}/** ${text} */`] : []);

function union(decl) {
  const values = decl.values.map((v) => JSON.stringify(v));
  const one = `export type ${decl.union} = ${values.join(" | ")};`;
  const lines = [
    ...doc(decl.doc),
    one.length <= WIDTH
      ? one
      : `export type ${decl.union} =\n${values.map((v) => `  | ${v}`).join("\n")};`,
  ];
  if (decl.list) {
    const items = values.join(", ");
    const head = `export const ${decl.list}: readonly ${decl.union}[] = `;
    lines.push(
      "",
      `${head}[${items}];`.length <= WIDTH
        ? `${head}[${items}];`
        : `${head}[\n${values.map((v) => `  ${v},`).join("\n")}\n];`,
    );
  }
  return lines.join("\n");
}

function iface(decl) {
  const lines = [`export interface ${decl.interface} {`];
  for (const f of decl.fields) {
    lines.push(...doc(f.doc, "  "), `  ${f.name}${f.optional ? "?" : ""}: ${f.type};`);
  }
  lines.push("}");
  return lines.join("\n");
}

/** What a method's catalogue row says about its wire call. */
function wireFacts(method, row) {
  const keyedOnWire = row.idempotency !== "none" && row.idempotency != null;
  const keyedInContract = keyedOnWire || method.contractKey === true;
  return { keyedOnWire, keyedInContract };
}

function methodSignature(method, row) {
  const { keyedInContract } = wireFacts(method, row);
  const style = method.style ?? "object";
  const fields = method.input ?? [];
  const returns = `Promise<${method.output}>`;
  const lines = [
    ...doc(`\`${row.endpoint.method} ${row.endpoint.path}\` - ${method.summary}`, "  "),
  ];
  if (style === "positional") {
    if (keyedInContract)
      fail(`${method.name}: a positional method cannot carry an idempotency key`);
    const params = fields.map((f) => `${f.name}: ${f.type}`).join(", ");
    lines.push(`  ${method.name}(${params}): ${returns};`);
    return lines;
  }
  const members = [
    ...(keyedInContract ? [{ name: "idempotencyKey", type: "string" }] : []),
    ...fields,
  ].map((f) => `${f.name}${f.optional ? "?" : ""}: ${f.type}`);
  if (members.length === 0) {
    lines.push(`  ${method.name}(): ${returns};`);
    return lines;
  }
  const one = `  ${method.name}(input: { ${members.join("; ")} }): ${returns};`;
  if (one.length <= WIDTH) lines.push(one);
  else {
    lines.push(
      `  ${method.name}(input: {`,
      ...members.map((m) => `    ${m};`),
      `  }): ${returns};`,
    );
  }
  return lines;
}

function renderPart(table, rows) {
  const out = [header(table, "The contract part: wire types and the narrowed method signatures.")];
  if (table.part.doc?.length) {
    out.push("/*", ...table.part.doc.map((l) => ` * ${l}`), " */", "");
  }
  for (const decl of table.declarations) {
    out.push(decl.union ? union(decl) : iface(decl), "");
  }
  out.push(`export interface ${table.part.interface} {`);
  for (const method of table.methods) out.push(...methodSignature(method, rows.get(method.key)));
  out.push("}", "");
  return out.join("\n");
}

function routeEntry(method, row) {
  const style = method.style ?? "object";
  const { keyedOnWire } = wireFacts(method, row);
  const ns = row.service.replace(/-/g, "_");
  const params = pathParams(row.endpoint.path);
  const fields = (method.input ?? []).map((f) => f.name);
  const callee = `c.enc.${ns}.${row.name}`;

  let args;
  let callback;
  if (style === "positional") {
    for (const f of fields) {
      if (!params.includes(f)) {
        fail(
          `${method.name}: positional argument ${f} is not a path parameter of ${row.endpoint.path}`,
        );
      }
    }
    callback = `(${fields.join(", ")})`;
    args = params.map((p) => {
      if (!fields.includes(p)) fail(`${method.name}: path parameter ${p} has no argument`);
      return p;
    });
  } else {
    callback = fields.length || keyedOnWire || method.contractKey ? "(i)" : "()";
    args = params.map((p) => {
      if (!fields.includes(p)) fail(`${method.name}: path parameter ${p} is not an input field`);
      return `i.${p}`;
    });
    const body = [
      ...(keyedOnWire ? ["idempotencyKey"] : []),
      ...fields.filter((f) => !params.includes(f)),
    ];
    if (body.length) args.push(`{ ${body.map((b) => `${b}: i.${b}`).join(", ")} }`);
  }
  const call = `${callee}(${args.join(", ")})`;
  const asyncKw = method.unwrap || method.output === "void" ? "async " : "";
  const stem = `    impl: (c) => ${asyncKw}${callback}`;
  const head = `${stem} =>`;
  const lines = [
    `  ${method.name}: {`,
    `    service: ${JSON.stringify(row.service)},`,
    `    endpoint: ${JSON.stringify(`${row.endpoint.method} ${row.endpoint.path}`)},`,
  ];
  if (method.output === "void") {
    lines.push(`${stem} => {`, `      await ${call};`, "    },");
  } else {
    const inner = method.unwrap ? `(await ${call}).${method.unwrap}` : call;
    const expr = `wire(${inner})`;
    if (`${head} ${expr},`.length <= WIDTH) lines.push(`${head} ${expr},`);
    else if (`      ${expr},`.length <= WIDTH) lines.push(head, `      ${expr},`);
    else if (`        ${inner},`.length <= WIDTH) {
      lines.push(head, "      wire(", `        ${inner},`, "      ),");
    } else fail(`${method.name}: the route is too wide to write; keep it in a hand-written table`);
  }
  lines.push("  },");
  return lines;
}

function renderRoutes(table, rows) {
  const out = [
    header(table, "The route table of the part: which endpoint serves each contract method."),
    'import type { HttpRoutes } from "./routes";',
    "",
    "const wire = async <T>(p: unknown): Promise<T> => (await p) as T;",
    "",
    `export const ${table.routes.const}: HttpRoutes = {`,
  ];
  for (const method of table.methods) out.push(...routeEntry(method, rows.get(method.key)));
  out.push("};", "");
  return out.join("\n");
}

// ---- checking the table against the catalogue --------------------------------------------------

function checkTable(table, rows, idKinds, readSource) {
  const findings = [];
  const path = `${TABLES_DIR}/${table.domain}.json`;
  const add = (rule, message, fix, severity = "warn") =>
    findings.push(finding({ check: CHECK_ID, rule, severity, path, message, fix }));

  for (const decl of table.declarations) {
    if (decl.union && decl.valuesFrom) {
      const text = readSource(decl.valuesFrom.file);
      const found = text === null ? null : readStringList(text, decl.valuesFrom.const);
      if (found === null) {
        add(
          "union-source-unreadable",
          `${decl.union}: ${decl.valuesFrom.const} could not be read from ${decl.valuesFrom.file}.`,
          "Point valuesFrom at the exported list the service validates with.",
        );
      } else if (found.join("|") !== decl.values.join("|")) {
        add(
          "union-differs",
          `${decl.union} lists [${decl.values.join(", ")}] but ${decl.valuesFrom.file} has [${found.join(", ")}].`,
          "Change the table to match the service, or the other way round.",
        );
      }
    }
  }
  for (const method of table.methods) {
    const row = rows.get(method.key);
    const { keyedOnWire } = wireFacts(method, row);
    if (method.contractKey && !keyedOnWire) {
      add(
        "key-not-on-wire",
        `${method.name}: the contract takes an idempotency key but ${method.key} has none on the wire.`,
        "Keep it only while the callers send one; otherwise drop contractKey.",
        "info",
      );
    }
    if (method.wireOutput && row.output?.type && row.output.type !== method.wireOutput) {
      add(
        "output-differs",
        `${method.name}: the table says the wire answers ${method.wireOutput}, the catalogue says ${row.output.type}.`,
        "Update wireOutput after checking the contract type still fits.",
      );
    }
    const wireFields = new Set(inputFieldNames(row.input?.type));
    wireFields.delete("idempotencyKey");
    const mine = new Set((method.input ?? []).map((f) => f.name));
    for (const name of mine) {
      if (!wireFields.has(name)) {
        add(
          "input-not-on-wire",
          `${method.name}: input field ${name} is not in the catalogue input of ${method.key}.`,
          "Remove the field, or regenerate the catalogue if the endpoint gained it.",
        );
      }
    }
    for (const name of wireFields) {
      if (!mine.has(name)) {
        add(
          "input-missing",
          `${method.name}: the catalogue input of ${method.key} has field ${name} the contract leaves out.`,
          "Add the field to the table, or keep it out on purpose.",
        );
      }
    }
  }
  const types = [
    ...table.declarations.flatMap((d) => (d.fields ?? []).map((f) => f.type)),
    ...table.methods.flatMap((m) => (m.input ?? []).map((f) => f.type)),
  ];
  for (const type of types) {
    for (const m of type.matchAll(/\bId<"(\w+)">/g)) {
      if (!idKinds.has(m[1])) fail(`the table uses Id<"${m[1]}">, which is not in ${IDS_PATH}`);
    }
  }
  return findings;
}

function checkShape(table, rows) {
  for (const key of ["domain", "part", "routes", "declarations", "methods"]) {
    if (table[key] === undefined) fail(`the table has no "${key}"`);
  }
  const seen = new Set();
  for (const method of table.methods) {
    if (seen.has(method.name)) fail(`method ${method.name} is listed twice`);
    seen.add(method.name);
    if (!rows.has(method.key)) {
      fail(`${method.name}: the catalogue (${CATALOGUE_PATH}) has no row ${method.key}`);
    }
    if (!method.summary || !method.output) fail(`${method.name}: summary and output are required`);
  }
}

// ---- the whole build ---------------------------------------------------------------------------

/**
 * Build the files of one domain.
 * `inputs`: { catalogue, idsText, readSource(path) -> text | null }
 * Returns { files: [{ path, text }], findings }.
 */
export function build(table, inputs) {
  const rows = indexCatalogue(inputs.catalogue);
  checkShape(table, rows);
  const idKinds = readIdKinds(inputs.idsText);
  const findings = checkTable(table, rows, idKinds, inputs.readSource);
  return {
    files: [
      { path: table.part.path, text: renderPart(table, rows) },
      { path: table.routes.path, text: renderRoutes(table, rows) },
    ],
    findings,
  };
}

export function loadTable(repoRoot, domain) {
  const file = join(repoRoot, TABLES_DIR, `${domain}.json`);
  if (!existsSync(file)) fail(`no table for "${domain}": ${TABLES_DIR}/${domain}.json`);
  const table = JSON.parse(readFileSync(file, "utf8"));
  if (table.domain !== domain) fail(`${domain}.json says domain "${table.domain}"`);
  return table;
}

export function loadInputs(repoRoot) {
  const read = (rel) => readFileSync(join(repoRoot, rel), "utf8");
  return {
    catalogue: JSON.parse(read(CATALOGUE_PATH)),
    idsText: read(IDS_PATH),
    readSource: (rel) => (existsSync(join(repoRoot, rel)) ? read(rel) : null),
  };
}

export function domains(repoRoot) {
  const dir = join(repoRoot, TABLES_DIR);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .map((f) => f.slice(0, -5))
    .sort();
}

// ---- main --------------------------------------------------------------------------------------

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  const check = argv.includes("--check");
  const wanted = argv.includes("--all") ? domains(root) : argv.filter((a) => !a.startsWith("--"));
  if (wanted.length === 0) {
    console.error(`usage: node ${SELF} <domain> [--check|--report] | --all [--check]`);
    process.exit(2);
  }
  try {
    const inputs = loadInputs(root);
    const findings = [];
    const stale = [];
    for (const domain of wanted) {
      const result = build(loadTable(root, domain), inputs);
      findings.push(...result.findings);
      for (const file of result.files) {
        const target = join(root, file.path);
        const current = existsSync(target) ? readFileSync(target, "utf8") : "";
        if (current === file.text) continue;
        if (check) stale.push(file.path);
        else if (!argv.includes("--report")) {
          mkdirSync(dirname(target), { recursive: true });
          writeFileSync(target, file.text);
          console.log(`wrote ${file.path}`);
        }
      }
    }
    if (argv.includes("--report")) process.exit(report(findings, { argv }));
    if (findings.length) report(findings, { argv });
    if (stale.length) {
      console.error(`${stale.join(", ")} stale: run \`node ${SELF} ${wanted.join(" ")}\`.`);
      process.exit(1);
    }
    if (check) console.log(`contract parts up to date (${wanted.join(", ")})`);
  } catch (err) {
    if (!(err instanceof GenError)) throw err;
    console.error(`gen-contract-part: ${err.message}`);
    process.exit(1);
  }
}
