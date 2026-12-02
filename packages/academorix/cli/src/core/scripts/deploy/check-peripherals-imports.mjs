#!/usr/bin/env node
// Purpose: the desk hardware import rule (ACA-2792): screens and services reach desk hardware only through the ports
//          of `@academorix/peripherals`. Outside a driver home, no file imports a driver, the driver toolkit, a
//          native device module or a card terminal SDK; nothing anywhere imports Stackra's peripherals or platform
//          packages (ADR 0052: copy, don't depend).
// Boundary: reads source files only; never writes. Exit 0 when clean, 1 on any finding. Wired into
//           `@academorix/peripherals lint`, `pnpm academorix check peripherals-imports` and CI (ci.yml "Repository checks").
// Runtime: Node 24, no dependencies.
// Governing contract: ACA-2792 (rule: no screen or service imports a driver or an Expo device module directly);
//                     ADR 0052 decisions 2 and 3.
//
//   node packages/academorix/cli/src/core/scripts/deploy/check-peripherals-imports.mjs [--root <repo root>] [--json]
//
// The rules (RULES below):
//   stackra-copy       `@stackra/peripherals`, `@stackra/platform` or `@stackra/native-*`, anywhere: copy the code
//                      with a NOTICE instead (a dependency pulls @stackra/platform into Electron main)
//   peripherals-entry  a subpath of `@academorix/peripherals` other than the root: `./drivers` and `./memory` only in a
//                      driver home, `./memory` and `./testing` also in tests, nothing else anywhere
//   device-module      a native device module or card terminal SDK (DEVICE_MODULES) outside a driver home
//   driver-home        a relative or `@/` import reaching into a driver home from outside it, other than the
//                      home's own entry where the home has one (`entry: true`), or into the package's `src/`
//   native-lookup      a desk Expo module (DESK_NATIVE_MODULES) looked up by name outside a driver home
//                      (`requireNativeModule("DeskReceiptPrinter")`, `requireOptionalNativeModule(...)`,
//                      `NativeModulesProxy.DeskCashDrawer`, `expo.modules.DeskReceiptPrinter`): an Expo module needs
//                      no import, so its name is the thing to keep behind the ports (wave h4)
//
// Driver homes (DRIVER_HOMES) are where drivers live: this package; the Electron main drivers and their Bridge
// handlers (apps/desktop/src/peripherals/, wave h2); the web console's keystroke scanner and tab leader election
// (apps/academorix/console/src/styles/peripherals/, wave h3, reached through its index only); the copied Expo peripheral modules and the
// native provider (wave h4). A wave that adds a home adds it here, with a test.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** Where drivers may live; `entry` is whether outside code may import the home's own index. */
export const DRIVER_HOMES = [
  { dir: "packages/academorix/peripherals", entry: false },
  { dir: "apps/desktop/src/peripherals", entry: true },
  { dir: "apps/academorix/console/src/styles/peripherals", entry: true },
  { dir: "apps/academorix/mobile/peripherals", entry: true },
  { dir: "apps/academorix/mobile/modules/receipt-printer", entry: false },
  { dir: "apps/academorix/mobile/modules/cash-drawer", entry: false },
  { dir: "apps/academorix/mobile/modules/card-terminal", entry: false },
  { dir: "apps/academorix/mobile/modules/customer-display", entry: false },
];

/** The folders scanned. */
export const ROOTS = ["apps", "services", "packages", "workers"];

/** Native device modules and SDKs that only a driver home may import. */
export const DEVICE_MODULES = [
  /^@stripe\/stripe-terminal-react-native(\/|$)/,
  /^@stripe\/terminal-js(\/|$)/,
  /^serialport$|^@serialport\//,
  /^node-hid$/,
  /^usb$/,
  /^escpos(-[a-z]+)?$|^@node-escpos\//,
  /^react-native-(thermal|esc-pos|bluetooth-escpos|star-io|sunmi|pax|imin)[a-z0-9-]*$/,
  /^expo-(receipt-printer|cash-drawer|card-terminal|customer-display)$/,
];

/** The desk Expo modules of apps/academorix/mobile/modules (wave h4), which only a driver home may look up by name. */
export const DESK_NATIVE_MODULES = [
  "DeskReceiptPrinter",
  "DeskCashDrawer",
  "DeskCardTerminal",
  "DeskCustomerDisplay",
];

/** A quote that opens a module name. */
const QUOTE = String.raw`["'\x60]`;

/** A desk Expo module looked up by name: the module loaders, the modules proxy and the Expo modules registry. */
const NATIVE_LOOKUP = new RegExp(
  String.raw`(?:\brequire(?:Optional)?NativeModule\s*(?:<[^>()]*>)?\s*\(\s*${QUOTE}|\b(?:NativeModulesProxy|NativeModules|modules)\s*(?:\??\.\s*|\[\s*${QUOTE}))(${DESK_NATIVE_MODULES.join("|")})\b`,
  "g",
);

/** Stackra packages that are copied, never depended on. */
const STACKRA_COPIED = /^@stackra\/(peripherals|platform|native-[a-z0-9-]+)(\/|$)/;

/** The entry subpaths of @academorix/peripherals and where they may be imported. */
const ENTRIES = { "/drivers": "home", "/memory": "home-or-test", "/testing": "test" };

export const RULES = {
  "stackra-copy":
    "copy Stackra's peripherals or platform code with a NOTICE (ADR 0052); never depend on it",
  "peripherals-entry":
    "import @academorix/peripherals (the ports); ./drivers and ./memory are for driver homes, ./memory and ./testing for tests",
  "device-module":
    "only a driver home imports a native device module or a card terminal SDK; use the ports",
  "driver-home":
    "reach a driver home through the ports (or its entry where it has one), never a file inside it",
  "native-lookup":
    "only a driver home looks up a desk Expo module (DeskReceiptPrinter, DeskCashDrawer, ...); use the ports",
};

const SKIP_DIRS = new Set([
  "node_modules",
  "dist",
  "build",
  ".turbo",
  ".expo",
  ".next",
  ".open-next",
  ".wrangler",
  "encore.gen",
  "ios",
  "android",
  "coverage",
  "generated",
]);
const CODE = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;

/** Whether `file` (repo-relative, posix) is a test or a test helper. */
export const isTest = (file) =>
  /\.(test|spec)\.[cm]?[jt]sx?$/.test(file) || file.split("/").includes("__tests__");

/** The driver home `file` (repo-relative, posix) sits in, or null. */
export function homeOf(file) {
  return DRIVER_HOMES.find((home) => file === home.dir || file.startsWith(`${home.dir}/`)) ?? null;
}

/** Module specifiers of every `import … from "x"`, `export … from "x"`, `import("x")` and `require("x")`, with their line. */
export function importSpecifiers(source) {
  const out = [];
  const re =
    /(?:\b(?:import|export)\b[^"'`;]*?\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*|^\s*import\s+)["']([^"']+)["']/gm;
  let m;
  while ((m = re.exec(source)))
    out.push({ spec: m[1], line: source.slice(0, m.index).split("\n").length });
  return out;
}

/** Each desk Expo module `source` looks up by name, with its line. */
export function nativeLookups(source) {
  const out = [];
  for (const match of source.matchAll(NATIVE_LOOKUP))
    out.push({ spec: match[1], line: source.slice(0, match.index).split("\n").length });
  return out;
}

/**
 * The `@/` alias base of each app (from its tsconfig `paths`), repo-relative: `apps/<app>` and, in Window B's layout,
 * `apps/<product>/<app>` (ACA-2958 wb3: read one level deep only, no Window B app had an alias, so no `@/` import was
 * resolved and a driver home reached through `@/` passed unseen).
 */
export function appAliases(root) {
  const out = {};
  const apps = path.join(root, "apps");
  if (!fs.existsSync(apps)) return out;
  const dirs = [];
  for (const a of fs.readdirSync(apps, { withFileTypes: true })) {
    if (!a.isDirectory() || a.name === "node_modules") continue;
    dirs.push(a.name);
    for (const b of fs.readdirSync(path.join(apps, a.name), { withFileTypes: true }))
      if (b.isDirectory() && b.name !== "node_modules") dirs.push(`${a.name}/${b.name}`);
  }
  for (const app of dirs) {
    const tsconfig = path.join(apps, app, "tsconfig.json");
    if (!fs.existsSync(tsconfig)) continue;
    const match = /"@\/\*"\s*:\s*\[\s*"([^"]+)"/.exec(fs.readFileSync(tsconfig, "utf8"));
    if (match) out[`apps/${app}`] = path.posix.join(`apps/${app}`, match[1].replace(/\*$/, ""));
  }
  return out;
}

/** The repo-relative path `spec` reaches from `file`, or null for a package import. */
export function resolveTarget(file, spec, aliases) {
  if (spec.startsWith("."))
    return path.posix.normalize(path.posix.join(path.posix.dirname(file), spec));
  if (spec.startsWith("@/")) {
    // the deepest app folder holding the file (apps/<product>/<app> before apps/<product>)
    const app = Object.keys(aliases)
      .filter((dir) => file.startsWith(`${dir}/`))
      .sort((a, b) => b.length - a.length)[0];
    if (app === undefined) return null;
    return path.posix.normalize(path.posix.join(aliases[app], spec.slice(2)));
  }
  return null;
}

/** The findings for one import of `spec` from `file`. */
export function check(file, spec, aliases) {
  const out = [];
  const home = homeOf(file);
  const test = isTest(file);
  if (STACKRA_COPIED.test(spec)) out.push("stackra-copy");
  if (spec.startsWith("@academorix/peripherals/")) {
    const where = ENTRIES[spec.slice("@academorix/peripherals".length)];
    const allowed =
      where === "home"
        ? home !== null
        : where === "home-or-test"
          ? home !== null || test
          : where === "test"
            ? test
            : false;
    if (!allowed) out.push("peripherals-entry");
  }
  if (home === null && !test && DEVICE_MODULES.some((re) => re.test(spec)))
    out.push("device-module");
  const target = resolveTarget(file, spec, aliases);
  if (target !== null) {
    const targetHome = homeOf(target);
    if (targetHome !== null && targetHome !== home && home === null && !test) {
      const bare = target.replace(/\.[cm]?[jt]sx?$/, "");
      const isEntry =
        targetHome.entry && (bare === targetHome.dir || bare === `${targetHome.dir}/index`);
      if (!isEntry) out.push("driver-home");
    }
  }
  return out;
}

function* walk(dir, base) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  for (const e of entries) {
    if (SKIP_DIRS.has(e.name) || e.name.startsWith(".")) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(p, base);
    else if (CODE.test(e.name) && !e.name.endsWith(".d.ts"))
      yield path.relative(base, p).split(path.sep).join("/");
  }
}

/**
 * This check and its test name the rules' specifiers on purpose; on development they lived in tools/scripts, outside
 * ROOTS, and Window B moved them under packages/ (ACA-2958 wb3), so they are not scanned.
 */
export const OWN_FILES = new Set([
  "packages/academorix/cli/src/core/scripts/deploy/check-peripherals-imports.mjs",
  "packages/academorix/cli/__tests__/gen/check-peripherals-imports.test.mjs",
]);

/** Every finding under `root`: [{ file, line, spec, rule }]. */
export function scan(root) {
  const aliases = appAliases(root);
  const out = [];
  for (const top of ROOTS)
    for (const file of walk(path.join(root, top), root)) {
      if (OWN_FILES.has(file)) continue;
      const source = fs.readFileSync(path.join(root, file), "utf8");
      for (const { spec, line } of importSpecifiers(source))
        for (const rule of check(file, spec, aliases)) out.push({ file, line, spec, rule });
      if (homeOf(file) === null && !isTest(file))
        for (const { spec, line } of nativeLookups(source))
          out.push({ file, line, spec, rule: "native-lookup" });
    }
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const i = process.argv.indexOf("--root");
  const root =
    i >= 0
      ? path.resolve(process.argv[i + 1])
      : path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../../../../..");
  const found = scan(root);
  if (process.argv.includes("--json")) console.log(JSON.stringify(found, null, 2));
  else if (found.length === 0)
    console.log(
      "check-peripherals-imports: desk hardware is reached through the peripherals ports only",
    );
  else {
    console.error(
      `check-peripherals-imports: ${found.length} import(s) break the desk hardware rule (ACA-2792)`,
    );
    for (const f of found)
      console.error(`  ${f.file}:${f.line} "${f.spec}" [${f.rule}] ${RULES[f.rule]}`);
  }
  process.exitCode = found.length === 0 ? 0 : 1;
}
