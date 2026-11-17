#!/usr/bin/env node
// Boundary checks, report-only (platform foundations, F12; ADR 0051 point 5, ADR 0049).
//
//   pnpm boundaries                  print the findings and the count per rule
//   pnpm boundaries --format json    the findings document (lib/findings.mjs)
//
// Rules (the finding's `rule`):
//   core-imports-add-on   (a) the core never imports a whole-service add-on
//   add-on-reaches-in     (b) an add-on reaches another service only through ~encore/clients or
//                             topics, never a relative import into that service. Importing the
//                             service's `events` file is the topic route and is allowed.
//   add-on-imports-add-on (c) one add-on never imports another
//   package-imports-app   (d) nothing under packages/ imports services/ or apps/
//   figentra-imports-product (e) packages/figentra/* imports no packages/academorix/* package.
//                             An old rule, broken in places: severity info, so it is a count to bring
//                             down and not a failure.
//
// "Whole-service add-on" means a service named by a manifest in
// packages/academorix/domain/src/addons/manifests.ts with `shared: false`. A shared service (payroll
// in finance, live streaming in community) holds core code, so its directory is core and rules
// (b) and (c) do not apply inside it.
//
// Imports are read with the TypeScript parser, so a word in a comment or a string is not an import.
// Nothing here marks a finding blocking. The build lane decides when a rule blocks.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, posix, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { MANIFESTS_PATH, parseManifests, readTree, serviceDirs } from "./addon-facts.mjs";
import { loadTypeScript } from "./lib/handler-facts.mjs";
import { finding, report, sortFindings } from "./lib/findings.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../..");

export const CHECK = "boundaries";
export const RULES = [
  "core-imports-add-on",
  "add-on-reaches-in",
  "add-on-imports-add-on",
  "package-imports-app",
  "figentra-imports-product",
];

const CODE = /\.(?:[mc]?[jt]sx?)$/;
const SKIPPED = /(?:^|\/)(?:node_modules|dist|generated|encore\.gen|\.encore)(?:\/|$)/;

/** True for a file the boundary rules read. */
export const isSourceFile = (path) => CODE.test(path) && !SKIPPED.test(path);

// ---- reading imports -----------------------------------------------------------------------

/**
 * Every module specifier of one file, with its 1-based line:
 *   [{ spec, line, names }]
 * `names` lists the names of a named import (`import { a, b as c } from "x"` gives ["a", "b"]),
 * and is null for any other form. Covers import and export declarations, `import x = require()`,
 * `import("x")` and `require("x")`.
 */
export function importsOf(ts, path, text) {
  const sf = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, false);
  const out = [];
  const lineOf = (node) => sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
  const add = (literal, names = null) => {
    if (literal && ts.isStringLiteralLike(literal))
      out.push({ spec: literal.text, line: lineOf(literal), names });
  };
  const visit = (node) => {
    if (ts.isImportDeclaration(node)) {
      const bindings = node.importClause?.namedBindings;
      const names =
        bindings && ts.isNamedImports(bindings)
          ? bindings.elements.map((e) => (e.propertyName ?? e.name).text)
          : null;
      add(node.moduleSpecifier, names);
    } else if (ts.isExportDeclaration(node)) add(node.moduleSpecifier);
    else if (
      ts.isImportEqualsDeclaration(node) &&
      ts.isExternalModuleReference(node.moduleReference)
    )
      add(node.moduleReference.expression);
    else if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const dynamic = callee.kind === ts.SyntaxKind.ImportKeyword;
      const required = ts.isIdentifier(callee) && callee.text === "require";
      if ((dynamic || required) && node.arguments.length === 1) add(node.arguments[0]);
    }
    ts.forEachChild(node, visit);
  };
  // Top-level declarations are always checked; the full walk only runs when the file can hold a
  // call form, which keeps a repository-wide scan quick.
  if (/\b(?:import|require)\s*\(/.test(text)) visit(sf);
  else for (const st of sf.statements) visit(st);
  return out;
}

/** The package name of a bare specifier: `@scope/name/deep` gives `@scope/name`, `x/y` gives `x`. */
export function packageNameOf(spec) {
  const parts = spec.split("/");
  return spec.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0];
}

/**
 * Where an import lands, as a repository-relative path, or null when it names a package.
 * A relative specifier is resolved against the importing file. A specifier that starts with
 * services/, packages/ or apps/ is already a repository path.
 */
export function landing(file, spec) {
  if (spec.startsWith(".")) return posix.normalize(posix.join(posix.dirname(file), spec));
  if (/^(?:services|packages|apps)\//.test(spec)) return spec;
  return null;
}

const inside = (path, dir) => path === dir || path.startsWith(`${dir}/`);

/** A topic is declared in the service's events file; importing it is how Encore subscribes. */
export const isTopicFile = (path) =>
  /(?:^|\/)events(?:\.[mc]?[jt]sx?|\/index\.[mc]?[jt]sx?)?$/.test(path);

// ---- the rules -----------------------------------------------------------------------------

/**
 * The findings. Pure.
 *   ts         the TypeScript module
 *   manifests  parseManifests() output
 *   dirs       { serviceName: directory } from serviceDirs()
 *   files      [{ path, text }] repository-relative; files outside services/ and packages/ are ignored
 *   names      { products: [package names under packages/academorix],
 *                apps: [package names of apps/* and of services/] }
 */
export function boundaryFindings({ ts, manifests, dirs, files, names = {} }) {
  const out = [];
  const products = new Set(names.products ?? []);
  const apps = new Set(names.apps ?? []);

  // Whole-service add-ons: { id, service, dir }
  const wholes = [];
  for (const m of manifests)
    for (const s of m.services)
      if (!s.shared && s.name in dirs)
        wholes.push({ id: m.id, service: s.name, dir: dirs[s.name] });
  // Every service directory, longest first so a nested one wins.
  const serviceList = Object.entries(dirs)
    .map(([name, dir]) => ({ name, dir }))
    .sort((a, b) => b.dir.length - a.dir.length || (a.dir < b.dir ? -1 : 1));
  const wholeOf = (path) => wholes.find((a) => inside(path, a.dir)) ?? null;
  const serviceAt = (path) => serviceList.find((s) => inside(path, s.dir)) ?? null;

  const emit = (rule, severity, file, line, message, fix) =>
    out.push(finding({ check: CHECK, rule, severity, path: file.path, line, message, fix }));

  for (const f of files) {
    if (!isSourceFile(f.path)) continue;
    const inServices = f.path.startsWith("services/");
    const inPackages = f.path.startsWith("packages/");
    if (!inServices && !inPackages) continue;
    const mine = wholeOf(f.path);
    const imports = importsOf(ts, f.path, f.text);

    for (const imp of imports) {
      const to = landing(f.path, imp.spec);
      const clientOf = imp.spec === "~encore/clients" ? (imp.names ?? []) : [];

      // (a) and (c): who is being imported
      const targetAddOns = new Set();
      if (to) for (const a of wholes) if (inside(to, a.dir)) targetAddOns.add(a);
      for (const n of clientOf) for (const a of wholes) if (a.service === n) targetAddOns.add(a);
      for (const a of [...targetAddOns].sort((x, y) => (x.id < y.id ? -1 : 1))) {
        if (mine && mine.id === a.id) continue;
        const via = clientOf.includes(a.service) ? `~encore/clients (${a.service})` : imp.spec;
        if (mine)
          emit(
            "add-on-imports-add-on",
            "warn",
            f,
            imp.line,
            `Add-on ${mine.id} imports add-on ${a.id} through ${via}.`,
            "Add-ons stay apart (ADR 0049 section 2): use a core endpoint or a topic both can reach.",
          );
        else
          emit(
            "core-imports-add-on",
            "warn",
            f,
            imp.line,
            `${f.path} is core and imports the code of add-on ${a.id} through ${via}.`,
            "The core must not import an add-on (ADR 0049 section 2): subscribe to a topic, or add a registry the add-on fills.",
          );
      }

      // (b) an add-on reaching into another service
      if (mine && to && inServices) {
        const target = serviceAt(to);
        if (target && !inside(to, mine.dir) && !wholeOf(to) && !isTopicFile(to))
          emit(
            "add-on-reaches-in",
            "warn",
            f,
            imp.line,
            `Add-on ${mine.id} imports into service ${target.name} with ${imp.spec}.`,
            "Reach another service through ~encore/clients or a topic, never a relative import.",
          );
      }

      // (d) packages must not import services or apps
      if (inPackages) {
        const pkg = to ? null : packageNameOf(imp.spec);
        const landsOnApp = to !== null && /^(?:services|apps)\//.test(to);
        if (landsOnApp || (pkg !== null && apps.has(pkg)))
          emit(
            "package-imports-app",
            "warn",
            f,
            imp.line,
            `A package imports ${landsOnApp ? to : pkg} through ${imp.spec}: packages sit below services and apps.`,
            "Move the shared code into a package and import it from both sides.",
          );
      }

      // (e) packages/figentra must not import packages/academorix
      if (f.path.startsWith("packages/figentra/")) {
        const pkg = to ? null : packageNameOf(imp.spec);
        const landsOnProduct = to !== null && to.startsWith("packages/academorix/");
        if (landsOnProduct || (pkg !== null && products.has(pkg)))
          emit(
            "figentra-imports-product",
            "info",
            f,
            imp.line,
            `A figentra package imports the product package ${landsOnProduct ? to : pkg}.`,
            "The figentra family must not know the product: take the value as a parameter or move the code to packages/academorix.",
          );
      }
    }
  }
  return sortFindings(out);
}

/** The count of findings per rule, in RULES order (zero included). */
export function countsByRule(findings) {
  const counts = Object.fromEntries(RULES.map((r) => [r, 0]));
  for (const f of findings) if (f.check === CHECK) counts[f.rule] = (counts[f.rule] ?? 0) + 1;
  return counts;
}

// ---- from disk -----------------------------------------------------------------------------

const nameInDir = (repoRoot, dir) => {
  try {
    const name = JSON.parse(readFileSync(join(repoRoot, dir, "package.json"), "utf8")).name;
    return typeof name === "string" ? name : null;
  } catch {
    return null;
  }
};

const childDirs = (repoRoot, dir) => {
  const abs = join(repoRoot, dir);
  if (!existsSync(abs)) return [];
  return readdirSync(abs, { withFileTypes: true })
    .filter((e) => e.isDirectory() && e.name !== "node_modules")
    .map((e) => `${dir}/${e.name}`);
};

/** Package names of packages/academorix/* (products) and of apps/* plus services/ (apps). */
export function workspaceNames(repoRoot = root) {
  const clean = (xs) => [...new Set(xs.filter((n) => n !== null))].sort();
  return {
    products: clean(childDirs(repoRoot, "packages/academorix").map((d) => nameInDir(repoRoot, d))),
    apps: clean([
      ...childDirs(repoRoot, "apps").map((d) => nameInDir(repoRoot, d)),
      nameInDir(repoRoot, "services"),
    ]),
  };
}

/** Run the rules over the working tree. */
export function findingsFromDisk(repoRoot = root) {
  const manifestsPath = join(repoRoot, MANIFESTS_PATH);
  const manifests = existsSync(manifestsPath)
    ? parseManifests(readFileSync(manifestsPath, "utf8"))
    : [];
  const files = [
    ...readTree(repoRoot, "services", isSourceFile),
    ...readTree(repoRoot, "packages", isSourceFile),
  ];
  return boundaryFindings({
    ts: loadTypeScript(repoRoot),
    manifests,
    dirs: serviceDirs(repoRoot),
    files,
    names: workspaceNames(repoRoot),
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  const findings = findingsFromDisk();
  const code = report(findings, { argv });
  if (!argv.some((a) => a === "json" || a === "--format=json")) {
    const counts = countsByRule(findings);
    process.stdout.write(`counts per rule: ${RULES.map((r) => `${r} ${counts[r]}`).join(", ")}\n`);
  }
  process.exit(code);
}
