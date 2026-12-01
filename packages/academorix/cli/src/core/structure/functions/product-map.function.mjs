// The product map: units placed in products, the crossings between them, the processor calls
// outside the payments seam (product boundaries, 17 Nov 2026). Read-only: nothing here writes a
// file in the product tree and nothing changes behaviour.
//
// A unit is a service (a folder with encore.service.ts), a workspace package, an app, a worker, an
// infra stack or a tests folder. The placement of each unit lives in
// packages/academorix/cli/src/config/structure/product-units.json (a decision, edited by hand); everything else here is
// derived from the files git tracks.
//
// A crossing is one place where a unit reaches another unit's code: a relative import, a workspace
// package import, or a `~encore/clients` call to another service. Each carries its file and line.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { posix, resolve } from "node:path";

/** Products the check knows today. `kernel` is the shared base; `pay` is the payments seam. */
export const PRODUCTS = [
  "academorix",
  "platform",
  "pay",
  "studio",
  "sites",
  "shop",
  "showcase",
  "community",
  "desk",
  "oversight",
  "planner",
  "vision",
  "venue",
  "care",
  "competitions",
  "workforce",
  "id",
];

export const PLACEMENT_PATH = "packages/academorix/cli/src/config/structure/product-units.json";

const CODE = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
const TEST = /(\.|\/)(test|spec|int|contract|e2e)\.[a-z]+$|(^|\/)(__tests__|test|tests|e2e)\//;
const GENERATED = /(^|\/)(generated|encore\.gen)\//;
const UNIT_ROOTS = ["services", "packages", "apps", "workers", "infra", "tests"];

/** The file that makes an app or worker a unit at `<layer>/<product>/<unit>`. */
const NESTED_UNIT =
  /^(apps|workers)\/([a-z0-9-]+)\/([a-z0-9-]+)\/(?:package\.json|runway\.yaml|pyproject\.toml)$/;

/** The files git tracks under the unit roots (so node_modules and build output never appear). */
export function trackedFiles(root) {
  const out = execFileSync(
    "git",
    ["ls-files", "-z", "--", ...UNIT_ROOTS, ":(exclude)packages/academorix/cli"],
    {
      cwd: root,
      encoding: "utf8",
      maxBuffer: 256 * 1024 * 1024,
    },
  );
  return out.split("\0").filter(Boolean);
}

const readText = (root, f) => readFileSync(resolve(root, f), "utf8");

/** Units from the tracked files. Sorted by id. */
export function listUnits(root, files = trackedFiles(root)) {
  const units = new Map();
  // `apps/<product>` and `workers/<product>` folders that hold placed units: they are not units themselves
  const productFolders = new Set();
  for (const f of files) {
    const n = NESTED_UNIT.exec(f);
    if (n && n[2] !== "e2e") productFolders.add(`${n[1]}/${n[2]}`);
  }
  const add = (id, kind, extra = {}) => units.set(id, { id, kind, name: null, ...extra });
  for (const f of files) {
    let m = /^(services\/[a-z-]+\/[a-z0-9-]+)\/encore\.service\.ts$/.exec(f);
    if (m) {
      const svc = /Service\(\s*["']([^"']+)["']/.exec(readText(root, f));
      add(m[1], "service", { name: svc ? svc[1] : null });
      continue;
    }
    m = /^(packages\/[a-z]+\/[a-z0-9-]+)\/package\.json$/.exec(f);
    if (m) {
      add(m[1], "package", { name: JSON.parse(readText(root, f)).name ?? null });
      continue;
    }
    // an app or worker sits at <layer>/<product>/<unit> (the products pass); apps/academorix/journeys and units not yet placed sit one level up
    m = NESTED_UNIT.exec(f);
    if (m && m[2] !== "e2e") {
      const id = `${m[1]}/${m[2]}/${m[3]}`;
      if (!units.has(id)) {
        const pj = existsSync(resolve(root, id, "package.json"))
          ? JSON.parse(readText(root, `${id}/package.json`)).name
          : null;
        add(id, { apps: "app", workers: "worker" }[m[1]], { name: pj ?? null });
      }
      continue;
    }
    m = /^(apps|workers|infra|tests)\/([a-z0-9-]+)\//.exec(f);
    if (m && !units.has(`${m[1]}/${m[2]}`) && !productFolders.has(`${m[1]}/${m[2]}`)) {
      const pj = existsSync(resolve(root, m[1], m[2], "package.json"))
        ? JSON.parse(readText(root, `${m[1]}/${m[2]}/package.json`)).name
        : null;
      add(
        `${m[1]}/${m[2]}`,
        { apps: "app", workers: "worker", infra: "infra", tests: "tests" }[m[1]],
        { name: pj ?? null },
      );
    }
  }
  // The shared parts of the one Encore app that are not services.
  add("services/platform/service-kit", "shared");
  add("services/scripts", "shared");
  add("services", "root");
  return [...units.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
}

/** The unit a file belongs to: the longest unit folder that is a prefix of the path. */
export function makeLocator(units) {
  const ids = units.map((u) => u.id).sort((a, b) => b.length - a.length);
  const cache = new Map();
  return (path) => {
    const dir = posix.dirname(path);
    if (cache.has(dir)) return cache.get(dir);
    const hit = ids.find((id) => path === id || path.startsWith(`${id}/`)) ?? null;
    cache.set(dir, hit);
    return hit;
  };
}

function blankComments(text) {
  // Keep every newline so line numbers stay right; whole-line `//` comments and block comments only.
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
    .replace(/^[ \t]*\/\/.*$/gm, (m) => " ".repeat(m.length));
}

const IMPORT_RE = new RegExp(
  [
    String.raw`\b(?:import|export)\b(?:\s+type)?\s*([^'"\`;]*?)\bfrom\s*["']([^"']+)["']`,
    String.raw`\bimport\s*["']([^"']+)["']`,
    String.raw`\bimport\(\s*["']([^"']+)["']\s*\)`,
    String.raw`\brequire\(\s*["']([^"']+)["']\s*\)`,
    String.raw`\bvi\.(?:mock|importActual|doMock)\(\s*["']([^"']+)["']`,
  ].join("|"),
  "g",
);
const CLIENTS_RE =
  /import\s*(?:type\s*)?\{([^}]*)\}\s*from\s*["']~encore\/clients["']|import\s*\*\s*as\s+(\w+)\s+from\s*["']~encore\/clients["']/g;

/** The names a clause imports: `{ a, type B, c as d }` gives a, B, c; `* as ns` gives "*". */
function clauseNames(clause) {
  if (!clause) return [];
  const names = [];
  if (/\*\s*as\s+\w+/.test(clause)) names.push("*");
  const braces = /\{([^}]*)\}/.exec(clause);
  if (braces)
    for (const part of braces[1].split(",")) {
      const n = part
        .trim()
        .replace(/^type\s+/, "")
        .split(/\s+as\s+/)[0]
        .trim();
      if (n) names.push(n);
    }
  return names;
}

/** Every module specifier a file names, with its line and the names imported: [{ spec, line, names }]. */
export function importsOf(text) {
  const clean = blankComments(text);
  const out = [];
  for (const m of clean.matchAll(IMPORT_RE)) {
    const clause = m[1] ?? null;
    const spec = m[2] ?? m[3] ?? m[4] ?? m[5] ?? m[6];
    const at = m.index + m[0].lastIndexOf(spec);
    out.push({ spec, line: clean.slice(0, at).split("\n").length, names: clauseNames(clause) });
  }
  return out;
}

/** Services a file calls through `~encore/clients`: [{ service, alias, line }] (`video_analysis` is `video-analysis`). */
export function clientCallsOf(text) {
  const clean = blankComments(text);
  const out = [];
  for (const m of clean.matchAll(CLIENTS_RE)) {
    const line = clean.slice(0, m.index).split("\n").length;
    if (m[2]) out.push({ service: "*", alias: m[2], line });
    else
      for (const part of m[1].split(",")) {
        const [name, alias] = part
          .trim()
          .replace(/^type\s+/, "")
          .split(/\s+as\s+/)
          .map((x) => x.trim());
        if (name) out.push({ service: name.replace(/_/g, "-"), alias: alias || name, line });
      }
  }
  return out;
}

/** Processor domains, packages and words. A hit outside the seam file is a finding. */
export const PROCESSORS = [
  { id: "stripe", re: /api\.stripe\.com|connect\.stripe\.com|files\.stripe\.com|js\.stripe\.com/ },
  { id: "stripe", re: /from\s*["'](?:stripe|@stripe\/[a-z-]+)["']/ },
  { id: "paypal", re: /api(?:-m)?\.(?:sandbox\.)?paypal\.com|from\s*["']@paypal\// },
  { id: "adyen", re: /adyen\.com|from\s*["']@adyen\// },
  { id: "checkout-com", re: /api\.checkout\.com|from\s*["']checkout-sdk/ },
  { id: "tap", re: /api\.tap\.company/ },
  { id: "hyperpay", re: /hyperpay\.com/ },
  { id: "paytabs", re: /paytabs\.com/ },
  { id: "network-international", re: /network\.ae|ngenius/i },
  { id: "tabby", re: /api\.tabby\.ai/ },
  { id: "tamara", re: /api\.tamara\.co/ },
  { id: "apple-pay", re: /apple-pay-gateway|ApplePaySession/ },
];

/** The one file that is the payments seam today: the PaymentProvider and its Stripe client. */
export const SEAM_FILES = ["services/academorix/money/commerce/src/modules/commerce/services/stripe.service.ts"];

/** Processor calls: every line naming a processor's endpoint or SDK, marked in or out of the seam. */
export function processorCalls(root, files, isSeam = (f) => SEAM_FILES.includes(f)) {
  const out = [];
  for (const f of files) {
    if (!CODE.test(f) || GENERATED.test(f)) continue;
    const text = readText(root, f);
    if (
      !/stripe|paypal|adyen|checkout\.com|tap\.company|hyperpay|paytabs|network\.ae|ngenius|tabby|tamara|apple-pay/i.test(
        text,
      )
    )
      continue;
    const lines = text.split("\n");
    lines.forEach((ln, i) => {
      if (/^\s*(\/\/|\*|\/\*)/.test(ln)) return;
      for (const p of PROCESSORS)
        if (p.re.test(ln))
          out.push({
            processor: p.id,
            path: f,
            line: i + 1,
            inSeam: isSeam(f),
            test: TEST.test(f),
            text: ln.trim().slice(0, 140),
          });
    });
  }
  return out;
}

/** Package names to unit ids. */
function packageIndex(units) {
  const idx = new Map();
  for (const u of units)
    if (u.name && (u.kind === "package" || u.kind === "app")) idx.set(u.name, u.id);
  return idx;
}

const EXPORT_RE =
  /^export\s+(?:declare\s+)?(?:default\s+)?(?:abstract\s+)?(?:async\s+)?(?:const\s+enum|const|let|var|function\*?|class|interface|type|enum)\s+(\w+)/gm;
const EXPORT_LIST_RE = /^export\s*(?:type\s*)?\{([^}]*)\}\s*(?!from)/gm;

/** The names the code of one unit defines and exports: name -> [files]. Barrels are not followed. */
export function exportIndex(root, files, unitId, locate) {
  const idx = new Map();
  for (const f of files) {
    if (!CODE.test(f) || TEST.test(f) || locate(f) !== unitId) continue;
    const text = readText(root, f);
    const add = (n) => {
      const list = idx.get(n) ?? [];
      list.push(f);
      idx.set(n, list);
    };
    for (const m of text.matchAll(EXPORT_RE)) add(m[1]);
    for (const m of text.matchAll(EXPORT_LIST_RE)) {
      if (/\}\s*from\s*["']/.test(text.slice(m.index, m.index + m[0].length + 80))) continue;
      for (const part of m[1].split(",")) {
        const n = part
          .trim()
          .replace(/^type\s+/, "")
          .split(/\s+as\s+/)
          .pop()
          .trim();
        if (n) add(n);
      }
    }
  }
  return idx;
}

/**
 * Every edge between two units (and, for a unit with file rules, between two of its own files).
 * [{ from, to, via, path, line, spec, test, toPath, names, intra }]
 *   via     "relative", "package" or "client"
 *   toPath  the file the edge lands in when that is known: a relative import's target, the file that
 *           defines an imported name, or the file that defines the endpoint a client call names
 */
export function listEdges(root, files, units, { ruleUnits = new Set() } = {}) {
  const locate = makeLocator(units);
  const pkgs = packageIndex(units);
  const bySvcName = new Map(
    units.filter((u) => u.kind === "service" && u.name).map((u) => [u.name, u.id]),
  );
  const exportsOf = new Map();
  const defs = (unitId, name) => {
    if (!exportsOf.has(unitId)) exportsOf.set(unitId, exportIndex(root, files, unitId, locate));
    const list = exportsOf.get(unitId).get(name);
    return list && new Set(list).size === 1 ? list[0] : null;
  };
  const aliases = new Map();
  const aliasBase = (unitId) => {
    if (!aliases.has(unitId)) {
      let base = null;
      try {
        const m = /"@\/\*"\s*:\s*\[\s*"\.\/([^"*]*)\*?"/.exec(
          readText(root, `${unitId}/tsconfig.json`),
        );
        if (m) base = m[1].replace(/\/$/, "");
      } catch {
        /* no tsconfig: no alias */
      }
      aliases.set(unitId, base);
    }
    return aliases.get(unitId);
  };
  const edges = [];
  for (const f of files) {
    if (!CODE.test(f)) continue;
    const from = locate(f);
    if (!from) continue;
    const text = readText(root, f);
    const test = TEST.test(f);
    for (const { spec, line, names } of importsOf(text)) {
      if (spec.startsWith(".")) {
        const target = posix.normalize(posix.join(posix.dirname(f), spec));
        const to = locate(target);
        if (!to) continue;
        if (to !== from)
          edges.push({
            from,
            to,
            via: "relative",
            path: f,
            line,
            spec,
            test,
            toPath: target,
            names,
          });
        else if (ruleUnits.has(from))
          edges.push({
            from,
            to,
            via: "relative",
            path: f,
            line,
            spec,
            test,
            toPath: target,
            names,
            intra: true,
          });
      } else if (spec.startsWith("@/")) {
        // The app's own alias (`@/components/x`): tsconfig `paths` "@/*", read once per app.
        const base = aliasBase(from);
        if (base === null) continue;
        const target = posix.normalize(posix.join(from, base, spec.slice(2)));
        const to = locate(target);
        if (!to) continue;
        if (to !== from)
          edges.push({
            from,
            to,
            via: "relative",
            path: f,
            line,
            spec,
            test,
            toPath: target,
            names,
          });
        else if (ruleUnits.has(from))
          edges.push({
            from,
            to,
            via: "relative",
            path: f,
            line,
            spec,
            test,
            toPath: target,
            names,
            intra: true,
          });
      } else if (spec.startsWith("@academorix/")) {
        const to = pkgs.get(spec.split("/").slice(0, 2).join("/")) ?? null;
        if (!to || to === from) continue;
        const named = names.filter((n) => n !== "*");
        const landed = new Map();
        for (const n of named) {
          const d = defs(to, n);
          const list = landed.get(d) ?? [];
          list.push(n);
          landed.set(d, list);
        }
        if (names.includes("*") || !named.length)
          landed.set(null, [...(landed.get(null) ?? []), ...names]);
        for (const [toPath, ns] of landed)
          edges.push({ from, to, via: "package", path: f, line, spec, test, toPath, names: ns });
      }
    }
    if (text.includes("~encore/clients")) {
      const lines = text.split("\n");
      for (const { service, alias, line } of clientCallsOf(text)) {
        const to = bySvcName.get(service) ?? null;
        if (!to || to === from) continue;
        const call = new RegExp(`\\b${alias}\\.(\\w+)`);
        const used = [];
        lines.forEach((ln, i) => {
          if (/^\s*(\/\/|\*)/.test(ln)) return;
          for (const m of ln.matchAll(new RegExp(call.source, "g")))
            used.push({ member: m[1], at: i + 1 });
        });
        if (!used.length)
          edges.push({
            from,
            to,
            via: "client",
            path: f,
            line,
            spec: service,
            test,
            toPath: null,
            names: [],
          });
        for (const u of used)
          edges.push({
            from,
            to,
            via: "client",
            path: f,
            line: u.at,
            spec: service,
            test,
            toPath: defs(to, u.member),
            names: [u.member],
          });
      }
    }
  }
  return edges;
}

/** Tables each service creates, from its migrations; and its database name. */
export function serviceTables(root, files, units) {
  const out = {};
  for (const u of units.filter((x) => x.kind === "service")) {
    const tables = new Set();
    for (const f of files.filter(
      (x) => x.startsWith(`${u.id}/`) && /migrations\/[^/]+\.sql$/.test(x),
    )) {
      const sql = readText(root, f).replace(/--.*$/gm, "");
      for (const m of sql.matchAll(
        /create\s+table\s+(?:if\s+not\s+exists\s+)?(?:"?\w+"?\.)?"?(\w+)"?/gi,
      ))
        tables.add(m[1]);
      for (const m of sql.matchAll(/drop\s+table\s+(?:if\s+exists\s+)?(?:"?\w+"?\.)?"?(\w+)"?/gi))
        tables.delete(m[1]);
      for (const m of sql.matchAll(
        /alter\s+table\s+(?:"?\w+"?\.)?"?(\w+)"?\s+rename\s+to\s+"?(\w+)"?/gi,
      )) {
        tables.delete(m[1]);
        tables.add(m[2]);
      }
    }
    let database = null;
    for (const f of files.filter((x) => x.startsWith(`${u.id}/`) && /\/(db|orm)\.ts$/.test(x))) {
      const m = /SQLDatabase\(\s*["']([^"']+)["']/.exec(readText(root, f));
      if (m) database = m[1];
    }
    out[u.id] = { database, tables: [...tables].sort() };
  }
  return out;
}

/** For one service: which of its non-test source files mention which of its tables. */
export function tableUse(root, files, unit, tables) {
  const use = Object.fromEntries(tables.map((t) => [t, []]));
  const names = tables.filter((t) => t.length >= 4);
  for (const f of files) {
    if (!f.startsWith(`${unit.id}/`) || !CODE.test(f) || TEST.test(f) || GENERATED.test(f))
      continue;
    const text = readText(root, f);
    for (const t of names)
      if (new RegExp(`\\b${t}\\b`).test(text)) use[t].push(f.slice(unit.id.length + 1));
  }
  return use;
}

/** Counts per unit: all files, source files, test files, lines of source. */
export function unitSizes(root, files, units) {
  const locate = makeLocator(units);
  const size = Object.fromEntries(
    units.map((u) => [u.id, { files: 0, source: 0, tests: 0, lines: 0 }]),
  );
  for (const f of files) {
    const id = locate(f);
    if (!id) continue;
    const s = size[id];
    s.files += 1;
    if (!CODE.test(f) || GENERATED.test(f)) continue;
    if (TEST.test(f)) s.tests += 1;
    else s.source += 1;
    s.lines += readText(root, f).split("\n").length;
  }
  return size;
}

/** Read the hand-made placement table. */
export function readPlacement(root, path = PLACEMENT_PATH) {
  const p = resolve(root, path);
  if (!existsSync(p)) return null;
  return JSON.parse(readFileSync(p, "utf8"));
}

/**
 * Answers "which product, which labels" for a unit or a file in a unit. File rules (a regular
 * expression on the path inside the unit, first match wins) refine a unit that holds two products.
 */
export function makePlacer(placement) {
  const unitsTable = placement?.units ?? {};
  const rules = (placement?.fileRules ?? []).map((r) => ({ ...r, re: new RegExp(r.match) }));
  const ruleUnits = new Set(rules.map((r) => r.unit));
  const ofUnit = (id) => ({
    product: unitsTable[id]?.product ?? null,
    labels: unitsTable[id]?.labels ?? [],
    shell: Boolean(unitsTable[id]?.shell),
    rule: null,
  });
  const ofFile = (unitId, path) => {
    if (ruleUnits.has(unitId)) {
      const rel = path.slice(unitId.length + 1);
      // An import target has no extension (`./stripe`): try the usual endings, so one rule fits both.
      const bare = !/\.[a-z]+$/.test(rel);
      const tests = bare ? [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`] : [rel];
      // A unit moved to src/modules keeps its file names with a kind suffix: the rules also match the base name there.
      const name = rel.startsWith("src/") ? rel.slice(rel.lastIndexOf("/") + 1) : null;
      const all = name ? [...tests, ...(bare ? [name, `${name}.ts`] : [name])] : tests;
      const hit = rules.find((r) => r.unit === unitId && all.some((t) => r.re.test(t)));
      if (hit)
        return {
          product: hit.product ?? unitsTable[unitId]?.product ?? null,
          labels: hit.labels ?? unitsTable[unitId]?.labels ?? [],
          shell: false,
          rule: hit.match,
        };
    }
    return ofUnit(unitId);
  };
  return { ofUnit, ofFile, ruleUnits };
}

/**
 * Classify an edge between two products.
 *   same        nothing to report
 *   to-kernel   a product reaching the kernel: allowed, through the kernel's contracts
 *   from-kernel the kernel reaching a product: a finding (the kernel must not know a product)
 *   crossing    a product reaching a different product: the thing to resolve
 *   shell       (set by classifyEdges) an app that mounts a product's package: allowed, counted
 */
export function classify(fromProduct, toProduct) {
  if (!fromProduct || !toProduct) return "unplaced";
  if (fromProduct === toProduct) return "same";
  if (toProduct === "platform") return "to-kernel";
  if (fromProduct === "platform") return "from-kernel";
  return "crossing";
}

/**
 * The edges with their products, one row per (file, target unit, target product).
 * `lines` are every line of the file that reaches it; `line` is the first.
 */
export function classifyEdges(raw, placer) {
  const rows = new Map();
  for (const e of raw) {
    const a = placer.ofFile(e.from, e.path);
    const b = e.toPath ? placer.ofFile(e.to, e.toPath) : placer.ofUnit(e.to);
    const key = `${e.path}|${e.to}|${b.product}|${e.intra ? "i" : "x"}|${e.test ? "t" : "s"}`;
    const row = rows.get(key) ?? {
      from: e.from,
      to: e.to,
      path: e.path,
      line: e.line,
      lines: [],
      via: e.via,
      test: e.test,
      intra: Boolean(e.intra),
      fromProduct: a.product,
      toProduct: b.product,
      fromLabels: a.labels,
      toLabels: b.labels,
      kind:
        a.shell && b.product !== "platform" && a.product !== b.product
          ? "shell"
          : classify(a.product, b.product),
      toPaths: [],
      names: [],
    };
    row.line = Math.min(row.line, e.line);
    if (!row.lines.includes(e.line)) row.lines.push(e.line);
    if (e.toPath && !row.toPaths.includes(e.toPath)) row.toPaths.push(e.toPath);
    for (const n of e.names ?? []) if (!row.names.includes(n)) row.names.push(n);
    rows.set(key, row);
  }
  return [...rows.values()].sort((x, y) =>
    x.path < y.path ? -1 : x.path > y.path ? 1 : x.line - y.line,
  );
}

/** Everything the report and the check need, in one object. Deterministic. */
export function buildMap(root, { placementPath = null } = {}) {
  const files = trackedFiles(root);
  const units = listUnits(root, files);
  const placement = readPlacement(root, placementPath ?? PLACEMENT_PATH) ?? {
    units: {},
    fileRules: [],
  };
  const placer = makePlacer(placement);
  const sizes = unitSizes(root, files, units);
  const raw = listEdges(root, files, units, { ruleUnits: placer.ruleUnits });
  const edges = classifyEdges(raw, placer);
  const tables = serviceTables(root, files, units);
  const locateFile = makeLocator(units);
  const processors = processorCalls(
    root,
    files,
    (f) => placer.ofFile(locateFile(f), f).product === "pay",
  );
  return {
    files,
    units,
    placement,
    placer,
    sizes,
    edges,
    rawEdgeCount: raw.length,
    tables,
    processors,
  };
}

/** Files, source files and lines per product and per label, from the unit table and the file rules. */
export function productSizes(root, files, units, placer) {
  const locate = makeLocator(units);
  const by = (map, key) =>
    map.get(key) ?? map.set(key, { files: 0, source: 0, tests: 0, lines: 0 }).get(key);
  const products = new Map();
  const labels = new Map();
  for (const f of files) {
    const id = locate(f);
    if (!id) continue;
    const info = placer.ofFile(id, f);
    const code = CODE.test(f) && !GENERATED.test(f);
    const lines = code ? readText(root, f).split("\n").length : 0;
    for (const bucket of [
      by(products, info.product ?? "unplaced"),
      ...info.labels.map((l) => by(labels, l)),
    ]) {
      bucket.files += 1;
      if (code) {
        if (TEST.test(f)) bucket.tests += 1;
        else bucket.source += 1;
        bucket.lines += lines;
      }
    }
  }
  return {
    products: Object.fromEntries([...products].sort()),
    labels: Object.fromEntries([...labels].sort()),
  };
}

/** Foreign keys between a service's tables, from its migrations: [{ table, references }]. */
export function tableLinks(root, files, unit) {
  const out = [];
  for (const f of files.filter(
    (x) => x.startsWith(`${unit.id}/`) && /migrations\/[^/]+\.sql$/.test(x),
  )) {
    const sql = readText(root, f).replace(/--.*$/gm, "");
    for (const t of sql.matchAll(
      /create\s+table\s+(?:if\s+not\s+exists\s+)?(?:"?\w+"?\.)?"?(\w+)"?\s*\(([\s\S]*?)\n\)\s*;/gi,
    ))
      for (const r of t[2].matchAll(/references\s+(?:"?\w+"?\.)?"?(\w+)"?/gi))
        if (r[1] !== t[1]) out.push({ table: t[1], references: r[1], file: f });
    for (const a of sql.matchAll(
      /alter\s+table\s+(?:only\s+)?(?:"?\w+"?\.)?"?(\w+)"?[^;]*?references\s+(?:"?\w+"?\.)?"?(\w+)"?/gi,
    ))
      if (a[1] !== a[2]) out.push({ table: a[1], references: a[2], file: f });
  }
  return out;
}

/**
 * The cost and the shape of splitting one unit along its file rules and table rules:
 * files and tables per side, edges that run between the sides, foreign keys between the sides,
 * and which side's files read which side's tables. Read-only.
 */
export function splitReport(root, map, unitId) {
  const { files, units, placement, placer } = map;
  const unit = units.find((u) => u.id === unitId);
  if (!unit) throw new Error(`no unit ${unitId}`);
  const rel = (p) => p.slice(unitId.length + 1);
  const base = placer.ofUnit(unitId).product;
  const tableRules = (placement.tableRules ?? [])
    .filter((r) => r.unit === unitId)
    .map((r) => ({ ...r, re: new RegExp(r.match) }));
  const tableSide = (t) => tableRules.find((r) => r.re.test(t))?.product ?? base;
  const sides = {};
  const side = (p) =>
    (sides[p] ??= { files: 0, source: 0, lines: 0, tables: [], fileExamples: [] });
  for (const f of files.filter((x) => x.startsWith(`${unitId}/`))) {
    if (/\/node_modules\//.test(f)) continue;
    const s = side(placer.ofFile(unitId, f).product);
    s.files += 1;
    if (CODE.test(f) && !TEST.test(f) && !GENERATED.test(f)) {
      s.source += 1;
      s.lines += readText(root, f).split("\n").length;
    }
    if (s.fileExamples.length < 6) s.fileExamples.push(rel(f));
  }
  const tables = map.tables[unitId]?.tables ?? [];
  for (const t of tables) side(tableSide(t)).tables.push(t);
  const links = tableLinks(root, files, unit).filter(
    (l) => tableSide(l.table) !== tableSide(l.references),
  );
  const use = tableUse(root, files, unit, tables);
  const reads = [];
  for (const [t, fl] of Object.entries(use))
    for (const f of fl) {
      const fp = placer.ofFile(unitId, `${unitId}/${f}`).product;
      if (fp !== tableSide(t)) reads.push({ file: f, side: fp, table: t, tableSide: tableSide(t) });
    }
  const between = map.edges.filter(
    (e) => e.intra && e.from === unitId && !e.test && e.fromProduct !== e.toProduct,
  );
  return {
    unit: unitId,
    base,
    sides,
    foreignKeysBetweenSides: links,
    filesReadingOtherSidesTables: reads,
    edgesBetweenSides: between.map((e) => ({
      at: `${e.path}:${e.line}`,
      from: e.fromProduct,
      to: e.toProduct,
      target: e.toPaths[0] ?? null,
    })),
    unassignedFiles: [],
  };
}

/** The key a product has in the accepted view: only the products the owner accepted stand alone. */
export function foldProduct(placement, product) {
  if (!product) return null;
  const accepted = placement.acceptedProducts ?? [];
  return product === "platform" || accepted.includes(product) ? product : "academorix";
}
