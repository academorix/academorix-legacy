// Academorix file contract:
// Purpose: the `contribution-boundaries` repo check (ADR 0084 section 7, ACA-2961 wave 0): central lists, the assistant importing domain code, shells importing module internals, duplicate ids and tool names, unowned or foreign-data contributions, the AI never lines and DPIA record, template variables, and the two locale rules, each against a baseline that may only shrink.
// Boundary: reads the tree and `.generated/contribution-boundaries-baseline.json`; writes the baseline only through `academorix check contribution-boundaries --update-baseline` (the command). A finding not in the baseline, or a count above it, is blocking; everything else reports. The edge rules (`edge-host-two-owners`, `edge-hand-host-list`) are runway's (section 9), not here.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/adr/0084-module-contribution-points.md (sections 6, 7, 10.4 and 11)
import { existsSync, readFileSync } from "node:fs";
import { join, posix } from "node:path";
import { loadTypeScript } from "../../api/functions/handler-facts.function.mjs";
import {
  extractInventory,
  TOOL_NAME_ROWS,
} from "../../gen/functions/contribution-inventory.function.mjs";
import {
  buildContributions,
  FLAG_MANIFEST_PATH,
  flattenCatalogue,
  langFiles,
  moduleOf,
} from "../../gen/functions/contributions.function.mjs";
import {
  importsOf,
  listUnits,
  makeLocator,
  trackedFiles,
} from "../../structure/functions/product-map.function.mjs";
import { finding } from "./findings.function.mjs";

export const CHECK_ID = "contribution-boundaries";
export const BASELINE_PATH = ".generated/contribution-boundaries-baseline.json";

/** Every rule this check runs, in report order. */
export const RULES = [
  "assistant-imports-domain",
  "shell-imports-module-internals",
  "central-list",
  "contribution-duplicate-id",
  "contribution-foreign-data",
  "contribution-unowned",
  "ai-never-line",
  "ai-dpia",
  "template-variable-line",
  "locale-foreign-namespace",
  "locale-undeclared",
];

/** The assistant unit (ADR 0084 names it `services/insights/assistant`; after Window B it sits here). */
export const ASSISTANT_UNIT = "services/academorix/assistant";
/** What the assistant may import besides npm packages: its own core, the AI platform, the shared kit. */
const ASSISTANT_ALLOWED = new Set([
  ASSISTANT_UNIT,
  "services/platform/ai",
  "services/platform/service-kit",
  "services",
]);
/** The host services that are shells on the server (settings, notifications, set-up). */
export const HOST_SERVICES = [
  "services/platform/settings",
  "services/platform/notifications",
  "services/academorix/onboarding",
];
/** Word tables beside the catalogue (inventory rows 37 and 38) that still exist count once each. */
export const WORD_TABLES = [
  "packages/academorix/emails/src/core/i18n.ts",
  "apps/sites/sites/src/functions/words.function.ts",
  "apps/sites/sites/src/functions/last-good-words.ts",
  "apps/academorix/docs/src/functions/i18n.function.ts",
  "apps/academorix/ops/src/functions/website/catalogue-words.function.ts",
  "services/academorix/assistant/src/modules/ai_consent/functions/approvals/words.ts",
  "workers/platform/edge/src/functions/state-page.function.ts",
];

const SOURCE = /\.(ts|tsx|mts|cts|js|jsx|mjs)$/;
const TEST = /(\.|\/)(test|spec|int|contract|e2e)\.[a-z]+$|(^|\/)(__tests__|test|tests|e2e)\//;
const GENERATED = /(^|\/)(generated|\.generated|encore\.gen)\//;
const byCodePoint = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** One raw finding: what the baseline counts. */
const raw = (rule, path, detail, count = 1, line = null) => ({ rule, path, detail, count, line });

/** Resolve a relative import of `from` to a repository path (no extension added). */
const resolveRelative = (from, spec) => posix.normalize(posix.join(posix.dirname(from), spec));

// ---- the import rules -------------------------------------------------------------------------

/**
 * `assistant-imports-domain`: a file of the assistant that imports a domain service's client
 * (`~encore/clients`), a deep `@academorix/domain/...` path, or a file outside its own unit that is
 * not the AI platform service or a generated registry.
 */
export function assistantImports(root, files, locate) {
  const out = [];
  for (const f of files) {
    if (!f.startsWith(`${ASSISTANT_UNIT}/`) || !SOURCE.test(f) || TEST.test(f) || GENERATED.test(f))
      continue;
    const counts = new Map();
    for (const { spec } of importsOf(readFileSync(join(root, f), "utf8"))) {
      let hit = null;
      if (spec === "~encore/clients") hit = "~encore/clients";
      else if (/^@academorix\/domain\/./.test(spec)) hit = spec;
      else if (spec.startsWith(".")) {
        const to = resolveRelative(f, spec);
        const unit = locate(`${to}.ts`) ?? locate(to);
        if (unit && !ASSISTANT_ALLOWED.has(unit) && !GENERATED.test(to)) hit = `unit ${unit}`;
      }
      if (hit) counts.set(hit, (counts.get(hit) ?? 0) + 1);
    }
    for (const [detail, n] of counts) out.push(raw("assistant-imports-domain", f, detail, n));
  }
  return out;
}

/**
 * `shell-imports-module-internals`: an app or a host service that reaches into another unit's
 * folders (a relative path into another unit, a `src/...` path of a package, a service folder)
 * instead of a generated registry or a product's public entry.
 */
export function shellImports(root, files, locate, units) {
  const shells = new Set([
    ...units.filter((u) => u.kind === "app").map((u) => u.id),
    ...HOST_SERVICES,
  ]);
  const out = [];
  for (const f of files) {
    if (!SOURCE.test(f) || TEST.test(f) || GENERATED.test(f)) continue;
    const own = locate(f);
    if (!own || !shells.has(own)) continue;
    const counts = new Map();
    for (const { spec } of importsOf(readFileSync(join(root, f), "utf8"))) {
      let hit = null;
      if (/^@(academorix|figentra|oversight|venue)\/[^/]+\/src\//.test(spec))
        hit = spec.split("/").slice(0, 3).join("/");
      else if (spec.startsWith(".")) {
        const to = resolveRelative(f, spec);
        const unit = locate(`${to}.ts`) ?? locate(to);
        if (unit && unit !== own && !GENERATED.test(to)) hit = `unit ${unit}`;
      }
      if (hit) counts.set(hit, (counts.get(hit) ?? 0) + 1);
    }
    for (const [detail, n] of counts) out.push(raw("shell-imports-module-internals", f, detail, n));
  }
  return out;
}

// ---- the contribution rules --------------------------------------------------------------------

/** `central-list`: each inventory row still listing items is one finding, counted by entries. */
export function centralLists(inventory) {
  return inventory
    .filter((r) => r.central && r.exists && r.ids.length)
    .map((r) => raw("central-list", r.path, `row ${r.row}`, r.ids.length));
}

/**
 * `contribution-duplicate-id`: a key or tool name declared twice, or in both a generated registry
 * and a hand list; the names of a wave's flag manifest are exempt until its deletion commit; a
 * namespace id declared twice; a moved catalogue key still in the flat catalogue.
 */
export function duplicates(root, built, inventory) {
  const out = [];
  const manifestPath = join(root, FLAG_MANIFEST_PATH);
  const manifest = existsSync(manifestPath)
    ? JSON.parse(readFileSync(manifestPath, "utf8"))
    : { waves: [] };
  const exemptKeys = new Set(manifest.waves.flatMap((w) => w.keys ?? []));
  const exemptTools = new Set(manifest.waves.flatMap((w) => w.tools ?? []));
  const keys = new Map();
  for (const e of built.entries) {
    const id = e.kind === "ai_tool" ? `ai_tool:${e.key}` : `${e.kind}:${e.key}`;
    keys.set(id, [...(keys.get(id) ?? []), e.source]);
  }
  for (const [id, sources] of keys)
    if (sources.length > 1)
      out.push(raw("contribution-duplicate-id", sources[0], `key ${id}`, sources.length));
  const tools = new Map();
  const add = (name, where) => tools.set(name, [...(tools.get(name) ?? []), where]);
  for (const r of inventory.filter((r) => TOOL_NAME_ROWS.includes(r.row) && r.exists))
    for (const name of new Set(r.ids)) add(name, r.path);
  for (const e of built.entries.filter((e) => e.kind === "ai_tool")) add(e.name, e.source);
  for (const [name, where] of [...tools].sort((a, b) => byCodePoint(a[0], b[0])))
    if (where.length > 1 && !exemptTools.has(name))
      out.push(
        raw(
          "contribution-duplicate-id",
          where[0],
          `tool ${name} (${where.slice(1).join(", ")})`,
          where.length,
        ),
      );
  for (const e of built.entries)
    if (e.kind !== "ai_tool" && (e.replaces ?? []).length && !exemptKeys.has(e.key)) {
      // a normal-risk move deletes the hand entry in the same commit: one still listed is a duplicate
      for (const r of e.replaces) {
        const row = inventory.find((i) => i.row === r.row);
        if (row?.ids.includes(r.id))
          out.push(
            raw("contribution-duplicate-id", e.source, `key ${e.key} and row ${r.row} ${r.id}`),
          );
      }
    }
  const flat = built.locale.index.flat.filter((f) => f.locale === "en");
  const flatKeys = new Set(
    flat.flatMap((f) =>
      Object.keys(flattenCatalogue(JSON.parse(readFileSync(join(root, f.path), "utf8")))),
    ),
  );
  for (const k of built.locale.keyMap)
    if (flatKeys.has(k.from))
      out.push(
        raw(
          "contribution-duplicate-id",
          flat[0]?.path ?? null,
          `catalogue key ${k.from} is also ${k.to}`,
        ),
      );
  return out;
}

/** `contribution-unowned`, `ai-never-line`, `ai-dpia`, `template-variable-line` from gen's refusals. */
export function refusalFindings(built) {
  const map = {
    unowned: "contribution-unowned",
    "ai-never-line": "ai-never-line",
    "ai-dpia": "ai-dpia",
    "template-variable-line": "template-variable-line",
  };
  return built.refusals
    .filter((r) => map[r.rule])
    .map((r) => raw(map[r.rule], r.path, r.message, 1, r.line));
}

/**
 * `contribution-foreign-data`: a contribution whose query, source or status query names another
 * module (`<module>.<action>`), or an `ai` block whose data class another product owns, unless the
 * module declares a read model.
 */
export function foreignData(built) {
  const out = [];
  const readModels = new Set(
    built.entries.filter((e) => e.kind === "read_model").map((e) => `${e.unit}#${e.ownerModule}`),
  );
  for (const e of built.entries) {
    const owner = e.ownerModule ?? e.module;
    const hasReadModel = readModels.has(`${e.unit}#${owner}`);
    for (const field of ["query", "source", "statusQuery"]) {
      const ref = e.declaration?.[field];
      if (typeof ref !== "string" || !ref.includes(".")) continue;
      const refModule = ref.split(".")[0];
      if (refModule !== owner && !hasReadModel)
        out.push(
          raw(
            "contribution-foreign-data",
            e.source,
            `${e.key} ${field} ${ref} is not in module ${owner}`,
          ),
        );
    }
    if (e.kind === "ai_tool")
      for (const cls of e.dataClasses ?? []) {
        const dc = built.dataClasses.entries[cls];
        if (dc && dc.product !== e.product && !hasReadModel)
          out.push(
            raw(
              "contribution-foreign-data",
              e.source,
              `${e.key} reads ${cls} (owned by ${dc.product})`,
            ),
          );
      }
  }
  return out;
}

// ---- the locale rules (section 10.4) ----------------------------------------------------------

/**
 * `locale-undeclared`: a flat catalogue (row 34), a namespace file with no declaration (row 35),
 * a word table beside the catalogue (rows 37 and 38), a language file with keys English lacks.
 */
export function localeUndeclared(root, files, built) {
  const out = [];
  for (const f of built.locale.index.flat)
    out.push(raw("locale-undeclared", f.path, "flat catalogue", f.entries));
  for (const n of built.locale.index.undeclared)
    for (const [loc, info] of Object.entries(n.locales))
      out.push(
        raw(
          "locale-undeclared",
          info.path,
          `namespace ${n.namespace} (${loc}) has no declaration`,
          info.entries,
        ),
      );
  for (const f of files.filter((f) =>
    /^apps\/academorix\/landing\/public\/i18n\/[\w-]+\.json$/.test(f),
  ))
    out.push(
      raw(
        "locale-undeclared",
        f,
        "landing catalogue",
        Object.keys(flattenCatalogue(JSON.parse(readFileSync(join(root, f), "utf8")))).length,
      ),
    );
  for (const f of WORD_TABLES)
    if (files.includes(f)) out.push(raw("locale-undeclared", f, "word table"));
  const { namespaces } = langFiles(files);
  const english = new Map();
  for (const n of namespaces.filter((n) => n.locale === "en"))
    english.set(
      `${n.base}::${n.id}`,
      new Set(Object.keys(flattenCatalogue(JSON.parse(readFileSync(join(root, n.path), "utf8"))))),
    );
  for (const n of namespaces.filter((n) => n.locale !== "en")) {
    const en = english.get(`${n.base}::${n.id}`);
    const keys = Object.keys(
      flattenCatalogue(JSON.parse(readFileSync(join(root, n.path), "utf8"))),
    );
    const extra = en ? keys.filter((k) => !en.has(k)).length : keys.length;
    if (extra)
      out.push(
        raw(
          "locale-undeclared",
          n.path,
          en ? "keys English does not have" : "no English file",
          extra,
        ),
      );
  }
  return out;
}

/**
 * `locale-foreign-namespace`: code that imports another unit's `assets/lang`, or names a key of a
 * namespace another module owns (`"<namespace>::…"`) that is not public.
 */
export function localeForeign(root, files, locate, built) {
  const out = [];
  const owners = new Map();
  for (const n of built.locale.index.namespaces)
    if (n.visibility !== "public") owners.set(n.namespace, `${n.unit}#${n.module}`);
  const keyRe = owners.size
    ? new RegExp(
        `["'\`](${[...owners.keys()].map((k) => k.replace(/[.]/g, "\\.")).join("|")})::`,
        "g",
      )
    : null;
  for (const f of files) {
    if (!SOURCE.test(f) || TEST.test(f) || GENERATED.test(f)) continue;
    const text = readFileSync(join(root, f), "utf8");
    const own = locate(f);
    if (text.includes("assets/lang")) {
      let n = 0;
      for (const { spec } of importsOf(text)) {
        if (!spec.includes("assets/lang")) continue;
        const target = spec.startsWith(".") ? locate(resolveRelative(f, spec)) : spec;
        if (target !== own) n += 1;
      }
      if (n) out.push(raw("locale-foreign-namespace", f, "imports another unit's assets/lang", n));
    }
    if (keyRe && text.includes("::")) {
      const mine = `${own}#${moduleOf(f)}`;
      let n = 0;
      for (const m of text.matchAll(keyRe)) if (owners.get(m[1]) !== mine) n += 1;
      if (n) out.push(raw("locale-foreign-namespace", f, "names another module's keys", n));
    }
  }
  return out;
}

// ---- the run ---------------------------------------------------------------------------------

/** Every raw finding of the tree, sorted. */
export function collect(root, { files = trackedFiles(root), ts = loadTypeScript(root) } = {}) {
  const units = listUnits(root, files);
  const locate = makeLocator(units);
  const built = buildContributions(root, { files, ts });
  const inventory = extractInventory(root, files);
  return [
    ...assistantImports(root, files, locate),
    ...shellImports(root, files, locate, units),
    ...centralLists(inventory),
    ...duplicates(root, built, inventory),
    ...foreignData(built),
    ...refusalFindings(built),
    ...localeUndeclared(root, files, built),
    ...localeForeign(root, files, locate, built),
  ].sort((a, b) =>
    byCodePoint(
      `${RULES.indexOf(a.rule)}|${a.path}|${a.detail}`,
      `${RULES.indexOf(b.rule)}|${b.path}|${b.detail}`,
    ),
  );
}

const keyOf = (r) => `${r.rule}|${r.path}|${r.detail}`;

/** The baseline document: per rule, the allowed findings with their counts; no date. */
export function renderBaseline(rows) {
  const rules = {};
  for (const rule of RULES) rules[rule] = [];
  for (const r of rows) rules[r.rule].push({ path: r.path, detail: r.detail, count: r.count });
  return `${JSON.stringify(
    {
      version: 1,
      note: "ADR 0084 section 7: the allowed findings of `academorix check contribution-boundaries`, per rule, with their counts. A finding not listed, or a count above its line, fails; a count may only go down: --update-baseline rewrites this file in a commit that lowers a count.",
      total: rows.reduce((n, r) => n + r.count, 0),
      rules,
    },
    null,
    1,
  )}\n`;
}

/** New or grown findings (blocking) and shrunk or gone ones (report): { added, grown, shrunk }. */
export function compareBaseline(rows, baseline) {
  const allowed = new Map();
  for (const [rule, list] of Object.entries(baseline?.rules ?? {}))
    for (const b of list) allowed.set(keyOf({ rule, ...b }), b.count);
  const now = new Map(rows.map((r) => [keyOf(r), r]));
  const added = [];
  const grown = [];
  const shrunk = [];
  for (const r of rows) {
    const was = allowed.get(keyOf(r));
    if (was === undefined) added.push(r);
    else if (r.count > was) grown.push({ ...r, was });
    else if (r.count < was) shrunk.push({ ...r, was });
  }
  for (const [k, was] of allowed)
    if (!now.has(k)) {
      const [rule, path, ...rest] = k.split("|");
      shrunk.push({ rule, path, detail: rest.join("|"), count: 0, was });
    }
  return { added, grown, shrunk };
}

/** Findings for the repo-check registry: new or grown ones block; a shrunk one asks for --update-baseline. */
export function run({ root }) {
  const rows = collect(root);
  const path = join(root, BASELINE_PATH);
  if (!existsSync(path))
    return [
      finding({
        check: CHECK_ID,
        rule: "baseline-missing",
        severity: "error",
        path: BASELINE_PATH,
        message: `${BASELINE_PATH} is missing`,
        fix: "run `pnpm academorix check contribution-boundaries --update-baseline`",
        blocking: true,
      }),
    ];
  const { added, grown, shrunk } = compareBaseline(rows, JSON.parse(readFileSync(path, "utf8")));
  return [
    ...added.map((r) =>
      finding({
        check: CHECK_ID,
        rule: r.rule,
        severity: "error",
        path: r.path,
        line: r.line,
        message: `new ${r.rule} finding: ${r.detail}`,
        fix: "declare the item in its owning module (ADR 0084 section 2)",
        blocking: true,
      }),
    ),
    ...grown.map((r) =>
      finding({
        check: CHECK_ID,
        rule: r.rule,
        severity: "error",
        path: r.path,
        message: `${r.detail}: ${r.count} entries, the baseline allows ${r.was}`,
        fix: "declare the new item in its owning module instead of the central list",
        blocking: true,
      }),
    ),
    ...shrunk.map((r) =>
      finding({
        check: CHECK_ID,
        rule: r.rule,
        severity: "info",
        path: r.path,
        message: `${r.detail}: down from ${r.was} to ${r.count}`,
        fix: "lower the baseline with --update-baseline in this commit",
        fixable: true,
      }),
    ),
  ];
}
