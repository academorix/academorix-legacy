#!/usr/bin/env node
/*
 * Screens never import fixtures and never call fetch (AGENTS.md rule 1, applied to Oversight).
 *
 *   node scripts/check-no-fixtures.mjs          source: only src/lib/backend.ts may import the
 *                                               fixture or the HTTP adapter; nothing calls fetch,
 *                                               XMLHttpRequest, WebSocket, EventSource or sendBeacon.
 *   node scripts/check-no-fixtures.mjs --dist   build: fails when there is no dist/, when a source
 *                                               map was published in it, and, for a real-server build
 *                                               (VITE_OVERSIGHT_DATA=http, no VITE_OVERSIGHT_MOCK and no VITE_OVERSIGHT_MOCK_SERVICES), when
 *                                               any script holds a string only the fixture has (the
 *                                               sample authorities, officials, academies, the demo's
 *                                               storage key, the fake object store). For the other
 *                                               builds it checks the opposite: the fixture is there,
 *                                               so the check is not blind. The mode is read from the
 *                                               same environment variables the build was made with, or
 *                                               from `--data fixture|http` and `--mock`.
 *   node scripts/check-no-fixtures.mjs --dist --mode production
 *                                               a production build (VITE_OVERSIGHT_MODE=production, also read
 *                                               from the environment) holds nothing of the demo: no fixture
 *                                               string, no demo menu, beta or academy-side string or sentence, no mock
 *                                               flag, no sample crest or portrait, no robots meta tag in the
 *                                               page, and `build.json` says production (`scripts/dist-rules.mjs`
 *                                               is the list; a demo build is checked as above).
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { FIXTURE_ONLY, mockFlags, productionFindings } from "./dist-rules.mjs";
import { demoOnlyPhrases } from "./mode-catalogue.mjs";

const app = join(dirname(fileURLToPath(import.meta.url)), "..");
const ALLOWED = new Set(["src/lib/backend.ts"]);
const ADAPTER =
  /from\s+["']@academorix\/oversight-api\/(fixture|http)["']|import\(\s*["']@academorix\/oversight-api\/(fixture|http)["']\s*\)/;
const DEEP = /["'`][^"'`]*oversight-api\/src\//;
/*
 * The demo-grade device proofs (a signature anyone can write, a keyless handshake code): the package's
 * `demo-proofs` entry may be imported only by `src/demo/device-proofs.ts`, and that file only by `src/main.tsx`,
 * by `import()`, behind `isDemo`, so a production build cannot hold them (`--dist` checks the result too).
 */
/** Any way of naming the entry or the fixture file: a package or a relative path, any quote, import, export-from, import() or require. */
const DEMO_PROOFS =
  /(?:from\s*|import\s*\(\s*|import\s+|require\s*\(\s*)["'`][^"'`]*demo-proofs[^"'`]*["'`]/;
const DEVICE_PROOFS =
  /(?:from\s*|import\s*\(\s*|import\s+|require\s*\(\s*)["'`][^"'`]*device-proofs[^"'`]*["'`]/;
/*
 * The demo's own files (VITE_OVERSIGHT_MODE=demo). They are reached only through the `isDemo` branches of
 * `app.tsx` and `components/app-shell.tsx`, by a dynamic import: a static import of one from anywhere else would
 * pull the demo into a production build. The hooks of the demo (the sample sign-in, the invitation code, the
 * demo extension, the sample academy owners) are used only inside them.
 */
const DEMO_FILE = new RegExp(
  "^src/(components/(demo-menu|academy-side-kit)|screens/(demo-access|demo-sign-in|academy-side-[a-z]+)|lib/demo-gate)\\.tsx?$",
);
const DEMO_IMPORT =
  /(?:from\s+|import\(\s*)["'][^"']*\/(demo-menu|academy-side-kit|demo-access|demo-sign-in|academy-side-[a-z]+|demo-gate)["']/;
const DEMO_HOOK =
  /\b(useDemo|useAcademyViewers|useStartSignIn|useStartEmailSignIn|useRedeemBetaCode|useAskForAccess)\b\s*\(/;
/** The two files that may name a demo file, and only to load it behind `isDemo`. */
const DEMO_LOADERS = new Set(["src/app.tsx", "src/components/app-shell.tsx"]);
const NETWORK =
  /\bfetch\s*\(|\bXMLHttpRequest\b|\bnew\s+WebSocket\b|\bnew\s+EventSource\b|\bsendBeacon\s*\(/;

function files(dir, match = /\.(ts|tsx)$/) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...files(p, match));
    else if (match.test(name) && !name.endsWith(".test.ts")) out.push(p);
  }
  return out;
}

const argAfter = (flag) => {
  const at = process.argv.indexOf(flag);
  return at >= 0 ? process.argv[at + 1] : undefined;
};

if (process.argv.includes("--dist")) {
  const dist = argAfter("--dist-dir") ?? join(app, "dist");
  if (!existsSync(dist)) {
    console.error("check-no-fixtures: no dist/ (run the build first)");
    process.exit(1);
  }
  const maps = files(dist, /\.map$/);
  if (maps.length) {
    console.error(
      `check-no-fixtures: ${maps.length} source map(s) in dist/ (the demo address is public)`,
    );
    process.exit(1);
  }
  const appMode = argAfter("--mode") ?? process.env.VITE_OVERSIGHT_MODE ?? "demo";
  if (appMode === "production") {
    // The real front end: nothing of the demo, whatever else was set when it was built.
    const scripts = files(dist, /\.(m?js)$/).map((f) => ({
      name: relative(dist, f),
      text: readFileSync(f, "utf8"),
    }));
    const publicFiles = files(dist, /./).map((f) => relative(dist, f).split("\\").join("/"));
    const read = (name) => {
      try {
        return readFileSync(join(dist, name), "utf8");
      } catch {
        return null;
      }
    };
    // The sentences only the demo says, in the two languages the product is written in.
    const locales = join(app, "../../packages/figentra/i18n/locales");
    const demoPhrases = ["en", "ar"].flatMap((code) =>
      demoOnlyPhrases(JSON.parse(readFileSync(join(locales, code, "oversight.json"), "utf8"))),
    );
    const buildText = read("build.json");
    const findings = productionFindings({
      scripts,
      publicFiles,
      html: read("index.html") ?? "",
      build: buildText ? JSON.parse(buildText) : null,
      flags: mockFlags(process.env, process.argv),
      demoPhrases,
    });
    if (findings.length) {
      console.error("check-no-fixtures: the production build holds the demo:");
      for (const f of findings) console.error(`  ${f}`);
      process.exit(1);
    }
    console.log(
      `check-no-fixtures: dist ok (production, nothing of the demo in ${scripts.length} scripts)`,
    );
    process.exit(0);
  }
  const data = argAfter("--data") ?? process.env.VITE_OVERSIGHT_DATA ?? "fixture";
  const mock =
    process.argv.includes("--mock") ||
    process.env.VITE_OVERSIGHT_MOCK === "1" ||
    // The hybrid (dev / e2e): the mock server answers the oversight service in the page.
    Boolean(process.env.VITE_OVERSIGHT_MOCK_SERVICES);
  const scripts = files(dist, /\.(m?js)$/);
  const holding = (needle) =>
    scripts.filter((f) => readFileSync(f, "utf8").includes(needle)).map((f) => relative(dist, f));
  if (data === "http" && !mock) {
    const leaks = FIXTURE_ONLY.flatMap((needle) =>
      holding(needle).map((f) => `${f} holds "${needle}"`),
    );
    if (leaks.length) {
      console.error("check-no-fixtures: the real-server build holds fixture code:");
      for (const l of leaks) console.error(`  ${l}`);
      process.exit(1);
    }
    console.log(
      `check-no-fixtures: dist ok (real server, no fixture in ${scripts.length} scripts)`,
    );
  } else {
    // The fixture (or the mock server behind the mock flag) must be there, or this check sees nothing.
    if (holding("auth_nysa").length === 0) {
      console.error(
        `check-no-fixtures: a ${data === "http" ? "mock" : "fixture"} build holds no fixture: the check cannot see (is the list of strings stale?)`,
      );
      process.exit(1);
    }
    if (data === "http" && mock)
      console.warn(
        "check-no-fixtures: dist ok, but this is a MOCK build (VITE_OVERSIGHT_MOCK=1): never deploy it",
      );
    else console.log("check-no-fixtures: dist ok (fixture build)");
  }
  process.exit(0);
}

const findings = [];
for (const file of files(join(app, "src"))) {
  const rel = relative(app, file);
  const lines = readFileSync(file, "utf8").split("\n");
  lines.forEach((line, i) => {
    const at = `${rel}:${i + 1}`;
    if (ADAPTER.test(line) && !ALLOWED.has(rel))
      findings.push(
        `${at}: imports an adapter; only src/lib/backend.ts may. Use the hooks of @academorix/oversight-api/react.`,
      );
    if (!DEMO_FILE.test(rel) && !/^\s*(\/\/|\*|\/\*)/.test(line)) {
      if (DEMO_HOOK.test(line))
        findings.push(
          `${at}: a demo hook outside the demo's own files; production never reaches it.`,
        );
      const imported = DEMO_IMPORT.exec(line)?.[1];
      if (
        imported &&
        !(DEMO_LOADERS.has(rel) && /import\(/.test(line)) &&
        !(rel === "src/app.tsx" && imported === "demo-gate")
      )
        findings.push(
          `${at}: imports the demo's ${imported}; only app.tsx and app-shell.tsx load a demo file, by import(), behind isDemo.`,
        );
    }
    if (!/^\s*(\/\/|\*|\/\*)/.test(line)) {
      if (DEMO_PROOFS.test(line) && rel !== "src/demo/device-proofs.ts")
        findings.push(
          `${at}: imports the demo-grade proofs; only src/demo/device-proofs.ts may, so a production build cannot.`,
        );
      if (DEVICE_PROOFS.test(line) && !(rel === "src/main.tsx" && /import\(/.test(line)))
        findings.push(
          `${at}: names the demo's device proofs; only src/main.tsx loads them, by import(), behind isDemo.`,
        );
    }
    if (DEEP.test(line))
      findings.push(`${at}: deep import into the package's src/; import it by its exports.`);
    if (NETWORK.test(line) && !/^\s*(\/\/|\*|\/\*)/.test(line))
      findings.push(`${at}: calls the network; a screen reads and writes through the hooks only.`);
  });
}
if (findings.length) {
  console.error(`check-no-fixtures: ${findings.length} finding(s)`);
  for (const f of findings) console.error(`  ${f}`);
  process.exit(1);
}
console.log("check-no-fixtures: ok");
