#!/usr/bin/env node
// Oversight bundle-size budget (modelled on console-bundle-budget.mjs). Run after `pnpm --filter @academorix/oversight build`.
//
//   node packages/academorix/cli/bin/academorix.mjs check oversight-bundle-budget            check against the budget (exit 1 if over)
//   node packages/academorix/cli/bin/academorix.mjs check oversight-bundle-budget --report   print sizes only
//   node packages/academorix/cli/bin/academorix.mjs check oversight-bundle-budget --report --dist <dir>   measure another build output
//   node packages/academorix/cli/bin/academorix.mjs check oversight-bundle-budget --lock     set the initial budget to the measured size
//   node packages/academorix/cli/bin/academorix.mjs check oversight-bundle-budget --ratchet  after an Oversight version bump: initial budget -5%
//
// Measures gzip size of the emitted JS and CSS in apps/oversight/oversight/dist/assets (source maps,
// the service worker and workbox runtime excluded). Four numbers:
//   - initial: what the first page load downloads, i.e. the entry script, its modulepreloads
//     and the stylesheets that dist/index.html references. This is the budget users feel.
//   - total: every JS + CSS asset, including route chunks that load on demand. A growth
//     tripwire only: route-level lazy() cannot lower it, so it does not ratchet.
//   - per user (ACA-836): what one member downloads when they read the whole app: the app's code (every chunk
//     that is not a language's strings), English (the fallback of every language) and ONE other language, the
//     worst (biggest) one. It is reported beside the total and does not move any language out of it: the total
//     still counts every language. A language's strings are the chunks the build names
//     `strings-<part>-<language>-<hash>.js` (the core, preloaded for English, and the rest; vite.config.ts
//     `chunkFileNames`, src/build/catalogue-strings.plugin.ts `stringsChunkName`); a build without them has no
//     per-user number.
//   - largest: the single biggest JS chunk.
// The numbers live in oversight-bundle-budget.json (with their history). Same rules as the console
// (ui.md 5g.13): the largest chunk stays under 512 KiB gzip; raise a number only in a reviewed
// change that says why. The build lane runs this after the Oversight build (it is not part of
// `pnpm build` yet because workflows are not edited from the feature branch).
import { readdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";

export const RATCHET = 0.95;

/**
 * The language and part of a strings chunk (`strings-<part>-<language>-<hash>.js`; the hash is the last eight
 * characters, so a language with a dash, `pt-BR`, reads whole), or null for any other file.
 */
export function stringsChunk(name) {
  const m = /^strings-([a-z]+)-(.+)-[A-Za-z0-9_-]{8}\.js$/.exec(name);
  return m ? { part: m[1], lang: m[2] } : null;
}

/**
 * The per-user measure from every asset's gzip size (`sizes`: file name -> bytes): the app's code (all that
 * is not a language's strings), English and the worst other language. `null` when the build has no strings
 * chunks. `languages` lists every language with its strings' size (core and rest together).
 */
export function perUser(sizes) {
  const languages = new Map();
  let code = 0;
  for (const [name, gzip] of sizes) {
    const chunk = stringsChunk(name);
    if (!chunk) code += gzip;
    else languages.set(chunk.lang, (languages.get(chunk.lang) ?? 0) + gzip);
  }
  if (languages.size === 0) return null;
  const english = languages.get("en") ?? 0;
  let worst = { lang: "en", gzip: 0 };
  for (const [lang, gzip] of languages)
    if (lang !== "en" && gzip > worst.gzip) worst = { lang, gzip };
  return {
    code,
    english,
    worst,
    gzip: code + english + worst.gzip,
    languages: [...languages].sort((a, b) => a[0].localeCompare(b[0])),
  };
}

/** The budget after a release: initial -5% once per console version change; otherwise unchanged. */
export function ratchet(budget, version, date) {
  if (budget.version === version) return budget;
  const initialGzip = Math.floor(budget.initialGzip * RATCHET);
  return {
    ...budget,
    version,
    initialGzip,
    history: [
      ...budget.history,
      { version, date, initialGzip, note: `ratchet -5% on release ${version}` },
    ],
  };
}

/**
 * The budget in force on `date`: a `temporary` block (owner-approved, with an end date) holds its limits
 * until that date, then its `restore` values apply again. Extending it means changing `until`.
 */
export function effective(budget, date) {
  const t = budget.temporary;
  if (!t) return budget;
  // Fail closed: a temporary block that cannot say when it ends or what comes back must not keep the raised budget.
  const real = (d) => {
    if (typeof d !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
    const day = new Date(`${d}T00:00:00Z`);
    // Round trip: Date.parse accepts a day that does not exist (2026-02-30 becomes 2 March).
    return !Number.isNaN(day.getTime()) && day.toISOString().slice(0, 10) === d;
  };
  const num = (v) => typeof v === "number" && Number.isFinite(v) && v > 0;
  if (!real(t.until) || !num(t.restore?.initialGzip) || !num(t.restore?.totalGzip))
    throw new Error(
      "temporary budget: `until` must be a YYYY-MM-DD date and `restore` must hold numeric initialGzip and totalGzip",
    );
  if (date <= t.until) return budget;
  return { ...budget, ...t.restore };
}

/** The budget locked to a measured initial size (only ever lowers it). */
export function lock(budget, measuredInitialGzip, date) {
  const initialGzip = Math.ceil(measuredInitialGzip / 1024) * 1024; // round up to whole KiB
  if (initialGzip >= budget.initialGzip) return budget;
  return {
    ...budget,
    initialGzip,
    history: [
      ...budget.history,
      { version: budget.version, date, initialGzip, note: "locked to the measured build" },
    ],
  };
}

const root = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "..",
  "..",
  "..",
  "..",
  "..",
);
const budgetFile = join(
  root,
  "packages",
  "academorix",
  "cli",
  "src",
  "config",
  "check",
  "oversight-bundle-budget.json",
);
const today = () => new Date().toISOString().slice(0, 10);
const save = (b) => writeFileSync(budgetFile, `${JSON.stringify(b, null, 2)}\n`);

function measure() {
  // `--dist <dir>` measures another build output (a comparison build); the default is the app's dist.
  const i = process.argv.indexOf("--dist");
  const dist = i > 0 ? process.argv[i + 1] : join(root, "apps", "oversight", "oversight", "dist");
  const assets = join(dist, "assets");
  if (!existsSync(assets)) {
    console.error(`No build output at ${assets}. Run: pnpm --filter @academorix/oversight build`);
    process.exit(2);
  }
  const files = readdirSync(assets).filter((f) => /\.(js|css)$/.test(f));
  const html = readFileSync(join(assets, "..", "index.html"), "utf8");
  const initialNames = new Set(
    [...html.matchAll(/(?:src|href)="\/assets\/([^"]+\.(?:js|css))"/g)].map((m) => m[1]),
  );
  const m = { files: files.length, initialNames, totalRaw: 0, totalGzip: 0, initialGzip: 0 };
  // Which build this is (`dist/build.json`, written by the app's vite config): one budget serves both modes, the
  // production build being the smaller one, and the log says which was measured.
  try {
    const info = JSON.parse(readFileSync(join(assets, "..", "build.json"), "utf8"));
    m.build = `${info.mode ?? "?"} build ${info.id ?? "?"}`;
  } catch {
    m.build = "build id unknown";
  }
  m.largest = { name: "", gzip: 0 };
  m.sizes = new Map();
  for (const name of files) {
    const buf = readFileSync(join(assets, name));
    const gz = gzipSync(buf, { level: 9 }).length;
    m.sizes.set(name, gz);
    m.totalRaw += buf.length;
    m.totalGzip += gz;
    if (initialNames.has(name)) m.initialGzip += gz;
    if (name.endsWith(".js") && gz > m.largest.gzip) m.largest = { name, gzip: gz };
  }
  m.perUser = perUser(m.sizes);
  return m;
}

function main() {
  const kib = (n) => `${(n / 1024).toFixed(1)} KiB`;
  const STORED = JSON.parse(readFileSync(budgetFile, "utf8"));
  const BUDGET = effective(STORED, today());

  if (process.argv.includes("--ratchet")) {
    const pkg = JSON.parse(
      readFileSync(join(root, "apps", "oversight", "oversight", "package.json"), "utf8"),
    );
    const next = ratchet(STORED, pkg.version, today());
    if (next === STORED) console.log(`oversight ${pkg.version}: budget unchanged.`);
    else {
      save(next);
      console.log(
        `oversight ${pkg.version}: initial budget ${kib(STORED.initialGzip)} -> ${kib(next.initialGzip)}`,
      );
    }
    return 0;
  }

  const m = measure();
  console.log(
    `oversight bundle (${m.build}): ${m.files} files (${m.initialNames.size} in the first load)`,
  );
  console.log(`  initial    gzip ${kib(m.initialGzip)}  (budget ${kib(BUDGET.initialGzip)})`);
  console.log(
    `  total      raw ${kib(m.totalRaw)}  gzip ${kib(m.totalGzip)}  (budget ${kib(BUDGET.totalGzip)})`,
  );
  if (m.perUser) {
    const p = m.perUser;
    console.log(
      `  per user   gzip ${kib(p.gzip)}  (app code ${kib(p.code)} + English ${kib(p.english)} + ${p.worst.lang} ${kib(p.worst.gzip)}, the worst language; the total above still counts every language)`,
    );
    console.log(
      `  languages  ${p.languages.map(([lang, gzip]) => `${lang} ${kib(gzip)}`).join(", ")}`,
    );
  } else console.log("  per user   n/a (no strings chunks in this build)");
  console.log(
    `  largest    ${m.largest.name}  gzip ${kib(m.largest.gzip)}  (budget ${kib(BUDGET.largestChunkGzip)})`,
  );

  if (process.argv.includes("--report")) return 0;
  if (process.argv.includes("--lock")) {
    if (m.initialNames.size === 0) {
      console.error("found no entry assets in dist/index.html");
      return 1;
    }
    const next = lock(STORED, m.initialGzip, today());
    if (next !== STORED) save(next);
    console.log(`initial budget: ${kib(next.initialGzip)}`);
    return 0;
  }

  const failures = [];
  if (m.initialNames.size === 0) failures.push("found no entry assets in dist/index.html");
  if (m.initialGzip > BUDGET.initialGzip)
    failures.push(`initial load gzip ${kib(m.initialGzip)} > ${kib(BUDGET.initialGzip)}`);
  if (m.totalGzip > BUDGET.totalGzip)
    failures.push(`total gzip ${kib(m.totalGzip)} > ${kib(BUDGET.totalGzip)}`);
  if (m.largest.gzip > BUDGET.largestChunkGzip)
    failures.push(
      `largest chunk ${m.largest.name} ${kib(m.largest.gzip)} > ${kib(BUDGET.largestChunkGzip)}`,
    );
  if (failures.length) {
    console.error(`Over budget:\n  - ${failures.join("\n  - ")}`);
    return 1;
  }
  console.log("Within budget.");
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) process.exit(main());
