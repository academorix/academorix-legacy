#!/usr/bin/env node
/*
 * Native review packs (ACA-2753): `pnpm --filter @academorix/i18n review-pack`, or
 * `node scripts/review-pack.mjs [--out DIR] [--lang de,tr]`.
 *
 * Writes `<out>/<language>.csv` for every language whose review record is not native
 * (`definitions/locales.ts`; read from the records, never a list here) and `<out>/README.md` for
 * the reviewers. Default `<out>` is `.generated/i18n-review` at the repo root, which git ignores.
 * `--lang` writes only those languages (each must have a pack) and leaves the other files alone;
 * without it, a pack left over from a language that has since gone native is deleted.
 *
 * Each pack covers the product catalogues (`locales/<code>.json` against `locales/en.json`:
 * console, mobile and shared keys) and the landing's dictionaries (`apps/academorix/landing/public/i18n`). The
 * kind of a row comes from the repo's own classifiers (`check.config.json` `legalTexts` and
 * `fallbackToEnglish`, `legal-detector.json`, the family consent keys, and the landing's
 * `LANDING_LEGAL_TEXTS`), the place from the source files that pass the key to `t()`.
 *
 * Reads files of this repository only: no network, no clock, no account, no personal data. The same
 * tree gives the same bytes. The pure part is `src/check/review-pack.ts` (tested there). Needs
 * Node's type transform and re-runs itself with it when started without (as
 * `apps/academorix/landing/scripts/land-legal.mjs` does).
 */
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SELF = fileURLToPath(import.meta.url);
const pkg = join(dirname(SELF), "..");
const root = join(pkg, "..", "..", "..");
const TRANSFORM = "--experimental-transform-types";

/** The repo-relative files that can pass a key to `t()`: the shell trees and key directories of check.config.json. */
function sourceFiles(config) {
  const dirs = [
    ...(config.shellDirs ?? []),
    ...(config.keyDirs ?? []).filter((d) => !d.source).map((d) => d.dir),
  ];
  const out = new Set(config.shellFiles ?? []);
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      if (name === "node_modules" || name.startsWith(".")) continue;
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.tsx?$/.test(name) && !/\.(test|spec)\.tsx?$|\.d\.ts$/.test(name))
        out.add(relative(root, p).split("\\").join("/"));
    }
  };
  for (const dir of dirs) if (existsSync(join(root, dir))) walk(join(root, dir));
  return [...out].filter((f) => existsSync(join(root, f))).sort();
}

async function main() {
  const args = process.argv.slice(2);
  const flag = (name) => {
    const i = args.indexOf(`--${name}`);
    return i === -1 ? undefined : args[i + 1];
  };
  const out = resolve(flag("out") ?? join(root, ".generated", "i18n-review"));
  const only = flag("lang")?.split(",").filter(Boolean);

  await import("../../../academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs");
  const [{ ACADEMORIX_LOCALES }, pack, check, detector, domain, web] = await Promise.all([
    import("../src/core/definitions/locales.ts"),
    import("../src/core/check/review-pack.ts"),
    import("../src/core/check/check.ts"),
    import("../src/core/check/legal-detector.ts"),
    import("@academorix/domain"),
    import(join(root, "apps", "academorix", "landing", "scripts", "land-legal.mjs")),
  ]);

  const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));
  const config = readJson(join(pkg, "check.config.json"));
  const source = readJson(join(pkg, config.source));
  const catalogs = {};
  for (const code of ACADEMORIX_LOCALES.codes) {
    const file = join(pkg, "locales", `${code}.json`);
    if (existsSync(file)) catalogs[code] = readJson(file);
  }

  // Which keys each source file passes to t(): the place a reviewer finds the text.
  const usage = Object.create(null);
  for (const file of sourceFiles(config))
    for (const key of check.usedKeys(readFileSync(join(root, file), "utf8")))
      (usage[key] ??= []).push(file);

  // The landing: its content snapshot, its classifier and its on-demand dictionaries.
  const L = await web.landingLegal();
  const texts = L.LANDING_LEGAL_TEXTS;
  const patterns = texts.patterns.map((p) => ({ re: new RegExp(p.match), why: p.why }));
  const dictionaries = {};
  const dictDir = join(root, "apps", "academorix", "landing", "public", "i18n");
  for (const name of readdirSync(dictDir).sort())
    if (name.endsWith(".json"))
      dictionaries[name.slice(0, -".json".length)] = readJson(join(dictDir, name)).strings;
  const landing = {
    strings: L.snapshotStrings().map((s) => ({
      key: s.key,
      text: s.text,
      pinned: s.pinned,
      hostingClaim: s.hostingClaim,
      legal: s.legal,
    })),
    isLegalKey: L.isLandingLegalKey,
    legalReason: (key) =>
      Object.hasOwn(texts.keys, key)
        ? texts.keys[key]
        : (patterns.find((p) => p.re.test(key))?.why ?? null),
    dictionaries,
  };

  const { packs, readme } = pack.buildPacks({
    records: ACADEMORIX_LOCALES,
    source,
    catalogs,
    rules: {
      legal: config.legalTexts,
      hosting: {
        keys: config.fallbackToEnglish?.keys ?? [],
        pattern: config.fallbackToEnglish?.pattern ?? null,
      },
      detector: detector.parseLegalReview(readJson(join(pkg, "legal-detector.json"))),
      consentKeys: Object.values(domain.FAMILY_CONSENT_WORDING_KEYS),
    },
    usage,
    landing,
    only,
  });

  mkdirSync(out, { recursive: true });
  if (!only) {
    const keep = new Set(packs.map((p) => `${p.locale}.csv`));
    for (const name of readdirSync(out))
      if (name.endsWith(".csv") && !keep.has(name)) unlinkSync(join(out, name));
  }
  for (const p of packs) {
    writeFileSync(join(out, `${p.locale}.csv`), p.csv);
    const count = (kind) => p.rows.filter((r) => r.kind === kind).length;
    console.log(
      `${p.locale.padEnd(8)} ${String(p.rows.length).padStart(6)} rows  legal ${count("legal")}, consent ${count("consent")}, hosting_claim ${count("hosting_claim")}, ui ${count("ui")}`,
    );
  }
  writeFileSync(join(out, "README.md"), readme);
  console.log(`${packs.length} pack(s) and README.md in ${relative(process.cwd(), out) || "."}`);
}

if (process.execArgv.includes(TRANSFORM)) {
  try {
    await main();
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  }
} else {
  // Same rule as land-legal.mjs: the pinned Node has the flag; a newer one runs on mise's.
  const flags = [TRANSFORM, "--no-warnings=ExperimentalWarning"];
  const pinned = process.allowedNodeEnvironmentFlags.has(TRANSFORM);
  const args = [...flags, SELF, ...process.argv.slice(2)];
  const r = pinned
    ? spawnSync(process.execPath, args, { stdio: "inherit" })
    : spawnSync("mise", ["exec", "--", "node", ...args], { stdio: "inherit" });
  process.exit(r.status ?? 1);
}
