#!/usr/bin/env node
// Product boundary check, report-only (platform foundations, F12 part b; PRODUCT-BOUNDARIES.md sections 5 to 7).
//
//   node tools/scripts/product-boundaries.mjs                   print the findings and the count per rule
//   node tools/scripts/product-boundaries.mjs --format json     the findings document (lib/findings.mjs)
//   node tools/scripts/product-boundaries.mjs --write-baseline  write policy/product-crossings-baseline.json
//   node tools/scripts/product-boundaries.mjs --check-baseline  exit 1 when that file is not what --write-baseline writes
//
// Who owns a file:
//   1. the unit's runway file: `product:` of the unit whose `paths.own` holds the file (the files are read when
//      present; on the deploy-units branch they exist, here they may not yet)
//   2. else the interim table tools/scripts/data/product-areas.json (path prefix to product)
//   3. else the folder convention services/<product>/ and packages/<product>/ for a known product
//   4. else nobody: the kernel and Academorix core
//
// Rules (the finding's `rule`):
//   unit-product-unknown      (P1, error) a unit's product is not in the root runway file's `products`
//   area-product-unknown      (P2, error) a row of the area table names a product that is not in that list
//   runway-unreadable         (error)     a runway file that is not valid YAML
//   runway-absent             (info)      no root runway.yaml: P1 and P2 cannot run
//   product-imports-product   (X1, warn)  a file of one product imports a file of another. Allowed: the arrows of the
//                                         diagram (oversight to venue, vision to venue) and any contract or connector surface
//   core-imports-product      (X2, warn)  core code imports a product's code. Academorix reads Venue through its
//                                         contracts, Oversight and Vision through a connector
//   payment-outside-seam      (X3, warn)  the stripe package or a Stripe HTTP call outside the PaymentProvider seam
//   contract-use              (info)      a ~encore/clients call or a topic across products: the contract, listed only
//   baseline-stale            (info)      a crossing in the baseline that no longer exists: remove it, the list only shrinks
//
// Baseline: policy/product-crossings-baseline.json lists today's crossings (rule, path, target, no line number). A
// crossing in it is reported as info; a crossing not in it is a new one and a warn. Nothing here is blocking: the
// build lane decides when a new crossing fails the build.
//
// Imports are read with the TypeScript parser. Test files (*.test.*, *.spec.*, __tests__/) are not read.
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, posix, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parse as parseYaml } from "yaml";
import { readTree, serviceDirs } from "./addon-facts.mjs";
import { importsOf, isSourceFile, isTopicFile, landing, packageNameOf } from "./boundaries.mjs";
import { finding, report, sortFindings } from "./lib/findings.mjs";
import { loadTypeScript } from "./lib/handler-facts.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../..");

export const CHECK = "product-boundaries";
export const AREAS_PATH = "tools/scripts/data/product-areas.json";
export const BASELINE_PATH = "policy/product-crossings-baseline.json";
export const BASELINE_VERSION = 1;
export const RULES = [
  "unit-product-unknown",
  "area-product-unknown",
  "runway-unreadable",
  "runway-absent",
  "product-imports-product",
  "core-imports-product",
  "payment-outside-seam",
  "contract-use",
  "baseline-stale",
];
/** The rules whose findings are crossings: a baseline lists them, and a new one is a warn. */
export const CROSSING_RULES = [
  "product-imports-product",
  "core-imports-product",
  "payment-outside-seam",
];

/** Product to the products it may import without a contract: the arrows of section 6's diagram. */
export const ALLOWED = { oversight: ["venue"], vision: ["venue"] };
/** How core may read a product: Venue through its contracts, Oversight and Vision through a connector. */
export const CORE_READS = { venue: "contract", oversight: "connector", vision: "connector" };

const byCodePoint = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const inside = (path, dir) => path === dir || path.startsWith(`${dir}/`);
const SKIP_DIRS = new Set(["node_modules", "encore.gen", ".encore", "dist", ".git"]);

/** A test file: crossings in tests are not product code crossing. */
export const isTestFile = (path) =>
  /\.(?:test|spec)\.[mc]?[jt]sx?$/.test(path) || /(?:^|\/)__tests__\//.test(path);

// ---- runway files --------------------------------------------------------------------------

/**
 * Read the runway files given as text.
 *   rootText   the root runway.yaml text, or null when the file is absent
 *   units      [{ file, text }] the unit runway files (repository-relative path)
 * Returns { products: [string]|null, units: [{ file, unit, product, own }], problems: [{ file, message }] }.
 * `product` is "" for a unit with no product (or an empty one): the kernel and core.
 */
export function parseRunway(rootText, units = []) {
  const problems = [];
  const read = (file, text) => {
    try {
      const doc = parseYaml(text);
      return doc && typeof doc === "object" ? doc : {};
    } catch (error) {
      problems.push({ file, message: String(error.message).split("\n")[0] });
      return null;
    }
  };
  let products = null;
  if (rootText !== null && rootText !== undefined) {
    const doc = read("runway.yaml", rootText);
    if (doc)
      products = Array.isArray(doc.products)
        ? doc.products.filter((p) => typeof p === "string")
        : [];
  }
  const out = [];
  for (const u of [...units].sort((a, b) => byCodePoint(a.file, b.file))) {
    const doc = read(u.file, u.text);
    if (!doc) continue;
    const own = Array.isArray(doc.paths?.own)
      ? doc.paths.own.filter((p) => typeof p === "string")
      : [];
    out.push({
      file: u.file,
      unit: typeof doc.unit === "string" ? doc.unit : u.file,
      product: typeof doc.product === "string" ? doc.product : "",
      own: own.map((p) => p.replace(/\/+$/, "")),
    });
  }
  return { products, units: out, problems };
}

// ---- who owns a path -----------------------------------------------------------------------

/**
 * Build the owner lookup.
 *   runway  parseRunway() output
 *   areas   [{ prefix, product }]
 * Returns { productOf(path), known: Set of product names }.
 */
export function ownership({ runway, areas }) {
  const known = new Set(runway.products ?? areas.map((a) => a.product));
  const byLength = (a, b) => b.length - a.length || byCodePoint(a, b);
  const unitRows = runway.units
    .flatMap((u) => u.own.map((own) => ({ own, product: u.product })))
    .sort((a, b) => byLength(a.own, b.own));
  const areaRows = [...areas].sort((a, b) => byLength(a.prefix, b.prefix));
  const productOf = (path) => {
    const unit = unitRows.find((u) => inside(path, u.own));
    if (unit?.product) return unit.product;
    const area = areaRows.find((a) => inside(path, a.prefix));
    if (area) return area.product;
    const m = /^(?:services|packages)\/([^/]+)\//.exec(path);
    if (m && known.has(m[1])) return m[1];
    return null;
  };
  return { productOf, known };
}

// ---- the contract surface ------------------------------------------------------------------

const isContractPath = (p) => /(?:^|\/)contracts?(?:\/|\.[mc]?[jt]sx?$|$)/.test(p);
const isConnectorPath = (p) => /(?:^|\/)connector-[^/]+(?:\/|$)/.test(p);

// ---- the rules -----------------------------------------------------------------------------

/**
 * Crossing and structure findings. Pure.
 *   ts         the TypeScript module
 *   runway     parseRunway() output
 *   areas      [{ prefix, product }]
 *   files      [{ path, text }] repository-relative
 *   services   { serviceName: directory } from serviceDirs()
 *   packages   { packageName: directory } for workspace packages
 *   baseline   [{ rule, path, target }] | null (null: no baseline file, every crossing is new)
 *   onCrossing optional callback given { rule, path, target } for every crossing (not contract-use)
 */
export function productFindings({
  ts,
  runway,
  areas = [],
  files,
  services = {},
  packages = {},
  baseline = null,
  onCrossing = null,
}) {
  const out = [];
  const { productOf, known } = ownership({ runway, areas });
  const emit = (rule, severity, path, line, message, fix = null) =>
    out.push(finding({ check: CHECK, rule, severity, path, line, message, fix }));

  for (const p of runway.problems)
    emit(
      "runway-unreadable",
      "error",
      p.file,
      null,
      `${p.file} is not valid YAML: ${p.message}`,
      "Fix the YAML syntax.",
    );
  if (runway.products === null)
    emit(
      "runway-absent",
      "info",
      null,
      null,
      "There is no root runway.yaml: rules P1 and P2 cannot run, and the products are the ones in the area table.",
      "The deploy-units branch adds runway.yaml with a `products` list.",
    );
  else {
    // (P1) a unit's product is in the root list
    for (const u of runway.units)
      if (u.product && !known.has(u.product))
        emit(
          "unit-product-unknown",
          "error",
          u.file,
          null,
          `Unit ${u.unit} names the product "${u.product}", which is not in the root runway file's products list.`,
          "Add the product to `products` in runway.yaml, or correct the unit's `product` key.",
        );
    // (P2) an area names a known product
    for (const a of areas)
      if (!known.has(a.product))
        emit(
          "area-product-unknown",
          "error",
          AREAS_PATH,
          null,
          `The area ${a.prefix} names the product "${a.product}", which is not in the root runway file's products list.`,
          "Add the product to `products` in runway.yaml, or correct the row in the area table.",
        );
  }

  // The PaymentProvider seam: the files that declare the interface.
  const seam = new Set(
    files.filter((f) => /\binterface\s+PaymentProvider\b/.test(f.text)).map((f) => f.path),
  );

  const packageList = Object.entries(packages)
    .map(([name, dir]) => ({ name, dir }))
    .sort((a, b) => b.name.length - a.name.length);

  // Crossings found, keyed by rule|path|target so a repeated import of one thing is one crossing.
  const crossings = new Map();
  const cross = (rule, path, target, line, message, fix) => {
    const key = `${rule}|${path}|${target}`;
    if (!crossings.has(key)) crossings.set(key, { rule, path, target, line, message, fix });
  };

  for (const f of files) {
    if (!isSourceFile(f.path) || isTestFile(f.path)) continue;
    if (!/^(?:services|packages|apps|workers|infra)\//.test(f.path)) continue;
    const mine = productOf(f.path);
    const imports = importsOf(ts, f.path, f.text);

    for (const imp of imports) {
      // ~encore/clients: the contract between services
      if (imp.spec === "~encore/clients") {
        for (const name of imp.names ?? []) {
          const dir = services[name];
          if (!dir) continue;
          const theirs = productOf(dir);
          if (theirs && theirs !== mine)
            cross(
              "contract-use",
              f.path,
              `~encore/clients:${name}`,
              imp.line,
              `${mine ?? "core"} calls service ${name} of ${theirs} through ~encore/clients (the contract).`,
              null,
            );
        }
        continue;
      }

      // Where does the import land?
      let to = landing(f.path, imp.spec);
      if (to === null) {
        const pkg = packageNameOf(imp.spec);
        const row = packageList.find((p) => p.name === pkg);
        if (row) to = posix.join(row.dir, imp.spec.slice(pkg.length + 1));
      }
      if (to === null) {
        // (X3) the stripe package
        if (packageNameOf(imp.spec) === "stripe" && !seam.has(f.path))
          cross(
            "payment-outside-seam",
            f.path,
            "stripe-package",
            imp.line,
            `${f.path} imports the stripe package outside the PaymentProvider seam.`,
            "Call the processor through PaymentProvider (services/money/commerce/stripe.ts), never directly.",
          );
        continue;
      }
      const theirs = productOf(to);
      if (!theirs || theirs === mine) continue;

      const viaContract = isContractPath(to) || isContractPath(imp.spec);
      const viaConnector = isConnectorPath(to) || isConnectorPath(imp.spec);
      if (isTopicFile(to)) {
        cross(
          "contract-use",
          f.path,
          `${theirs}:topic:${to}`,
          imp.line,
          `${mine ?? "core"} imports the topics of ${theirs} (${imp.spec}): the contract.`,
          null,
        );
        continue;
      }
      if (mine) {
        // (X1)
        if ((ALLOWED[mine] ?? []).includes(theirs) || viaContract || viaConnector) continue;
        cross(
          "product-imports-product",
          f.path,
          `${theirs}:${to}`,
          imp.line,
          `${mine} imports ${theirs} code (${imp.spec}).`,
          `Reach ${theirs} through its contracts, a ~encore/clients call or a topic. Allowed without: ${(ALLOWED[mine] ?? []).join(", ") || "nothing"}.`,
        );
      } else {
        // (X2)
        const reads = CORE_READS[theirs] ?? "contract";
        if (reads === "contract" ? viaContract : viaConnector) continue;
        cross(
          "core-imports-product",
          f.path,
          `${theirs}:${to}`,
          imp.line,
          `Core code imports ${theirs} code (${imp.spec}).`,
          reads === "contract"
            ? `Read ${theirs} only through its contracts.`
            : `Read ${theirs} only through a connector (packages/${theirs}/connector-<provider>), a ~encore/clients call or a topic.`,
        );
      }
    }

    // (X3) a Stripe HTTP call outside the seam
    if (!seam.has(f.path) && /stripe\.com/.test(f.text)) {
      const sf = ts.createSourceFile(f.path, f.text, ts.ScriptTarget.Latest, false);
      const visit = (node) => {
        if (
          (ts.isStringLiteralLike(node) || ts.isTemplateHead(node)) &&
          /\b(?:api|files|connect|uploads)\.stripe\.com\b/.test(node.text)
        )
          cross(
            "payment-outside-seam",
            f.path,
            "stripe-http",
            sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1,
            `${f.path} calls a Stripe URL outside the PaymentProvider seam.`,
            "Call the processor through PaymentProvider (services/money/commerce/stripe.ts), never directly.",
          );
        ts.forEachChild(node, visit);
      };
      visit(sf);
    }
  }

  // The baseline turns a crossing into info; a crossing that is not in it is new.
  const listed = new Set((baseline ?? []).map((b) => `${b.rule}|${b.path}|${b.target}`));
  const seen = new Set();
  for (const [key, c] of crossings) {
    seen.add(key);
    if (c.rule === "contract-use") {
      emit(c.rule, "info", c.path, c.line, c.message);
      continue;
    }
    if (onCrossing) onCrossing({ rule: c.rule, path: c.path, target: c.target });
    if (listed.has(key)) emit(c.rule, "info", c.path, c.line, `${c.message} (in the baseline)`);
    else emit(c.rule, "warn", c.path, c.line, `${c.message} This is a new crossing.`, c.fix);
  }
  if (baseline !== null)
    for (const b of baseline) {
      const key = `${b.rule}|${b.path}|${b.target}`;
      if (!seen.has(key) && CROSSING_RULES.includes(b.rule))
        emit(
          "baseline-stale",
          "info",
          BASELINE_PATH,
          null,
          `The baseline lists ${b.rule} ${b.path} to ${b.target}, which no longer exists.`,
          "Run --write-baseline to drop it: the list only shrinks.",
        );
    }
  return sortFindings(out);
}

/** The baseline document for the crossings found: sorted, no lines, deterministic. */
export function baselineOf(crossings) {
  const rows = [
    ...new Map(
      crossings
        .filter((c) => CROSSING_RULES.includes(c.rule) && c.path)
        .map((c) => [
          `${c.rule}|${c.path}|${c.target}`,
          { rule: c.rule, path: c.path, target: c.target },
        ]),
    ).values(),
  ].sort(
    (a, b) =>
      byCodePoint(a.rule, b.rule) || byCodePoint(a.path, b.path) || byCodePoint(a.target, b.target),
  );
  return {
    $comment: [
      "Today's product crossings (tools/scripts/product-boundaries.mjs, F12 part b). A crossing listed here is reported as info;",
      "a crossing not listed is new and a warning. The list may only shrink: fix a crossing, then run",
      "`node tools/scripts/product-boundaries.mjs --write-baseline`. Never add a row by hand to hide a new crossing.",
    ],
    version: BASELINE_VERSION,
    crossings: rows,
  };
}

export const renderBaseline = (doc) => JSON.stringify(doc, null, 2) + "\n";

// ---- from disk -----------------------------------------------------------------------------

const readJson = (path) => {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
};

/** The runway files on disk: the root file and every unit file found in the working tree. */
export function runwayFromDisk(repoRoot = root) {
  const rootFile = join(repoRoot, "runway.yaml");
  const rootText = existsSync(rootFile) ? readFileSync(rootFile, "utf8") : null;
  const units = [];
  const walk = (rel, depth) => {
    if (depth > 4) return;
    const abs = join(repoRoot, rel);
    if (!existsSync(abs)) return;
    for (const name of readdirSync(abs).sort(byCodePoint)) {
      if (SKIP_DIRS.has(name) || name.startsWith(".")) continue;
      const childRel = `${rel}/${name}`;
      const st = statSync(join(repoRoot, childRel));
      if (st.isDirectory()) walk(childRel, depth + 1);
      else if (name === "runway.yaml")
        units.push({ file: childRel, text: readFileSync(join(repoRoot, childRel), "utf8") });
    }
  };
  for (const top of ["apps", "services", "workers", "infra", "packages"]) walk(top, 0);
  return parseRunway(rootText, units);
}

/** Workspace package names to directories: packages/*, packages/*\/*, apps/*, workers/*. */
export function workspacePackages(repoRoot = root) {
  const out = {};
  const dirs = (rel) => {
    const abs = join(repoRoot, rel);
    if (!existsSync(abs)) return [];
    return readdirSync(abs, { withFileTypes: true })
      .filter((e) => e.isDirectory() && !SKIP_DIRS.has(e.name))
      .map((e) => `${rel}/${e.name}`)
      .sort(byCodePoint);
  };
  const candidates = [
    ...dirs("apps"),
    ...dirs("workers"),
    ...dirs("packages").flatMap((d) => [d, ...dirs(d)]),
  ];
  for (const dir of candidates) {
    const pkg = readJson(join(repoRoot, dir, "package.json"));
    if (pkg && typeof pkg.name === "string") out[pkg.name] = dir;
  }
  return out;
}

export function areasFromDisk(repoRoot = root) {
  const doc = readJson(join(repoRoot, AREAS_PATH));
  return Array.isArray(doc?.areas) ? doc.areas : [];
}

export function baselineFromDisk(repoRoot = root) {
  const doc = readJson(join(repoRoot, BASELINE_PATH));
  return Array.isArray(doc?.crossings) ? doc.crossings : null;
}

const SCAN_ROOTS = ["services", "packages", "apps", "workers", "infra"];

/** The repository's TypeScript; a fixture tree has none of its own, so it borrows this repository's. */
function typescriptFor(repoRoot) {
  try {
    return loadTypeScript(repoRoot);
  } catch {
    return loadTypeScript(root);
  }
}

function inputFromDisk(repoRoot) {
  return {
    ts: typescriptFor(repoRoot),
    runway: runwayFromDisk(repoRoot),
    areas: areasFromDisk(repoRoot),
    files: SCAN_ROOTS.flatMap((dir) => readTree(repoRoot, dir, isSourceFile)),
    services: serviceDirs(repoRoot),
    packages: workspacePackages(repoRoot),
  };
}

/** Run the rules over the working tree, against the committed baseline. */
export function findingsFromDisk(repoRoot = root) {
  return productFindings({ ...inputFromDisk(repoRoot), baseline: baselineFromDisk(repoRoot) });
}

/** The baseline document for the working tree (every crossing found today). */
export function baselineFromTree(repoRoot = root) {
  const input = inputFromDisk(repoRoot);
  return baselineOf(crossingKeys(input));
}

/** The crossings of an input as { rule, path, target }. */
export function crossingKeys(input) {
  const keys = [];
  productFindings({ ...input, baseline: [], onCrossing: (c) => keys.push(c) });
  return keys;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  if (argv.includes("--write-baseline") || argv.includes("--check-baseline")) {
    const text = renderBaseline(baselineFromTree());
    const file = join(root, BASELINE_PATH);
    if (argv.includes("--check-baseline")) {
      const current = existsSync(file) ? readFileSync(file, "utf8") : null;
      if (current === text) process.stdout.write(`${BASELINE_PATH} is up to date.\n`);
      else {
        process.stdout.write(`${BASELINE_PATH} is stale: run --write-baseline.\n`);
        process.exit(1);
      }
    } else {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, text);
      process.stdout.write(`wrote ${BASELINE_PATH}\n`);
    }
  } else {
    const findings = findingsFromDisk();
    const code = report(findings, { argv });
    if (!argv.some((a) => a === "json" || a === "--format=json")) {
      const counts = Object.fromEntries(RULES.map((r) => [r, 0]));
      for (const f of findings) counts[f.rule] += 1;
      const warn = findings.filter((f) => f.severity === "warn").length;
      process.stdout.write(
        `counts per rule: ${RULES.map((r) => `${r} ${counts[r]}`).join(", ")}; new crossings (warn) ${warn}\n`,
      );
    }
    process.exit(code);
  }
}
