// Academorix file contract:
// Purpose: `academorix gen contributions` (ADR 0084 wave 0, ACA-2961): scan every module's contribution declarations (one `define*` call per file, literals only) and the `ai` blocks on service declarations, refuse what section 6 refuses, and build the per-unit outputs, the aggregate registries, the data-class owner map, the locale catalogue index and loaders, the flag manifest, the old -> new key map and the server's typed registry for GET /me/config.
// Boundary: reads TypeScript and JSON as text and never runs a declaration; returns the outputs as { path: text } and writes nothing itself (the command writes or compares). No product moves here: wave 0 is the mechanism.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/adr/0084-module-contribution-points.md (sections 2, 3, 4, 6, 10 and 11)
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join, posix } from "node:path";
import { loadTypeScript } from "../../api/functions/handler-facts.function.mjs";
import {
  listUnits,
  makeLocator,
  makePlacer,
  readPlacement,
  trackedFiles,
} from "../../structure/functions/product-map.function.mjs";

// ---- kinds ------------------------------------------------------------------------------------

/**
 * Every kind in registry order: the same list, in the same order, as `CONTRIBUTION_KINDS` in
 * packages/academorix/api/src/core/contributions.ts (a test compares the two).
 */
export const REGISTRY_KINDS = [
  "settings_page",
  "route",
  "record_extension",
  "menu",
  "command",
  "report",
  "widget",
  "search",
  "requirement",
  "setup_step",
  "notification",
  "template",
  "connector",
  "ai_tool",
  "locale_namespace",
  "read_model",
  "permission",
  "flag",
  "module_flag",
  "cron",
  "topic",
  "event",
  "analytics_event",
  "meter",
  "monitor",
];

/** The kinds the server filters for GET /me/config (`VISIBLE_CONTRIBUTION_KINDS` in the api package). */
export const VISIBLE_KINDS = [
  "settings_page",
  "route",
  "record_extension",
  "menu",
  "command",
  "report",
  "widget",
  "search",
  "requirement",
  "setup_step",
  "connector",
  "ai_tool",
];

/** One declaration file per contribution: its file suffix (.ts or .tsx) and its `define*` call. */
export const DECLARATION_KINDS = [
  { kind: "settings_page", suffix: ".settings-page", define: "defineSettingsPage" },
  { kind: "route", suffix: ".route", define: "defineRoute" },
  { kind: "record_extension", suffix: ".record-extension", define: "defineRecordExtension" },
  { kind: "menu", suffix: ".menu", define: "defineMenu" },
  { kind: "command", suffix: ".command", define: "defineContributedCommand" },
  { kind: "report", suffix: ".report", define: "defineReport" },
  { kind: "widget", suffix: ".widget", define: "defineWidget" },
  { kind: "search", suffix: ".search", define: "defineSearchProvider" },
  { kind: "requirement", suffix: ".requirement", define: "defineRequirement" },
  { kind: "setup_step", suffix: ".setup-step", define: "defineSetupStep" },
  { kind: "notification", suffix: ".notification", define: "defineNotificationKind" },
  { kind: "template", suffix: ".template", define: "defineTemplate" },
  { kind: "connector", suffix: ".connector", define: "defineConnector" },
  { kind: "locale_namespace", suffix: ".locale", define: "defineLocaleNamespace" },
  { kind: "read_model", suffix: ".read-model", define: "defineReadModel" },
  { kind: "permission", suffix: ".permission", define: "defineModulePermission" },
  { kind: "flag", suffix: ".flag", define: "defineModuleFeatureFlag" },
  { kind: "module_flag", suffix: ".module-flag", define: "defineModuleFlagItem" },
  { kind: "cron", suffix: ".cron", define: "defineModuleCron" },
  { kind: "topic", suffix: ".topic", define: "defineModuleTopic" },
  { kind: "event", suffix: ".event", define: "defineModuleEvent" },
  { kind: "analytics_event", suffix: ".analytics-event", define: "defineModuleAnalyticsEvent" },
  { kind: "meter", suffix: ".meter", define: "defineModuleMeter" },
  { kind: "monitor", suffix: ".monitor", define: "defineModuleMonitor" },
];

/** ADR 0084 section 11: the product waves, their HIGH flag (children's data) or none. */
export const WAVES = [
  { wave: 1, products: ["platform", "id"], high: true },
  { wave: 2, products: ["academorix"], high: true },
  { wave: 3, products: ["pay"], high: true },
  { wave: 4, products: ["care"], high: true },
  { wave: 5, products: ["venue", "planner"], high: false },
  { wave: 6, products: ["vision"], high: true },
  { wave: 7, products: ["studio"], high: true },
  { wave: 8, products: ["competitions"], high: true },
  { wave: 9, products: ["shop"], high: false },
  { wave: 10, products: ["sites"], high: false },
  { wave: 11, products: ["desk", "showcase", "community", "workforce"], high: true },
  { wave: 12, products: ["oversight"], high: false },
];

export const ASSISTANT_CHANNELS = [
  "in_app",
  "widget",
  "mcp",
  "whatsapp",
  "telegram",
  "apple",
  "email",
];
export const MINORS_GUARDED_CHANNELS = ["mcp", "whatsapp", "telegram", "apple"];
export const LOCALE_SURFACES = [
  "console",
  "mobile",
  "ops",
  "oversight",
  "desktop",
  "sites",
  "web",
  "docs",
  "emails",
  "pdf",
  "push",
  "assistant",
  "server",
  "edge",
];

// ---- paths ------------------------------------------------------------------------------------

export const REGISTRIES_DIR = ".generated/registries";
export const DATA_CLASSES_PATH = `${REGISTRIES_DIR}/data-classes.json`;
export const LOCALE_INDEX_PATH = `${REGISTRIES_DIR}/locale-namespaces.json`;
export const LOCALE_LOADERS_PATH = `${REGISTRIES_DIR}/locale-loaders.json`;
export const FLAG_MANIFEST_PATH = ".generated/contribution-flag-manifest.json";
export const KEY_MAP_PATH = ".generated/contribution-key-map.json";
export const PARITY_PATH = ".generated/contribution-parity.json";
export const KEY_OWNERSHIP_PATH = ".generated/locale-key-ownership.json";
export const SERVER_REGISTRY_PATH =
  "services/platform/config/src/modules/bootstrap/generated/contributions.registry.ts";
export const FIELD_CLASSES_PATH = "apps/academorix/docs/src/internal/privacy/field-classes.json";
export const SAFETY_LINES_PATH =
  "services/academorix/assistant/src/modules/ai_consent/functions/security/safety-lines.ts";
export const UNIT_OUTPUT = ".generated/contributions.json";

const NOTE = "Generated by `pnpm academorix gen contributions` (ADR 0084): do not edit.";
const TEST = /(\.|\/)(test|spec|int|contract|e2e)\.[a-z]+$|(^|\/)(__tests__|test|tests|e2e)\//;
const GENERATED = /(^|\/)(generated|\.generated|encore\.gen)\//;
const KEY_RE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){2,}$/;
const TOOL_NAME_RE = /^[a-z][a-z0-9_]*$/;
const byCodePoint = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const sortedBy = (list, key) => [...list].sort((a, b) => byCodePoint(key(a), key(b)));

export const json = (value) => `${JSON.stringify(value, null, 2)}\n`;
export const sha256 = (text) => `sha256:${createHash("sha256").update(text).digest("hex")}`;

// ---- reading literals, never running them -------------------------------------------------------

export class LiteralError extends Error {}

/**
 * The value of a literal expression: strings, numbers, booleans, null, arrays and objects of them
 * (`as const` and `satisfies` are looked through). Anything else (a variable, a call, a spread, a
 * template with a substitution, a computed key) throws LiteralError: gen reads the text and never
 * runs it (ADR 0084 section 2).
 */
export function literalOf(ts, node) {
  const line = () => {
    try {
      return node.getSourceFile().getLineAndCharacterOfPosition(node.getStart()).line + 1;
    } catch {
      return null;
    }
  };
  if (
    ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    (ts.isSatisfiesExpression && ts.isSatisfiesExpression(node))
  )
    return literalOf(ts, node.expression);
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  if (ts.isNumericLiteral(node)) return Number(node.text);
  if (
    ts.isPrefixUnaryExpression(node) &&
    node.operator === ts.SyntaxKind.MinusToken &&
    ts.isNumericLiteral(node.operand)
  )
    return -Number(node.operand.text);
  if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
  if (node.kind === ts.SyntaxKind.FalseKeyword) return false;
  if (node.kind === ts.SyntaxKind.NullKeyword) return null;
  if (ts.isArrayLiteralExpression(node)) return node.elements.map((e) => literalOf(ts, e));
  if (ts.isObjectLiteralExpression(node)) {
    const out = {};
    for (const p of node.properties) {
      if (!ts.isPropertyAssignment(p))
        throw new LiteralError(
          `line ${line()}: only plain properties (no shorthand, spread or method)`,
        );
      const n = p.name;
      const key =
        ts.isIdentifier(n) || ts.isStringLiteral(n) || ts.isNumericLiteral(n) ? n.text : null;
      if (key === null) throw new LiteralError(`line ${line()}: a computed key`);
      out[key] = literalOf(ts, p.initializer);
    }
    return out;
  }
  throw new LiteralError(`line ${line()}: ${ts.SyntaxKind[node.kind]} is not a literal`);
}

const parse = (ts, path, text) =>
  ts.createSourceFile(
    path,
    text,
    ts.ScriptTarget.Latest,
    true,
    path.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );

function visit(ts, node, fn) {
  fn(node);
  ts.forEachChild(node, (c) => visit(ts, c, fn));
}

const calleeName = (ts, expr) =>
  ts.isIdentifier(expr) ? expr.text : ts.isPropertyAccessExpression(expr) ? expr.name.text : null;

const lineOf = (sf, node) => sf.getLineAndCharacterOfPosition(node.getStart()).line + 1;

/** `define*` calls of one declaration file: [{ value | error, line }]. */
export function declarationsIn(ts, path, text, define) {
  const sf = parse(ts, path, text);
  const out = [];
  visit(ts, sf, (n) => {
    if (!ts.isCallExpression(n) || calleeName(ts, n.expression) !== define) return;
    const line = lineOf(sf, n);
    if (n.arguments.length !== 1) {
      out.push({ line, error: `${define} takes one literal object` });
      return;
    }
    try {
      out.push({ line, value: literalOf(ts, n.arguments[0]) });
    } catch (e) {
      out.push({ line, error: e instanceof LiteralError ? e.message : String(e) });
    }
  });
  return out;
}

const propOf = (ts, obj, name) =>
  obj.properties.find(
    (p) =>
      ts.isPropertyAssignment(p) &&
      (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)) &&
      p.name.text === name,
  );

/**
 * The `ai` blocks of one service declaration: an entry `{ kind, name, permission, handler: { file },
 * meta: { ai: {...} } }` gives [{ action, permission, handlerFile, meta, value | error, line }].
 */
export function aiBlocksIn(ts, path, text) {
  const sf = parse(ts, path, text);
  const out = [];
  visit(ts, sf, (n) => {
    if (!ts.isObjectLiteralExpression(n)) return;
    const meta = propOf(ts, n, "meta");
    if (!meta || !ts.isObjectLiteralExpression(meta.initializer)) return;
    const ai = propOf(ts, meta.initializer, "ai");
    if (!ai) return;
    const str = (name) => {
      const p = propOf(ts, n, name);
      return p && ts.isStringLiteral(p.initializer) ? p.initializer.text : null;
    };
    const handler = propOf(ts, n, "handler");
    let handlerFile = null;
    if (handler && ts.isObjectLiteralExpression(handler.initializer)) {
      const f = propOf(ts, handler.initializer, "file");
      if (f && ts.isStringLiteral(f.initializer)) handlerFile = f.initializer.text;
    }
    let metaValue = {};
    try {
      metaValue = literalOf(ts, meta.initializer);
    } catch {
      metaValue = {};
    }
    const base = {
      line: lineOf(sf, ai),
      action: str("name"),
      permission: str("permission"),
      handlerFile,
      meta: metaValue,
    };
    try {
      out.push({ ...base, value: literalOf(ts, ai.initializer) });
    } catch (e) {
      out.push({ ...base, error: e instanceof LiteralError ? e.message : String(e) });
    }
  });
  return out;
}

// ---- owners -------------------------------------------------------------------------------------

/** The code module of a path: the folder under `src/modules/`, or null. */
export function moduleOf(path) {
  const m = /(?:^|\/)src\/modules\/([^/]+)\//.exec(path);
  return m ? m[1] : null;
}

/** camelCase or kebab-case to snake_case. */
export const snake = (s) =>
  String(s)
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/[-\s]+/g, "_")
    .toLowerCase();

// ---- the never-tool lists (read from the assistant's own file; this file keeps no second list) ---

/** `NEVER_TOOL_SERVICES` and `NEVER_PATTERNS` of safety-lines.ts, read as text. */
export function readNeverLines(ts, root) {
  const abs = join(root, SAFETY_LINES_PATH);
  if (!existsSync(abs)) return { services: [], patterns: [], found: false };
  const sf = parse(ts, SAFETY_LINES_PATH, readFileSync(abs, "utf8"));
  const services = [];
  const patterns = [];
  visit(ts, sf, (n) => {
    if (!ts.isVariableDeclaration(n) || !ts.isIdentifier(n.name) || !n.initializer) return;
    if (n.name.text === "NEVER_TOOL_SERVICES" && ts.isArrayLiteralExpression(n.initializer))
      for (const e of n.initializer.elements) if (ts.isStringLiteral(e)) services.push(e.text);
    if (n.name.text === "NEVER_PATTERNS" && ts.isArrayLiteralExpression(n.initializer))
      for (const e of n.initializer.elements) {
        if (!ts.isObjectLiteralExpression(e)) continue;
        const r = propOf(ts, e, "refusal");
        const re = propOf(ts, e, "re");
        if (!r || !re || !ts.isRegularExpressionLiteral(re.initializer)) continue;
        const src = re.initializer.text;
        const end = src.lastIndexOf("/");
        patterns.push({
          refusal: ts.isStringLiteral(r.initializer) ? r.initializer.text : "never",
          re: new RegExp(src.slice(1, end), src.slice(end + 1)),
        });
      }
  });
  return { services, patterns, found: true };
}

// ---- the data-class owner map (section 3) ---------------------------------------------------

const CLASS_RANK = ["public", "internal", "personal", "special", "secret"];

/**
 * `.generated/registries/data-classes.json`: every classed entity of field-classes.json, keyed
 * `<service>.<Entity>`, with its owning product, unit and module. The module is the
 * `src/modules/<m>/` folder whose code names the entity's table or row type most;
 * a table rule of the placement table moves one table to another product.
 */
export function buildDataClasses(root, files, placement) {
  const abs = join(root, FIELD_CLASSES_PATH);
  if (!existsSync(abs)) return { version: 1, note: NOTE, entries: {}, unclassed: [] };
  const fc = JSON.parse(readFileSync(abs, "utf8"));
  const placer = makePlacer(placement);
  const tableRules = (placement?.tableRules ?? []).map((r) => ({ ...r, re: new RegExp(r.match) }));
  const entries = {};
  const unclassed = [];
  for (const service of Object.keys(fc.services ?? {}).sort(byCodePoint)) {
    const s = fc.services[service];
    const unit = `services/${service}`;
    const product = placer.ofUnit(unit).product;
    if (!s.entities || typeof s.entities !== "object") {
      unclassed.push({ service, unit, product, entities: s.entities ?? 0, fields: s.fields ?? 0 });
      continue;
    }
    const moduleTexts = files
      .filter((f) => f.startsWith(`${unit}/src/modules/`) && /\.tsx?$/.test(f) && !TEST.test(f))
      .map((f) => ({ module: moduleOf(f), text: readFileSync(join(root, f), "utf8") }));
    for (const entity of Object.keys(s.entities).sort(byCodePoint)) {
      const e = s.entities[entity];
      const table = e.table ?? null;
      let module = null;
      if (table) {
        // SQL names the table; the typed repositories name the entity's row type
        const re = new RegExp(`\\b(?:${table}|${entity})\\b`, "g");
        const counts = new Map();
        for (const { module: m, text } of moduleTexts) {
          const n = (text.match(re) ?? []).length;
          if (n) counts.set(m, (counts.get(m) ?? 0) + n);
        }
        let best = 0;
        for (const [m, n] of [...counts].sort((a, b) => byCodePoint(a[0], b[0])))
          if (n > best) [module, best] = [m, n];
      }
      const rule = table ? tableRules.find((r) => r.unit === unit && r.re.test(table)) : null;
      const fields = e.fields ?? {};
      const highest = Object.values(fields).reduce(
        (top, c) => (CLASS_RANK.indexOf(c) > CLASS_RANK.indexOf(top) ? c : top),
        "public",
      );
      entries[`${service}.${entity}`] = {
        service,
        entity,
        table,
        product: rule?.product ?? product,
        unit,
        module,
        highest,
        fields,
      };
    }
  }
  return { version: 1, note: NOTE, classes: CLASS_RANK, entries, unclassed };
}

/** The class of `<service>.<Entity>.<field>`, or null when the data-class map has no such field. */
export function fieldClassOf(dataClasses, ref) {
  const at = ref.lastIndexOf(".");
  if (at < 0) return null;
  const entry = dataClasses.entries[ref.slice(0, at)];
  return entry?.fields?.[ref.slice(at + 1)] ?? null;
}

// ---- catalogues (section 10) ----------------------------------------------------------------

/** The leaves of a catalogue: { "a.b.c": "message" }. */
export function flattenCatalogue(value, prefix = "", out = {}) {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    for (const k of Object.keys(value))
      flattenCatalogue(value[k], prefix ? `${prefix}.${k}` : k, out);
  } else out[prefix] = value;
  return out;
}

/** The ICU argument names of a message (`{name}`, `{count, plural, ...}`). */
export function icuArgs(message) {
  if (typeof message !== "string") return [];
  return [...new Set([...message.matchAll(/\{\s*([A-Za-z_]\w*)\s*[,}]/g)].map((m) => m[1]))].sort();
}

const LANG_NS = /^(.+)\/assets\/lang\/([A-Za-z-]+)\/([\w.-]+)\.json$/;
const LANG_FLAT = /^(.+)\/assets\/lang\/([A-Za-z]{2,3}(?:-[A-Za-z0-9]+)?)\.json$/;

/** The `assets/lang` files: namespace files and flat catalogues. */
export function langFiles(files) {
  const namespaces = [];
  const flat = [];
  for (const f of files) {
    let m = LANG_NS.exec(f);
    if (m) {
      namespaces.push({ path: f, base: m[1], locale: m[2], id: m[3] });
      continue;
    }
    m = LANG_FLAT.exec(f);
    if (m) flat.push({ path: f, base: m[1], locale: m[2] });
  }
  return { namespaces, flat };
}

const readJson = (root, path) => JSON.parse(readFileSync(join(root, path), "utf8"));

// ---- the scan ---------------------------------------------------------------------------------

/**
 * Scan the tree. Returns { contributions, aiTools, refusals, units }. A refusal makes gen fail
 * (exit 1) and names the file and line.
 */
export function scanContributions(
  root,
  { files = trackedFiles(root), ts = loadTypeScript(root) } = {},
) {
  const units = listUnits(root, files);
  const locate = makeLocator(units);
  const placement = readPlacement(root);
  const placer = makePlacer(placement);
  const unitName = new Map(units.map((u) => [u.id, u.name]));
  const refusals = [];
  const refuse = (path, line, rule, message) => refusals.push({ path, line, rule, message });
  const contributions = [];
  const candidates = files.filter(
    (f) => /\.tsx?$/.test(f) && !TEST.test(f) && !GENERATED.test(f) && !f.endsWith(".d.ts"),
  );

  for (const spec of DECLARATION_KINDS) {
    const tail = new RegExp(`${spec.suffix.replace(/[.]/g, "\\.")}\\.tsx?$`);
    for (const path of candidates.filter((f) => tail.test(f))) {
      const text = readFileSync(join(root, path), "utf8");
      if (!text.includes(spec.define)) continue;
      for (const d of declarationsIn(ts, path, text, spec.define)) {
        if (d.error) {
          refuse(path, d.line, "literal", d.error);
          continue;
        }
        const unit = locate(path);
        const product = unit ? placer.ofFile(unit, path).product : null;
        const module = moduleOf(path);
        contributions.push({
          kind: spec.kind,
          key: spec.kind === "locale_namespace" ? (d.value.id ?? null) : (d.value.key ?? null),
          product,
          unit,
          module,
          source: path,
          line: d.line,
          declaration: d.value,
        });
      }
    }
  }

  const aiTools = [];
  for (const path of candidates.filter(
    (f) => f.startsWith("services/") && f.endsWith(".declaration.ts"),
  )) {
    const text = readFileSync(join(root, path), "utf8");
    if (!/\bai\s*:/.test(text)) continue;
    for (const b of aiBlocksIn(ts, path, text)) {
      if (b.error) {
        refuse(path, b.line, "literal", b.error);
        continue;
      }
      const unit = locate(path);
      const handlerPath = b.handlerFile
        ? posix.join(posix.dirname(path), `${b.handlerFile}.ts`)
        : path;
      const product = unit ? placer.ofFile(unit, handlerPath).product : null;
      const module = moduleOf(handlerPath);
      aiTools.push({
        kind: "ai_tool",
        key: product && module && b.action ? `${product}.${module}.${snake(b.action)}` : null,
        product,
        unit,
        module,
        service: unit ? unitName.get(unit) : null,
        action: b.action,
        permission: b.permission,
        meta: b.meta,
        source: path,
        line: b.line,
        declaration: b.value,
      });
    }
  }
  return { contributions, aiTools, refusals, units, placement };
}

// ---- refusals (sections 3, 4.1, 6 and 10) ---------------------------------------------------

/** The refusals of gen over a scan: [{ path, line, rule, message }]. */
export function validate(scan, { dataClasses, neverLines, root }) {
  const out = [...scan.refusals];
  const refuse = (c, rule, message) => out.push({ path: c.source, line: c.line, rule, message });
  const seen = new Map();
  for (const c of scan.contributions) {
    if (!c.unit || !c.product || !c.module) {
      refuse(
        c,
        "unowned",
        `no owning unit, product or src/modules/<m>/ folder for ${c.kind} ${c.key ?? "(no key)"}`,
      );
      continue;
    }
    if (c.kind === "locale_namespace") {
      const d = c.declaration;
      if (typeof d.id !== "string" || !/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)?$/.test(d.id))
        refuse(
          c,
          "key",
          `a namespace id is <module> or <module>.<part> in snake case (got ${JSON.stringify(d.id)})`,
        );
      else if (d.id.split(".")[0] !== c.module)
        refuse(c, "key", `namespace ${d.id} must start with its module ${c.module}`);
      for (const s of d.surfaces ?? [])
        if (!LOCALE_SURFACES.includes(s)) refuse(c, "value", `unknown surface ${s}`);
      if (!["module", "public"].includes(d.visibility))
        refuse(c, "value", "visibility is module or public");
      if (!existsSync(join(root, c.unit, "assets/lang/en", `${d.id}.json`)))
        refuse(
          c,
          "locale-english",
          `${c.unit}/assets/lang/en/${d.id}.json is missing (English is required)`,
        );
    } else if (typeof c.key !== "string" || !KEY_RE.test(c.key)) {
      refuse(
        c,
        "key",
        `key ${JSON.stringify(c.key)} is not dotted snake case <product>.<module>.<name>`,
      );
    } else if (!c.key.startsWith(`${c.product}.${c.module}.`)) {
      refuse(c, "key", `key ${c.key} must start with its owner ${c.product}.${c.module}.`);
    }
    const id = `${c.kind}:${c.kind === "locale_namespace" ? `${c.product}.${c.key}` : c.key}`;
    if (seen.has(id)) refuse(c, "duplicate", `${id} is also declared in ${seen.get(id)}`);
    else seen.set(id, c.source);
    if (c.kind === "template") {
      for (const v of c.declaration.variables ?? []) {
        const cls = fieldClassOf(dataClasses, v.from ?? "");
        if (cls === null)
          refuse(c, "template-variable", `variable ${v.name}: ${v.from} is not a classed field`);
        else if (cls === "special" || cls === "secret")
          refuse(c, "template-variable-line", `variable ${v.name}: ${v.from} is classed ${cls}`);
      }
    }
  }
  for (const t of scan.aiTools) out.push(...aiRefusals(t, { dataClasses, neverLines, seen }));
  return out.sort((a, b) => byCodePoint(`${a.path}:${a.line}`, `${b.path}:${b.line}`));
}

/** What gen refuses on one `ai` block (section 4.1 and the never-tool lists of section 6). */
export function aiRefusals(t, { dataClasses, neverLines, seen = new Map() }) {
  const out = [];
  const refuse = (rule, message) => out.push({ path: t.source, line: t.line, rule, message });
  const d = t.declaration ?? {};
  if (!t.unit || !t.product || !t.module || !t.action) {
    refuse("unowned", "an ai block needs its action's name and a handler in src/modules/<m>/");
    return out;
  }
  if (typeof d.name !== "string" || !TOOL_NAME_RE.test(d.name))
    refuse("key", "name is lower snake case");
  const id = `ai_tool:${d.name}`;
  if (seen.has(id)) refuse("duplicate", `tool name ${d.name} is also declared in ${seen.get(id)}`);
  else seen.set(id, t.source);
  if (typeof d.description !== "string" || !d.description)
    refuse("value", "description is one English sentence");
  if (!["read", "draft", "approved_act"].includes(d.kind))
    refuse("value", "kind is read, draft or approved_act");
  if (d.default !== false) refuse("default", "default is always false");
  if (d.risk === "L3" || d.risk === "L4") refuse("ai-never-line", `risk ${d.risk} is never a tool`);
  else if (!["L0", "L1", "L2"].includes(d.risk)) refuse("value", "risk is L0, L1 or L2");
  if (d.kind === "read" && d.approval !== "none") refuse("value", "a read takes approval none");
  if (d.kind !== "read" && !["card", "card_step_up"].includes(d.approval))
    refuse("value", "a write takes approval card or card_step_up");
  if (d.personal === "special") refuse("ai-never-line", "personal special is never a tool");
  else if (!["none", "pii"].includes(d.personal)) refuse("value", "personal is none or pii");
  if ((d.personal === "pii" || d.minors === true) && !(d.dpia && d.dpia.piiRow && d.dpia.note))
    refuse("ai-dpia", "a pii or minors block needs dpia { piiRow, note }");
  for (const c of d.channels ?? []) {
    if (!ASSISTANT_CHANNELS.includes(c)) refuse("value", `unknown channel ${c}`);
    if (
      d.minors === true &&
      MINORS_GUARDED_CHANNELS.includes(c) &&
      !String(d.dpia?.note ?? "").includes(c)
    )
      refuse("ai-dpia", `a minors block on ${c} needs a dpia note that names ${c}`);
  }
  if (!["hand", "generated-pre-0084", "declared"].includes(d.origin))
    refuse("value", "origin is hand, generated-pre-0084 or declared");
  if (d.origin === "declared" && !d.flag)
    refuse("value", "a declared tool needs its own feature flag");
  if (typeof d.eval !== "string" || !d.eval) refuse("value", "eval names its eval case");
  for (const cls of d.dataClasses ?? [])
    if (!dataClasses.entries[cls])
      refuse("data-class", `data class ${cls} is not in data-classes.json`);
  if (t.meta?.sensitive === true) refuse("ai-never-line", "a sensitive action is never a tool");
  if (neverLines.services.includes(t.service))
    refuse("ai-never-line", `service ${t.service} is on NEVER_TOOL_SERVICES`);
  const words = `${t.key} ${d.name ?? ""} ${t.action}`;
  for (const p of neverLines.patterns)
    if (p.re.test(words)) refuse("ai-never-line", `matches the never line ${p.refusal}`);
  return out;
}

// ---- entries -------------------------------------------------------------------------------

/** The gate of a declaration (section 5): permission, module flag, feature flag. */
const gateOf = (d) => ({
  permission: d.permission ?? null,
  module: d.module ?? null,
  flag: d.flag ?? null,
});

/** One aggregate registry entry. */
export function registryEntry(c) {
  return {
    key: c.key,
    kind: c.kind,
    product: c.product,
    unit: c.unit,
    ownerModule: c.module,
    source: c.source,
    ...(c.kind === "locale_namespace" || c.kind === "read_model" ? {} : gateOf(c.declaration)),
    declaration: c.declaration,
  };
}

/** One assistant registry entry (section 4.4), flags from its origin (section 4.6). */
export function aiEntry(t) {
  const d = t.declaration;
  const flags =
    d.origin === "generated-pre-0084"
      ? ["ai.tools.generated", "ai.tools.generated.on"]
      : d.origin === "declared"
        ? [d.flag]
        : [];
  const entry = {
    key: t.key,
    name: d.name,
    product: t.product,
    unit: t.unit,
    module: t.module,
    action: `${t.service}.${t.action}`,
    kind: d.kind,
    description: d.description,
    input: { schema: t.meta?.input ?? null },
    output: d.output ?? { allow: [], view: null },
    permission: t.permission,
    permissions: t.permission ? [t.permission] : [],
    risk: d.risk,
    approval: d.approval,
    dataClasses: [...(d.dataClasses ?? [])].sort(),
    personal: d.personal,
    minors: d.minors === true,
    consent: d.consent ?? null,
    dpia: d.dpia ?? null,
    channels: [...(d.channels ?? [])],
    audience: [...(d.audience ?? [])],
    entitlement: { app: t.meta?.app ?? null, module: t.meta?.module ?? null, flag: d.flag ?? null },
    origin: d.origin,
    flags,
    eval: d.eval,
  };
  return { ...entry, hash: sha256(JSON.stringify(entry)) };
}

// ---- outputs -------------------------------------------------------------------------------

/** The catalogue index, the loaders and the locale part of the key map (section 10.2). */
export function buildLocale(root, files, scan, placer, locate) {
  const declared = scan.contributions.filter((c) => c.kind === "locale_namespace" && c.unit);
  const { namespaces, flat } = langFiles(files);
  const byNs = new Map();
  for (const n of namespaces) {
    const k = `${n.base}::${n.id}`;
    if (!byNs.has(k)) byNs.set(k, []);
    byNs.get(k).push(n);
  }
  const index = [];
  const keyMap = [];
  const declaredKeys = new Set();
  for (const c of sortedBy(declared, (c) => `${c.product}.${c.key}`)) {
    const d = c.declaration;
    const filesOf = byNs.get(`${c.unit}::${d.id}`) ?? [];
    declaredKeys.add(`${c.unit}::${d.id}`);
    const locales = {};
    let english = null;
    for (const f of sortedBy(filesOf, (f) => f.locale)) {
      const text = readFileSync(join(root, f.path), "utf8");
      const entries = flattenCatalogue(JSON.parse(text));
      if (f.locale === "en") english = entries;
      locales[f.locale] = {
        path: f.path,
        entries: Object.keys(entries).length,
        hash: sha256(text),
        _e: entries,
      };
    }
    for (const [loc, info] of Object.entries(locales)) {
      const en = english ?? {};
      const total = Object.keys(en).length;
      const have = Object.keys(info._e).filter((k) => k in en).length;
      info.coverage = total ? Math.round((have / total) * 10000) / 10000 : loc === "en" ? 1 : 0;
      delete info._e;
    }
    if (d.movedFrom && english)
      for (const p of Object.keys(english).sort(byCodePoint))
        keyMap.push({
          kind: "locale",
          from: `${d.movedFrom}.${p}`,
          to: `${c.product}.${d.id}::${p}`,
        });
    index.push({
      id: `${c.product}.${d.id}`,
      namespace: d.id,
      product: c.product,
      unit: c.unit,
      module: c.module,
      surfaces: [...(d.surfaces ?? [])],
      visibility: d.visibility,
      legal: d.legal ?? [],
      movedFrom: d.movedFrom ?? null,
      source: c.source,
      locales,
    });
  }
  const undeclared = [];
  for (const [k, list] of [...byNs].sort((a, b) => byCodePoint(a[0], b[0]))) {
    if (declaredKeys.has(k)) continue;
    const [unit, id] = k.split("::");
    undeclared.push({
      unit,
      namespace: id,
      product: placer.ofUnit(locate(`${unit}/x`) ?? unit).product,
      locales: Object.fromEntries(
        sortedBy(list, (f) => f.locale).map((f) => [
          f.locale,
          { path: f.path, entries: Object.keys(flattenCatalogue(readJson(root, f.path))).length },
        ]),
      ),
    });
  }
  const flatCatalogues = sortedBy(flat, (f) => f.path).map((f) => ({
    path: f.path,
    locale: f.locale,
    entries: Object.keys(flattenCatalogue(readJson(root, f.path))).length,
  }));
  const loaders = {};
  for (const surface of LOCALE_SURFACES)
    loaders[surface] = {
      namespaces: index
        .filter((n) => n.visibility === "public" || n.surfaces.includes(surface))
        .map((n) => ({
          id: n.id,
          files: Object.fromEntries(Object.entries(n.locales).map(([l, i]) => [l, i.path])),
        })),
      flat: flatCatalogues.map((f) => f.path),
    };
  return {
    index: { version: 1, note: NOTE, namespaces: index, undeclared, flat: flatCatalogues },
    loaders: { version: 1, note: NOTE, surfaces: loaders },
    keyMap,
  };
}

/** The flag manifest (section 11): per wave its flags and the ids it serves from either side. */
export function buildFlagManifest(entries) {
  return {
    version: 1,
    note: NOTE,
    waves: WAVES.map((w) => {
      const own = entries.filter(
        (e) => w.products.includes(e.product) && (e.replaces ?? []).length,
      );
      return {
        wave: w.wave,
        products: w.products,
        high: w.high,
        flags: w.high ? w.products.map((p) => `contributions.${p}`) : [],
        keys: w.high
          ? own
              .filter((e) => e.kind !== "ai_tool")
              .map((e) => e.key)
              .sort(byCodePoint)
          : [],
        tools: w.high
          ? own
              .filter((e) => e.kind === "ai_tool")
              .map((e) => e.name)
              .sort(byCodePoint)
          : [],
      };
    }),
  };
}

/** The server's typed registry for GET /me/config: the visible kinds only, with their gates. */
export function renderServerRegistry(entries) {
  const rows = entries.map((e) => ({
    key: e.key,
    kind: e.kind,
    product: e.product,
    unit: e.unit,
    ownerModule: e.ownerModule ?? e.module,
    permission: e.permission ?? null,
    module: e.kind === "ai_tool" ? (e.entitlement?.module ?? null) : (e.module ?? null),
    flag: e.kind === "ai_tool" ? (e.entitlement?.flag ?? null) : (e.flag ?? null),
  }));
  const body = JSON.stringify(rows, null, 2);
  return [
    "// Generated by `pnpm academorix gen contributions` (ADR 0084 section 5): do not edit.",
    "// The visible kinds of every module's contributions, with the gates the server filters on.",
    'import type { ContributionRegistryEntry } from "@academorix/api";',
    "",
    `export const CONTRIBUTION_REGISTRY: readonly ContributionRegistryEntry[] = ${body};`,
    "",
    `export const CONTRIBUTION_REGISTRY_HASH = ${JSON.stringify(sha256(body))};`,
    "",
  ].join("\n");
}

/**
 * Every output of the step: { outputs: Map<path, text>, refusals, counts }. Per unit
 * `<unit>/.generated/contributions.json` (only a unit that contributes), the registries per kind,
 * the data-class map, the locale index and loaders, the flag manifest, the key map and the
 * server registry.
 */
export function buildContributions(root, opts = {}) {
  const files = opts.files ?? trackedFiles(root);
  const ts = opts.ts ?? loadTypeScript(root);
  const scan = scanContributions(root, { files, ts });
  const placer = makePlacer(scan.placement);
  const locate = makeLocator(scan.units);
  const dataClasses = buildDataClasses(root, files, scan.placement);
  const neverLines = readNeverLines(ts, root);
  const refusals = validate(scan, { dataClasses, neverLines, root });

  const entries = [
    ...scan.contributions.filter((c) => c.unit && c.product).map(registryEntry),
    ...scan.aiTools
      .filter((t) => t.key)
      .map((t) => ({ ...aiEntry(t), source: t.source, replaces: t.declaration.replaces ?? [] })),
  ].map((e) => ({ ...e, replaces: e.replaces ?? e.declaration?.replaces ?? [] }));

  const outputs = new Map();
  for (const kind of REGISTRY_KINDS) {
    const list = sortedBy(
      entries.filter((e) => e.kind === kind),
      (e) => e.key ?? "",
    ).map(({ replaces, ...e }) => e);
    outputs.set(
      `${REGISTRIES_DIR}/${kind}.json`,
      json({ version: 1, note: NOTE, kind, entries: list }),
    );
  }
  const byUnit = new Map();
  for (const e of entries) {
    if (!byUnit.has(e.unit)) byUnit.set(e.unit, []);
    byUnit.get(e.unit).push(e);
  }
  for (const [unit, list] of [...byUnit].sort((a, b) => byCodePoint(a[0], b[0])))
    outputs.set(
      `${unit}/${UNIT_OUTPUT}`,
      json({
        version: 1,
        note: NOTE,
        unit,
        product: placer.ofUnit(unit).product,
        contributions: sortedBy(list, (e) => `${e.kind}:${e.key}`).map((e) => ({
          kind: e.kind,
          key: e.key,
          product: e.product,
          module: e.ownerModule ?? e.module,
          source: e.source,
        })),
      }),
    );
  outputs.set(DATA_CLASSES_PATH, json(dataClasses));
  const locale = buildLocale(root, files, scan, placer, locate);
  outputs.set(LOCALE_INDEX_PATH, json(locale.index));
  outputs.set(LOCALE_LOADERS_PATH, json(locale.loaders));
  outputs.set(FLAG_MANIFEST_PATH, json(buildFlagManifest(entries)));
  const keyMap = [];
  for (const e of entries) {
    for (const r of e.replaces ?? [])
      keyMap.push({ kind: e.kind, row: r.row, from: r.id, to: e.key });
    for (const old of e.declaration?.renamedFrom ?? [])
      keyMap.push({ kind: e.kind, row: null, from: old, to: e.key });
  }
  outputs.set(
    KEY_MAP_PATH,
    json({
      version: 1,
      note: NOTE,
      entries: sortedBy(keyMap, (k) => `${k.kind}:${k.from}`),
      locale: locale.keyMap,
    }),
  );
  outputs.set(
    SERVER_REGISTRY_PATH,
    renderServerRegistry(
      sortedBy(
        entries.filter((e) => VISIBLE_KINDS.includes(e.kind)),
        (e) => `${e.kind}:${e.key}`,
      ),
    ),
  );
  return {
    outputs,
    refusals,
    entries,
    scan,
    dataClasses,
    locale,
    files,
    counts: {
      declarations: scan.contributions.length,
      aiTools: scan.aiTools.length,
      units: byUnit.size,
      dataClasses: Object.keys(dataClasses.entries).length,
      namespaces: locale.index.namespaces.length,
    },
  };
}

/** Per-unit outputs on disk that the step would no longer write (a unit stopped contributing). */
export function staleUnitOutputs(files, outputs) {
  return files.filter((f) => f.endsWith(`/${UNIT_OUTPUT}`) && !outputs.has(f));
}

/** Compare outputs with the tree: [{ path, state: "missing" | "stale" | "orphan" }]. */
export function checkOutputs(root, outputs, files) {
  const drift = [];
  for (const [path, text] of outputs) {
    const abs = join(root, path);
    if (!existsSync(abs)) drift.push({ path, state: "missing" });
    else if (readFileSync(abs, "utf8") !== text) drift.push({ path, state: "stale" });
  }
  for (const f of staleUnitOutputs(files, outputs)) drift.push({ path: f, state: "orphan" });
  return drift;
}

// ---- parity snapshot (section 11) -----------------------------------------------------------

/**
 * The ids each shell shows today, per inventory row and per kind, plus the generated registry
 * keys. Written once before the first wave (`--parity-snapshot`) and compared after every wave
 * (`--parity`) through the old -> new key map.
 */
export function paritySnapshot(inventory, entries) {
  const rows = inventory
    .filter((r) => r.exists)
    .map((r) => ({
      row: r.row,
      kind: r.kind,
      shells: r.shells,
      path: r.path,
      count: r.ids.length,
      ids: [...new Set(r.ids)].sort(byCodePoint),
    }));
  const generated = {};
  for (const kind of REGISTRY_KINDS)
    generated[kind] = entries
      .filter((e) => e.kind === kind)
      .map((e) => e.key)
      .sort(byCodePoint);
  return {
    version: 1,
    note: `${NOTE} Written by --parity-snapshot; compared by --parity.`,
    personas: "all (unfiltered): the per-persona view joins in wave 1",
    rows,
    generated,
  };
}

/**
 * The ids of the snapshot that are gone from both the hand rows and the generated registries and
 * that the key map does not explain: [{ row, kind, id }]. A renamed id is the same item.
 */
export function parityDiff(snapshot, current, keyMap) {
  const now = new Map(current.rows.map((r) => [r.row, new Set(r.ids)]));
  const generated = new Set(Object.values(current.generated).flat());
  const moved = new Map((keyMap?.entries ?? []).map((k) => [`${k.row}:${k.from}`, k.to]));
  const lost = [];
  for (const r of snapshot.rows)
    for (const id of r.ids) {
      if (now.get(r.row)?.has(id)) continue;
      const to = moved.get(`${r.row}:${id}`);
      if (to && generated.has(to)) continue;
      lost.push({ row: r.row, kind: r.kind, id });
    }
  for (const [kind, keys] of Object.entries(snapshot.generated ?? {}))
    for (const key of keys) if (!generated.has(key)) lost.push({ row: null, kind, id: key });
  return lost;
}
