#!/usr/bin/env node
// The AI tool table (platform foundations, F18) -> services/insights/assistant/agent/tools/generated-table.ts
//
//   pnpm ai:tool-table            write it
//   pnpm ai:tool-table --check    fail if the committed file is stale
//   pnpm ai:tool-table --report   print the findings (never fails)
//
// The owner decided on 16 Nov 2026 ("yes to the AI approach"): the Assistant's hand-written tools
// stay, and the declaration becomes the one place that states what the AI layer needs. Generated
// tools stay OFF (flag `ai.tools.generated`, off in every environment) until the owner's privacy
// review. Today no catalogue row declares a tool, so the table is empty.
//
// Inputs, all committed files (no running Encore, no type checker, no secrets):
//   docs/api/actions.json                    rows with `tool.default === true` become tools
//   tests/e2e/api/inventory.json             the input fields and the response shape of each row
//   tools/scripts/data/ai-tools.json         per action key: description, output allow-list,
//                                            AI permission, audiences, hints (written by a person)
//   docs/privacy/field-classes.json          which field names are special or secret (F7)
//
// A row is emitted only when it passes every refusal rule. A refused row is reported as a finding
// (check id "ai-tool-table") and left out, so the table can never hold a tool the policy refuses:
//   - risk above L2, or no risk level (ADR 0054: `generatedToolAllowed` in @academorix/domain)
//   - the denylist: care/medical, care/safety, comms/messaging, anything about pickup, safeguarding,
//     medical or messages, and every row the catalogue marks `sensitive`
//   - its access rule lives in a guard helper (the row's `guards` list is not empty): the
//     permission list alone would read as an open read
//   - not a signed-in user endpoint, or a write (a write needs the approval card: hand-written)
//   - no declaration, an empty allow-list, an allow-list entry that is not a leaf of the response,
//     or one that names a field classed special or secret
// The same denylist lives in services/insights/assistant/agent/tools/generated.ts
// (`denyReason`); generated.test.ts proves the two agree on every row of the catalogue.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { finding, report } from "./lib/findings.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../..");

export const TABLE_PATH = "services/insights/assistant/agent/tools/generated-table.ts";
export const DECLARATIONS_PATH = "tools/scripts/data/ai-tools.json";
export const CHECK_ID = "ai-tool-table";
const SELF = "tools/scripts/gen-tool-table.mjs";

const byCodePoint = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// ---- the refusal rules (mirrored in generated.ts `denyReason`) ----------------------------------

/** Risk levels in order; the same scale as @academorix/domain `RISK_LEVELS`. */
export const RISK_LEVELS = ["L0", "L1", "L2", "L3", "L4"];

/** Whole services that hold special-category data or messages: no tool, whatever the endpoint. */
export const DENIED_SOURCE_PREFIXES = [
  "services/care/medical/",
  "services/care/safety/",
  "services/comms/messaging/",
];

/** Words that put an endpoint on the denylist wherever it lives (key or path). */
export const DENIED_WORDS = /pickup|safeguard|medical|messag/i;

/** The AI permission kinds a generated tool may carry today: reads only. */
export const GENERATED_KINDS = ["read"];

/**
 * Why a catalogue row may never be a generated tool, or null. Works on a catalogue row, or on the
 * flat shape `{ key, source, path, sensitive, risk, actors, write, guards }`.
 */
export function denyReason(row) {
  const flat = {
    key: row.key,
    source: row.source ?? "",
    path: row.path ?? row.endpoint?.path ?? "",
    sensitive: Boolean(row.sensitive),
    risk: row.risk ?? null,
    actors: row.actors ?? [],
    write: Boolean(row.write),
    guards: Array.isArray(row.guards) ? row.guards : [],
  };
  if (flat.risk === null) return "it has no risk level";
  if (!RISK_LEVELS.includes(flat.risk)) return `its risk level ${flat.risk} is unknown`;
  if (RISK_LEVELS.indexOf(flat.risk) > RISK_LEVELS.indexOf("L2"))
    return `its risk level is ${flat.risk}; generated tools stop at L2`;
  for (const prefix of DENIED_SOURCE_PREFIXES)
    if (flat.source.startsWith(prefix))
      return `it is in ${prefix.slice(0, -1)}, which holds special-category data or messages`;
  if (DENIED_WORDS.test(`${flat.key} ${flat.path}`))
    return "it is about pickup, safeguarding, medical records or messages";
  if (flat.sensitive) return "the catalogue marks it sensitive";
  if (flat.guards.length > 0)
    return `its access rule lives in a guard helper (${flat.guards.join(", ")}) that a generated tool cannot state`;
  if (flat.actors.length !== 1 || flat.actors[0] !== "user")
    return "it is not an endpoint for a signed-in user";
  if (flat.write) return "it is a write; writes need the approval card of a hand-written tool";
  return null;
}

// ---- reading the response shape ----------------------------------------------------------------

/**
 * Follow a dotted path through a response shape (arrays are stepped into transparently).
 * Returns { ok: true, leaf } with the shape the path ends on, or { ok: false, reason }.
 */
export function resolvePath(response, path) {
  let shape = response;
  for (const seg of String(path).split(".")) {
    while (shape && shape.type === "array" && shape.items) shape = shape.items;
    if (!shape || typeof shape !== "object" || !shape.properties || !(seg in shape.properties))
      return { ok: false, reason: `the response has no field ${seg}` };
    shape = shape.properties[seg];
  }
  while (shape && shape.type === "array" && shape.items) shape = shape.items;
  return { ok: true, leaf: shape };
}

/** A leaf is a plain value: not an object, and not a shape whose contents we cannot see. */
export function isLeafShape(shape) {
  if (!shape || typeof shape !== "object") return false;
  if (shape.truncated || shape.ref) return false;
  if (shape.type === "object" || shape.type === "any" || shape.type == null) return false;
  if (shape.properties) return false;
  return true;
}

/** The field names classed special or secret anywhere in the table (name -> [classes]). */
export function sensitiveNames(fieldClasses) {
  const out = new Map();
  for (const svc of Object.values(fieldClasses?.services ?? {})) {
    for (const ent of Object.values(svc?.entities ?? {})) {
      for (const [field, cls] of Object.entries(ent?.fields ?? {})) {
        if (cls !== "special" && cls !== "secret") continue;
        if (!out.has(field)) out.set(field, new Set());
        out.get(field).add(cls);
      }
    }
  }
  return out;
}

// ---- building the table ------------------------------------------------------------------------

const MODEL_FIELD_IN = new Set(["body", "query", "path"]);

/**
 * Pure. Returns { rows, findings } for a catalogue, the inventory, the declarations and the field
 * classes. `rows` are the emitted table rows, sorted by action key.
 */
export function buildTable({ catalogue, inventory, declarations, fieldClasses }) {
  const findings = [];
  const add = (rule, severity, message, fix = null) =>
    findings.push(finding({ check: CHECK_ID, rule, severity, path: TABLE_PATH, message, fix }));
  const decls = declarations?.tools ?? {};
  const sensitive = sensitiveNames(fieldClasses);
  const endpoints = new Map(
    (inventory?.endpoints ?? []).map((e) => [`${e.service}.${e.endpoint}`, e]),
  );
  const wanted = (catalogue?.actions ?? []).filter((a) => a.tool?.default === true);
  const rows = [];
  for (const a of wanted) {
    const refuse = (rule, message, fix) => add(rule, "error", `${a.key}: ${message}`, fix);
    const why = denyReason(a);
    if (why) {
      refuse("tool-refused", `declares a tool but ${why}.`, "Set the row's tool back to off.");
      continue;
    }
    const decl = decls[a.key];
    if (!decl) {
      refuse(
        "tool-undeclared",
        `declares a tool but has no entry in ${DECLARATIONS_PATH}.`,
        "Add a description, an output allow-list and an AI permission, or turn the tool off.",
      );
      continue;
    }
    const problems = [];
    if (typeof decl.description !== "string" || decl.description.trim().length < 20)
      problems.push("the description is missing or shorter than 20 characters");
    if (typeof decl.permission !== "string" || decl.permission === "")
      problems.push("the AI permission is missing");
    if (!Array.isArray(decl.audiences) || decl.audiences.length === 0)
      problems.push("no audience is named");
    if (!Array.isArray(decl.output) || decl.output.length === 0)
      problems.push("the output allow-list is empty");
    const ep = endpoints.get(`${a.service}.${a.name}`);
    if (!ep) problems.push("the endpoint is not in the API inventory");
    const output = [...new Set((decl.output ?? []).filter((x) => typeof x === "string"))].sort(
      byCodePoint,
    );
    if (ep)
      for (const entry of output) {
        const r = resolvePath(ep.response, entry);
        if (!r.ok) problems.push(`allow-list entry ${entry}: ${r.reason}`);
        else if (!isLeafShape(r.leaf))
          problems.push(`allow-list entry ${entry} names a whole object: list its fields`);
        const last = entry.split(".").pop();
        if (sensitive.has(last))
          problems.push(
            `allow-list entry ${entry} names a field classed ${[...sensitive.get(last)].sort(byCodePoint).join(" and ")}`,
          );
      }
    if (problems.length) {
      for (const p of problems)
        refuse("tool-declaration", p, `Fix the entry in ${DECLARATIONS_PATH}.`);
      continue;
    }
    rows.push({
      key: a.key,
      tool: a.tool.name,
      service: a.service,
      endpoint: a.name,
      method: a.endpoint.method,
      path: a.endpoint.path,
      description: decl.description.trim(),
      permission: [...a.permission].sort(byCodePoint),
      aiPermission: decl.permission,
      audiences: [...new Set(decl.audiences)].sort(byCodePoint),
      risk: a.risk,
      write: false,
      sensitive: false,
      actors: [...a.actors],
      guards: [...(a.guards ?? [])].sort(byCodePoint),
      source: a.source,
      input: ep.fields
        .filter((f) => MODEL_FIELD_IN.has(f.in))
        .map((f) => ({
          name: f.name,
          wireName: f.wireName,
          in: f.in,
          required: Boolean(f.required),
          schema: f.schema,
        })),
      output,
      ...(decl.hints && Object.keys(decl.hints).length ? { hints: decl.hints } : {}),
    });
  }
  rows.sort((x, y) => byCodePoint(x.key, y.key));
  const wantedKeys = new Set(wanted.map((a) => a.key));
  for (const key of Object.keys(decls).sort(byCodePoint))
    if (!wantedKeys.has(key))
      add(
        "declaration-without-tool",
        "warn",
        `${DECLARATIONS_PATH} declares ${key}, but no catalogue row has that key with a tool turned on.`,
        "Remove the entry, or turn the row's tool on in the catalogue.",
      );
  return { rows, findings };
}

// ---- writing the file ---------------------------------------------------------------------------

const constName = (tool) => `ALLOW_FIELDS_${tool.toUpperCase().replace(/[^A-Z0-9]+/g, "_")}`;

const HEADER = [
  `// Generated by ${SELF} - do not edit. \`pnpm ai:tool-table\` rewrites it.`,
  "// The AI tool table (platform foundations F18): one row per catalogue action that declares an AI",
  "// tool (`tool.default: true` in docs/api/actions.json) and passes every refusal rule. Empty today.",
  "// Nothing reads it while the flag `ai.tools.generated` is off (off in every environment).",
  "// Each tool's output allow-list is a module-level list named ALLOW_FIELDS_*, so the field-classes",
  "// check (tools/scripts/field-classes.mjs) reads it and fails on a special or secret field.",
];

/** The file text for a list of rows. */
export function render(rows) {
  const lines = [...HEADER, 'import type { GeneratedToolRow } from "./generated";', ""];
  for (const r of rows)
    lines.push(`const ${constName(r.tool)}: readonly string[] = ${JSON.stringify(r.output)};`);
  if (rows.length) lines.push("");
  if (!rows.length) {
    lines.push("export const GENERATED_TOOL_TABLE: readonly GeneratedToolRow[] = [];", "");
    return lines.join("\n");
  }
  lines.push("export const GENERATED_TOOL_TABLE: readonly GeneratedToolRow[] = [");
  for (const r of rows) {
    const token = `__${constName(r.tool)}__`;
    const text = JSON.stringify({ ...r, output: token }, null, 2)
      .replace(`"${token}"`, constName(r.tool))
      .split("\n")
      .map((l) => `  ${l}`)
      .join("\n");
    lines.push(`${text},`);
  }
  lines.push("];", "");
  return lines.join("\n");
}

// ---- command line -------------------------------------------------------------------------------

function readJson(path, fallback) {
  if (!existsSync(path)) return fallback;
  return JSON.parse(readFileSync(path, "utf8"));
}

export function buildFromDisk(repoRoot = root) {
  const { rows, findings } = buildTable({
    catalogue: readJson(join(repoRoot, "docs/api/actions.json"), { actions: [] }),
    inventory: readJson(join(repoRoot, "tests/e2e/api/inventory.json"), { endpoints: [] }),
    declarations: readJson(join(repoRoot, DECLARATIONS_PATH), { tools: {} }),
    fieldClasses: readJson(join(repoRoot, "docs/privacy/field-classes.json"), { services: {} }),
  });
  return { rows, findings, text: render(rows) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  const target = join(root, TABLE_PATH);
  const { rows, findings, text } = buildFromDisk();
  if (argv.includes("--report")) {
    console.log(`${rows.length} generated tool${rows.length === 1 ? "" : "s"}`);
    process.exit(report(findings, { argv }));
  } else if (argv.includes("--check")) {
    const cur = existsSync(target) ? readFileSync(target, "utf8") : "";
    if (cur !== text) {
      console.error(`${TABLE_PATH} is stale: run \`pnpm ai:tool-table\`.`);
      process.exit(1);
    }
    console.log(`AI tool table up to date (${rows.length} tools)`);
  } else {
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, text);
    console.log(`wrote ${TABLE_PATH}: ${rows.length} tools`);
    for (const f of findings) console.warn(`${f.severity} ${f.rule}: ${f.message}`);
  }
}
