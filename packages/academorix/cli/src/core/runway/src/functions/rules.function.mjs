// The project-level rules of the runway standard: root file, accounts, region and data class, needs, image pins,
// managed services and derived triggers (contract: cbc6fc6270:docs/plans/runway-standard-implementation-2026-11-17.md, section 4).
// Library, not run by hand: check-runway.mjs calls it after its own rules (R1 to R12):
//
//   import { runRules } from "../../tools/runway/src/rules.mjs";
//   const { errors, warnings } = runRules({ root, units, rootFile, today });
//
//   R0  E  the root file parses and validates; a tree with version 2 units but no root file is an error
//   A1  E  AWS staging / production environment: account is one the root allows for that environment
//   A2  E  AWS dev / preview / demo / ci environment: account is one the root lists for it, never a staging or production one
//   A3  W  account alias not defined in the root; AWS aliases with no id (one summary); an id written in a unit file;
//       E  two aliases with one id; a confirmed AWS alias with no id; the id copies in infra configs differ from the root's `ks`
//   A4  E  an environment's account belongs to the provider its kind implies; an Encore environment may instead name a
//          gcp account (Encore Cloud deploying into that Google Cloud project) when the root's environments.<env>.gcp lists it
//   A5  W  Encore Cloud staging / production while the root's `legacy.encore-cloud` declares that path (or an
//          environment says state: legacy); E on and from the root's `errorAfter` date
//   A6  E  an AWS environment names no account
//   D1  E  personal / special data only in the root's regions (or a named exception); edge / none only for data none; W region unknown
//   D2  E  data other than none needs a backup (on the unit, or on the component)
//   D3  E  `needs[].provided-by`, `uses[]` and the root's `shared:` entries all resolve
//   D4  E  an image's tag and digest equal the ones in infra/platform/src/constructs/images.ts (skipped when absent)
//   M1  E  a `managed:` entry with data other than none has a backup; W an unknown region on personal data
//   T1  W  derived triggers differ from `legacy.triggers` (needs ./derive.function.mjs; skipped when it is missing)
//   T2  E  dependency closure: a unit with a package.json reads (relative import, `new URL(.., import.meta.url)`, a `../` path in a
//          package.json script) a file outside its own folders that no derived trigger covers, or imports a workspace package that
//          is not in its dependency closure; the fix is `paths.extra` (a unit that does not rebuild on its real inputs ships stale)
//   E1  E  edge: one host, one owner (ADR 0084 section 9.2): two units claim one host, family, route pattern or catch-all in
//          an environment, or a wildcard of one unit covers another unit's host without an `except` entry
//   E2  E  edge: the declarations make sense (a fallback Worker no unit targets, an owned route of an app whose Worker is
//          missing, a cache rule on an authenticated path, hosts without an `app`)
//   E3  W  edge: a hand-written host list still stands (report only until the production switch commit, section 9.5)
//   O1  E  monitoring (ADR 0084 section 12.4): a unit serves a host in a staging* or production* environment and declares no
//          `monitoring.health`, unless `optOut.health` gives a written reason
//   O2  E  monitoring: a cron in the unit's code (Encore CronJob, wrangler triggers.crons) has no heartbeat and no `heartbeat: none`
//          entry with a written reason; an entry names a cron the code does not have, or one cron twice
//   O3  E  monitoring: a declaration is wrong (a secret value instead of a name, a non-https URL, one monitor key or heartbeat
//          secret claimed by two units, a keyword check without its keyword)
//   O4  W  monitoring: the plan holds more Better Stack monitors than the free plan's 10 (what to keep, drop or merge)
//   O1 to O4 apply once any unit declares a `monitoring:` block (the repository's units do).
//   P1  E  a unit names a `product` that is not in the root's `products` list (a missing or empty product is allowed); a duplicate in the list
//   S0     `withoutImageDigests`: a `sha256:` + 64 hex image digest is not a secret (used by check-runway's R10)
//
// Findings are { id, file, message }. Reads files only; nothing is changed, deployed or called over the network.

import { readFileSync, statSync } from "node:fs";
import { join, posix, resolve } from "node:path";

import {
  listFiles,
  loadSchema,
  matchesAny,
  validate,
} from "../../functions/runway-lib.function.mjs";
import { edgeFindings, edgeUnits, handHostLists } from "./edge.function.mjs";
import { monitoringFindings } from "./monitoring.function.mjs";

// T1 and T2 need worker D's derive.mjs; without it (not written yet, or broken) only they are skipped.
let deriveTriggers = null;
let workspacePackages = null;
try {
  ({ deriveTriggers, workspacePackages } = await import("./derive.function.mjs"));
} catch {
  /* T1 and T2 skipped */
}

const ROOT_FILE = "runway.yaml";
const IMAGES_TS = "infra/platform/src/constructs/images.ts";
// Files that carry a copy of the KS account id (A3).
const ID_COPIES = ["infra/platform/src/config.ts", ".github/workflows/infra-platform.yml"];
const STRICT = ["staging", "production"]; // logical environments that only the KS account may serve
const IMAGE_DIGEST = /sha256:[0-9a-f]{64}/g;
const TWELVE_DIGITS = /(?<!\d)\d{12}(?!\d)/g;

/** S0: `text` with every `sha256:<64 hex>` image digest replaced, so R10 does not call it a secret. */
export const withoutImageDigests = (text) => text.replace(IMAGE_DIGEST, "sha256:<digest>");

const read = (root, rel) => {
  try {
    return readFileSync(join(root, rel), "utf8");
  } catch {
    return null;
  }
};

const logicalOf = (key) => key.replace(/-aws$/, "");
const names = (list, max = 6) =>
  list.length > max
    ? `${list.slice(0, max).join(", ")} and ${list.length - max} more`
    : list.join(", ");

/** The provider an environment's account must belong to (A4), from the unit's kind; null when it cannot be told. */
export function impliedProvider(kind, runtime, envKey) {
  switch (kind) {
    case "encore-service-group":
      return envKey.endsWith("-aws") ? "aws" : "encore";
    case "cloudflare-worker":
      return "cloudflare";
    case "expo-app":
      return "expo";
    case "cdk-app":
    case "container":
      return "aws";
    case "external":
      return runtime === "sanity" ? "sanity" : runtime === "tauri" ? "cloudflare" : null;
    default:
      return null;
  }
}

/** Every environment of a unit and of its components, with where it sits in the file and its provider. */
function environmentsOf(u) {
  const d = u.doc;
  const out = [];
  for (const [key, env] of Object.entries(d.environments ?? {}))
    out.push({
      file: u.file,
      where: `environments.${key}`,
      key,
      env,
      provider: impliedProvider(d.kind, d.runtime, key),
      kind: d.kind,
      owner: d,
    });
  for (const [cn, c] of Object.entries(d.components ?? {}))
    for (const [key, env] of Object.entries(c.environments ?? {}))
      out.push({
        file: u.file,
        where: `components.${cn}.environments.${key}`,
        key,
        env,
        provider: "aws", // components are CDK stacks
        kind: c.kind,
        owner: c,
      });
  return out;
}

/**
 * Run the rules.
 *   root      repository root (for images.ts, the id copies and the unit files' text)
 *   units     loadUnits() output: { file, dir, doc } | { file, dir, error }
 *   rootFile  loadRoot() output: { file, doc } | { file, error } | null
 *   today     a Date; A5 turns into an error on and from the root's `errorAfter` (default: now)
 */
export function runRules({ root, units = [], rootFile = null, today = new Date() } = {}) {
  const abs = resolve(root ?? process.cwd());
  const errors = [];
  const warnings = [];
  const error = (id, file, message) => errors.push({ id, file, message });
  const warn = (id, file, message) => warnings.push({ id, file, message });

  const v2Any = units.filter((u) => u.doc?.version === 2);
  const v2Schema = loadSchema(abs, "unit-v2");
  const v2 = v2Any.filter((u) => validate(u.doc, v2Schema).length === 0); // R1 reports the invalid ones

  // ---- R0: the root file.
  let rootOk = false;
  if (!rootFile) {
    if (v2Any.length)
      error(
        "R0",
        ROOT_FILE,
        `${v2Any.length} unit file${v2Any.length === 1 ? " is" : "s are"} version 2 but the tree has no root runway.yaml; add it (schema packages/academorix/cli/src/config/runway/runway.root.schema.json)`,
      );
  } else if (rootFile.error) {
    error("R0", rootFile.file, `does not parse as YAML (${rootFile.error}); fix the syntax`);
  } else {
    const problems = validate(rootFile.doc, loadSchema(abs, "root"));
    for (const p of problems)
      error(
        "R0",
        rootFile.file,
        `${p} (see packages/academorix/cli/src/config/runway/runway.root.schema.json)`,
      );
    rootOk = problems.length === 0;
  }

  // ---- Rules that need no root file.
  const closure = closureContext(abs, v2);
  for (const u of v2) {
    checkBackups(u, error);
    checkImages(abs, u, error);
    checkTriggers(abs, u, warn);
    if (closure) checkClosure(closure, u, error);
  }

  // E1, E2: what each unit needs from the edge (ADR 0084 section 9); E3: the hand lists the generated table replaces.
  for (const f of edgeFindings(v2)) error(f.id, f.file, f.message);
  if (edgeUnits(v2).length > 0)
    for (const h of handHostLists(abs))
      warn(
        "E3",
        h.file,
        `still a hand-written host list (${h.literals} hostname literal${h.literals === 1 ? "" : "s"}${h.constants.length ? `; ${h.constants.join(", ")}` : ""}); it goes when its environment switches to the generated table (ADR 0084 section 11, wave E)`,
      );
  // O1 to O4: what watches each unit (ADR 0084 section 12): health checks, a heartbeat or a written opt-out per cron.
  for (const f of monitoringFindings(v2, { root: abs }))
    (f.level === "warn" ? warn : error)(f.id, f.file, f.message);
  if (!rootOk) return { errors, warnings };

  const r = rootFile.doc;
  const accounts = r.accounts;
  const allowed = (logical) => r.environments?.[logical]?.aws ?? [];
  const reserved = new Set(STRICT.flatMap(allowed)); // aliases that serve staging or production

  checkAccountsInRoot(abs, r, rootFile.file, units, error, warn);

  // P1: a unit's `product` is one of the root's `products`; the list has no duplicates.
  const products = r.products ?? [];
  for (const name of new Set(products.filter((n, i) => products.indexOf(n) !== i)))
    error(
      "P1",
      rootFile.file,
      `products lists "${name}" more than once; each product appears once`,
    );
  for (const u of v2) {
    const product = u.doc.product;
    if (typeof product === "string" && product !== "" && !products.includes(product))
      error(
        "P1",
        u.file,
        `product "${product}" is not in the root file's products (${products.join(", ") || "none listed"}); add it there or fix the name`,
      );
  }
  checkRootManaged(r, rootFile.file, error, warn);
  checkRegionOf({
    entries: Object.entries(r.managed ?? {}).map(([n, m]) => ({
      file: rootFile.file,
      label: `managed.${n}`,
      data: m.data,
      region: m.region,
      exception: m.exception,
      managed: true,
    })),
    root: r,
    error,
    warn,
  });

  // D3 root side: `shared` entries point at an existing unit and component.
  const byUnit = new Map(
    units.filter((u) => typeof u.doc?.unit === "string").map((u) => [u.doc.unit, u]),
  );
  for (const [name, s] of Object.entries(r.shared ?? {})) {
    const target = byUnit.get(s.unit);
    if (!target)
      error(
        "D3",
        rootFile.file,
        `shared.${name} points at unit ${s.unit}, which no runway.yaml defines`,
      );
    else if (!target.doc.components?.[s.component])
      error(
        "D3",
        rootFile.file,
        `shared.${name} points at component ${s.component}, which unit ${s.unit} (${target.file}) does not define`,
      );
  }

  const known = new Set([...Object.keys(r.shared ?? {}), ...Object.keys(r.managed ?? {})]);
  const regionEntries = [];

  for (const u of v2) {
    const d = u.doc;
    const where = new Set();

    // A rules, per environment (unit and component).
    for (const rec of environmentsOf(u)) {
      const { env, key, provider } = rec;
      const logical = logicalOf(key);
      const account = env.account;

      if (account !== undefined && !accounts[account]) {
        const tag = `${u.file}\0${account}`;
        if (!where.has(tag)) {
          where.add(tag);
          warn(
            "A3",
            u.file,
            `${rec.where}.account "${account}" is not defined in the root file's accounts; add it there or fix the alias`,
          );
        }
      }
      // Encore Cloud can deploy into a Google Cloud project the root names (production-gcp in Doha): an Encore
      // environment may name a gcp account, but only one the root's environments.<logical>.gcp lists for it.
      const encoreOnGcp =
        provider === "encore" && accounts[account]?.provider === "gcp" && account !== undefined;
      if (encoreOnGcp && !(r.environments[logical]?.gcp ?? []).includes(account))
        error(
          "A4",
          u.file,
          `${rec.where}.account "${account}" is a gcp account, but the root's environments.${logical}.gcp does not list it (${names(r.environments[logical]?.gcp ?? []) || "none"})`,
        );
      if (
        account !== undefined &&
        accounts[account] &&
        provider &&
        !encoreOnGcp &&
        accounts[account].provider !== provider
      )
        error(
          "A4",
          u.file,
          `${rec.where}.account "${account}" belongs to ${accounts[account].provider}, but a ${rec.kind} environment here runs on ${provider}; use a ${provider} account`,
        );

      if (provider === "aws") {
        if (account === undefined)
          error(
            "A6",
            u.file,
            `${rec.where} runs on AWS but names no account; add account: <alias> from the root file`,
          );
        else if (STRICT.includes(logical)) {
          if (!allowed(logical).includes(account))
            error(
              "A1",
              u.file,
              `${rec.where}.account "${account}" is not allowed for ${logical}: the root's environments.${logical}.aws lists ${names(allowed(logical)) || "none"}`,
            );
        } else if (reserved.has(account))
          error(
            "A2",
            u.file,
            `${rec.where}.account "${account}" is reserved for staging and production; ${logical} must use ${names(allowed(logical)) || "an account the root lists for it"}`,
          );
        else if (!allowed(logical).includes(account))
          error(
            "A2",
            u.file,
            `${rec.where}.account "${account}" is not in the root's environments.${logical}.aws (${names(allowed(logical)) || "none"})`,
          );
      }

      // A5: the Encore Cloud legacy path (staging / production only; dev and preview stay on Encore Cloud by design).
      // Encore Cloud staging / production are legacy only while the root declares it: since 1 Dec (CTO) Encore
      // Cloud runs them inside our own GCP projects, and the root has no legacy.encore-cloud block.
      if (
        d.kind === "encore-service-group" &&
        (env.state === "legacy" ||
          (account === "encore-cloud" &&
            STRICT.includes(logical) &&
            r.legacy?.["encore-cloud"] !== undefined))
      ) {
        const ends = r.legacy?.["encore-cloud"]?.endsWhen ?? env.endsWhen ?? "no end is stated";
        const after = r.legacy?.["encore-cloud"]?.errorAfter;
        // errorAfter is the first day the warning is an error (the owner's cut-off, before the go or no-go).
        const past = after !== undefined && today.toISOString().slice(0, 10) >= after;
        const msg = `${rec.where} is on the legacy path (Encore Cloud); it ends when ${ends}${after ? ` (an error from ${after})` : ""}`;
        if (past) error("A5", u.file, msg);
        else warn("A5", u.file, msg);
      }

      regionEntries.push({
        file: u.file,
        label: `${rec.where}`,
        data: env.data,
        region: env.region,
        exception: env.exception ?? rec.owner.exception,
        managed: false,
      });
    }

    // D3: needs and uses, for the unit and for each component.
    const needSets = [{ label: "", needs: d.needs, comps: d.components }].concat(
      Object.entries(d.components ?? {}).map(([cn, c]) => ({
        label: `components.${cn}.`,
        needs: c.needs,
        comps: d.components,
      })),
    );
    for (const { label, needs, comps } of needSets)
      (needs ?? []).forEach((n, i) => {
        const by = n["provided-by"];
        const at = `${label}needs[${i}]`;
        if (by.startsWith("root:")) {
          if (!known.has(by.slice(5)))
            error(
              "D3",
              u.file,
              `${at}.provided-by ${by}: no "${by.slice(5)}" in the root file's shared or managed blocks`,
            );
        } else if (by.startsWith("component:")) {
          if (!comps?.[by.slice(10)])
            error(
              "D3",
              u.file,
              `${at}.provided-by ${by}: this unit has no component "${by.slice(10)}"`,
            );
        } else if (by === "encore" && d.kind !== "encore-service-group")
          error(
            "D3",
            u.file,
            `${at}.provided-by encore: only an encore-service-group unit can lean on Encore, this one is ${d.kind}`,
          );
      });
    for (const name of d.uses ?? [])
      if (!known.has(name))
        error(
          "D3",
          u.file,
          `uses "${name}": no such name in the root file's shared or managed blocks`,
        );
  }

  checkRegionOf({ entries: regionEntries, root: r, error, warn });

  // A3: an account id written in a unit file (ids live in the root file).
  const ids = new Map(); // id -> alias
  for (const [alias, a] of Object.entries(accounts)) if (a.id) ids.set(a.id, alias);
  if (ids.size)
    for (const u of units) {
      const text = read(abs, u.file);
      if (text === null) continue;
      const hit = [...new Set(text.match(TWELVE_DIGITS) ?? [])].filter((n) => ids.has(n));
      for (const n of hit)
        warn(
          "A3",
          u.file,
          `writes the id of account "${ids.get(n)}"; ids live in the root file, use the alias`,
        );
    }

  return { errors, warnings };
}

// ---------------------------------------------------------------------------------------------
// Pieces

/** D2: data other than none needs a backup (unit, or the component when the unit has components). */
function checkBackups(u, error) {
  const d = u.doc;
  const hasData = (envs) =>
    Object.entries(envs ?? {})
      .filter(([, e]) => e.data && e.data !== "none")
      .map(([k]) => k);
  const comps = Object.entries(d.components ?? {});
  const unitData = hasData(d.environments);
  if (unitData.length && !d.backup && !comps.length)
    error(
      "D2",
      u.file,
      `environments ${names(unitData)} hold data other than none but no backup is declared; add backup: { what, every }`,
    );
  for (const [cn, c] of comps) {
    const compData = hasData(c.environments);
    if (compData.length && !c.backup && !d.backup)
      error(
        "D2",
        u.file,
        `components.${cn} holds data other than none (${names(compData)}) but declares no backup; add components.${cn}.backup`,
      );
  }
}

/** D4: tag and digest of an image equal the pin in images.ts (skipped when the file or the image is absent). */
function checkImages(abs, u, error) {
  const pins = new Map(); // name -> { tag, digest }, read lazily
  const text = read(abs, IMAGES_TS);
  if (text === null) return;
  const re = /["'`]([A-Za-z0-9._/-]+):([A-Za-z0-9._-]+)@(sha256:[0-9a-f]{64})["'`]/g;
  for (const m of text.matchAll(re)) pins.set(m[1], { tag: m[2], digest: m[3] });
  const images = [];
  if (u.doc.image) images.push(["image", u.doc.image]);
  for (const [cn, c] of Object.entries(u.doc.components ?? {}))
    if (c.image) images.push([`components.${cn}.image`, c.image]);
  for (const [where, img] of images) {
    const pin = pins.get(img.name);
    if (!pin) continue;
    if (pin.tag !== img.tag)
      error(
        "D4",
        u.file,
        `${where} ${img.name} has tag ${img.tag}, but ${IMAGES_TS} pins ${pin.tag}; change both in one pull request`,
      );
    if (pin.digest !== img.digest)
      error(
        "D4",
        u.file,
        `${where} ${img.name} has a digest that differs from the one in ${IMAGES_TS}; change both in one pull request`,
      );
  }
}

/** T1: the derived trigger set against `legacy.triggers`. */
function checkTriggers(abs, u, warn) {
  const legacy = u.doc.legacy?.triggers;
  if (!deriveTriggers || !Array.isArray(legacy)) return;
  let derived;
  try {
    const res = deriveTriggers(abs, u.doc);
    derived = new Set([...(res?.globs ?? []), ...(res?.extra ?? [])]);
  } catch {
    return;
  }
  const mine = new Set(legacy);
  // A folder glob nested with a folder glob of the other side, either way round, is covered, not different
  // (the desktop shell's `apps/academorix/console/src-tauri/**` sits inside the old `apps/academorix/console/**`; the old `apps/**`
  // holds the derived `apps/app/**`).
  const nested = (a, b) => a.endsWith("/**") && b.endsWith("/**") && a.startsWith(b.slice(0, -2));
  const covers = (set, g) => set.has(g) || [...set].some((h) => nested(g, h) || nested(h, g));
  const onlyLegacy = [...mine].filter((g) => !covers(derived, g));
  const onlyDerived = [...derived].filter((g) => !covers(mine, g));
  if (onlyLegacy.length || onlyDerived.length)
    warn(
      "T1",
      u.file,
      `derived triggers differ from legacy.triggers: ${onlyLegacy.length ? `only legacy.triggers has ${names(onlyLegacy)}` : ""}${onlyLegacy.length && onlyDerived.length ? "; " : ""}${onlyDerived.length ? `only the derived set has ${names(onlyDerived)}` : ""}`,
    );
}

// ---------------------------------------------------------------------------------------------
// T2: the dependency closure

const T2_MAX_LINES = 20; // per unit; the rest is counted
const T2_MAX_BYTES = 1024 * 1024;
const T2_SKIP_DIRS = new Set([
  "node_modules",
  "dist",
  "build",
  ".next",
  ".open-next",
  ".wrangler",
  ".turbo",
  "coverage",
]);
const SOURCE_FILE = /\.(?:[cm]?[jt]s|[jt]sx)$/;
const RESOLVE_EXTS = [".ts", ".tsx", ".mjs", ".js", ".json"];
const MARK = "\u0001"; // a string literal taken out of the text, see skeleton()
const STR = `${MARK}(\\d+)${MARK}`;
// Where a module specifier can stand. Each regex has one group: the index of the string literal.
const SPECIFIER_PATTERNS = [
  new RegExp(
    `\\b(?:import|export)(?![\\w$])\\s*(?:type\\s+)?[\\w$*\\s,{}]*?\\bfrom\\s*${STR}`,
    "g",
  ),
  new RegExp(`\\bimport(?![\\w$])\\s*${STR}`, "g"),
  new RegExp(`\\bimport\\s*\\(\\s*${STR}`, "g"),
  new RegExp(`\\brequire(?:\\.resolve)?\\s*\\(\\s*${STR}`, "g"),
  new RegExp(`\\bnew\\s+URL\\s*\\(\\s*${STR}\\s*,\\s*import\\.meta\\.url`, "g"),
  new RegExp(`\\b(?:vi|jest)\\.(?:mock|doMock|importActual|importMock)\\s*\\(\\s*${STR}`, "g"),
];
const REGEX_AFTER_WORD = new Set([
  "return",
  "typeof",
  "case",
  "delete",
  "void",
  "throw",
  "in",
  "of",
  "instanceof",
  "new",
  "else",
  "do",
  "yield",
  "await",
]);

/**
 * `src` with comments and template-literal text blanked and every quoted string replaced by a marker, so a pattern
 * only sees real code: an `import` written inside a comment, a string or a test fixture's template is not one.
 * Returns { text, strings }. A scanner, not a parser: a regex literal after `}` or `)` can fool it, bounded by the
 * end of the line.
 */
function skeleton(src) {
  const strings = [];
  const stash = (value) => `${MARK}${strings.push(value) - 1}${MARK}`;
  const n = src.length;

  function quoted(i, q) {
    let j = i + 1;
    let v = "";
    while (j < n && src[j] !== q && src[j] !== "\n") {
      if (src[j] === "\\") {
        v += src[j + 1] ?? "";
        j += 2;
      } else v += src[j++];
    }
    return { end: src[j] === q ? j + 1 : j, value: v }; // unterminated: stop at the line end
  }

  function template(i) {
    let j = i + 1;
    let v = "";
    let plain = true;
    while (j < n && src[j] !== "`") {
      if (src[j] === "\\") {
        v += src[j + 1] ?? "";
        j += 2;
      } else if (src[j] === "$" && src[j + 1] === "{") {
        plain = false;
        j = scan(j + 2, true).end;
      } else v += src[j++];
    }
    return { end: j + 1, value: plain ? v : null };
  }

  function scan(start, inExpression) {
    let out = "";
    let depth = 0;
    let i = start;
    while (i < n) {
      const c = src[i];
      const d = src[i + 1];
      if (c === "/" && d === "/") {
        while (i < n && src[i] !== "\n") i++;
      } else if (c === "/" && d === "*") {
        const e = src.indexOf("*/", i + 2);
        i = e < 0 ? n : e + 2;
        out += " ";
      } else if (c === '"' || c === "'") {
        const q = quoted(i, c);
        i = q.end;
        out += stash(q.value);
      } else if (c === "`") {
        const t = template(i);
        i = t.end;
        out += t.value === null ? "``" : stash(t.value);
      } else if (c === "/") {
        const before = out.slice(-40).trimEnd();
        const last = before.slice(-1);
        const word = /(?:^|[^\w$])([\w$]+)$/.exec(before)?.[1];
        const isRegex =
          before === "" || "(,=:[!&|?{};+-*%<>~^".includes(last) || REGEX_AFTER_WORD.has(word);
        let j = i + 1;
        let closed = false;
        if (isRegex) {
          let inClass = false;
          while (j < n && src[j] !== "\n") {
            if (src[j] === "\\") j++;
            else if (src[j] === "[") inClass = true;
            else if (src[j] === "]") inClass = false;
            else if (src[j] === "/" && !inClass) {
              closed = true;
              break;
            }
            j++;
          }
        }
        if (closed) {
          i = j + 1;
          out += " 0 ";
        } else {
          out += c;
          i++;
        }
      } else {
        if (inExpression) {
          if (c === "{") depth++;
          else if (c === "}") {
            if (depth === 0) return { out, end: i + 1 };
            depth--;
          }
        }
        out += c;
        i++;
      }
    }
    return { out, end: n };
  }

  return { text: scan(0, false).out, strings };
}

/** The module specifiers a source file names, in order of appearance. */
export function moduleSpecifiers(src) {
  const { text, strings } = skeleton(src);
  const found = [];
  for (const re of SPECIFIER_PATTERNS)
    for (const m of text.matchAll(re)) found.push({ at: m.index, spec: strings[Number(m[1])] });
  return found.sort((a, b) => a.at - b.at).map((f) => f.spec);
}

/** The package a bare specifier names (`@a/b/c` is `@a/b`), or null for a relative, absolute, URL or odd one. */
function packageOf(spec) {
  if (!spec || /^[./#]|[:\s$]/.test(spec)) return null;
  return spec.startsWith("@") ? spec.split("/").slice(0, 2).join("/") : spec.split("/")[0];
}

/** The repo file a relative specifier points at (exact, then extensions, then index files), or null. */
function resolveSpecifier(fromFile, spec, fileSet) {
  const target = posix.normalize(posix.join(posix.dirname(fromFile), spec.replace(/[?#].*$/, "")));
  if (target === ".." || target.startsWith("../")) return null; // outside the repository
  const base = target.replace(/\/$/, "");
  const tries = [base, ...RESOLVE_EXTS.map((e) => base + e)];
  const esm = /^(.*)\.(?:[cm]?js|jsx)$/.exec(base); // TypeScript's `./x.js` is x.ts
  if (esm) tries.push(`${esm[1]}.ts`, `${esm[1]}.tsx`, `${esm[1]}.mts`);
  tries.push(...RESOLVE_EXTS.map((e) => `${base}/index${e}`));
  return tries.find((t) => fileSet.has(t)) ?? null;
}

/** What T2 needs once for the tree: the file list and the workspace packages. Null when derive.mjs is missing. */
function closureContext(abs, v2) {
  if (!deriveTriggers || !workspacePackages || !v2.length) return null;
  try {
    const files = listFiles(abs);
    return { abs, files, fileSet: new Set(files), packages: workspacePackages(abs) };
  } catch {
    return null;
  }
}

const cleanDir = (d) => d.replace(/^\.\//, "").replace(/\/+$/, "");

/** T2 for one unit; see the header. Reads files only. */
function checkClosure({ abs, files, fileSet, packages }, u, error) {
  const d = u.doc;
  const ownDirs = (d.paths?.own ?? []).map(cleanDir);
  const inOwn = (f) => ownDirs.some((o) => f.startsWith(`${o}/`));
  const mine = files.filter((f) => inOwn(f) && !f.split("/").some((seg) => T2_SKIP_DIRS.has(seg)));
  if (!mine.some((f) => posix.basename(f) === "package.json")) return;

  let derived;
  try {
    derived = deriveTriggers(abs, d, packages);
  } catch {
    return;
  }
  // The plan's own reading: matched by an include and by no `!` exclusion.
  const include = derived.globs.filter((g) => !g.startsWith("!"));
  const exclude = derived.globs.filter((g) => g.startsWith("!")).map((g) => g.slice(1));
  const covered = (p) => matchesAny(p, include) && !matchesAny(p, exclude);
  const inClosure = new Set(derived.packages);

  const outside = new Map(); // repo path -> Set of "source" labels
  const undeclared = new Map(); // workspace package name -> Set of source files
  const note = (map, key, source) => {
    if (!map.has(key)) map.set(key, new Set());
    map.get(key).add(source);
  };

  for (const f of mine) {
    const base = posix.basename(f);
    if (base === "package.json") {
      let scripts;
      try {
        scripts = JSON.parse(readFileSync(join(abs, f), "utf8")).scripts;
      } catch {
        continue;
      }
      for (const [name, value] of Object.entries(scripts ?? {})) {
        if (typeof value !== "string") continue;
        for (const m of value.matchAll(/(?:\.\.\/)+[^\s"';|&)<>`$]*/g)) {
          const target = posix.normalize(posix.join(posix.dirname(f), m[0])).replace(/\/$/, "");
          if (target.startsWith("../") || target === ".." || target === "." || inOwn(`${target}/`))
            continue;
          if (ownDirs.some((o) => o.startsWith(`${target}/`))) continue; // `cd ../..`: an ancestor, not an input
          const isFile = fileSet.has(target);
          const inside = isFile ? [target] : files.filter((x) => x.startsWith(`${target}/`));
          if (!inside.length) continue; // not in the tree (a build product, say)
          if (isFile ? covered(target) : inside.some(covered)) continue;
          note(outside, target, `${f} scripts.${name}`);
        }
      }
      continue;
    }
    if (!SOURCE_FILE.test(f)) continue;
    let text;
    try {
      if (statSync(join(abs, f)).size > T2_MAX_BYTES) continue;
      text = readFileSync(join(abs, f), "utf8");
    } catch {
      continue;
    }
    if (text.includes("\u0000")) continue; // binary
    for (const spec of moduleSpecifiers(text)) {
      if (spec.startsWith("./") || spec.startsWith("../") || spec === "." || spec === "..") {
        const hit = resolveSpecifier(f, spec, fileSet);
        if (!hit || inOwn(hit) || covered(hit)) continue;
        note(outside, hit, f);
      } else {
        const name = packageOf(spec);
        if (name && packages.has(name) && !inClosure.has(name)) note(undeclared, name, f);
      }
    }
  }

  const from = (set) => {
    const list = [...set].sort();
    return list.length > 3
      ? `${list.slice(0, 3).join(", ")} and ${list.length - 3} more`
      : list.join(", ");
  };
  const lines = [
    ...[...outside]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(
        ([p, set]) =>
          `reads ${p} (from ${from(set)}) but no trigger covers it: add it to paths.extra`,
      ),
    ...[...undeclared]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(
        ([name, set]) =>
          `imports workspace package ${name} (from ${from(set)}) but it is not in this unit's dependency closure, so a change to it would not rebuild the unit: add "${packages.get(name).dir}/**" to paths.extra or declare it in a package.json`,
      ),
  ];
  for (const m of lines.slice(0, T2_MAX_LINES)) error("T2", u.file, m);
  if (lines.length > T2_MAX_LINES)
    error(
      "T2",
      u.file,
      `and ${lines.length - T2_MAX_LINES} more inputs no trigger covers; fix the ones above first and run the check again`,
    );
}

/** A3 on the root itself: aliases without ids, shared ids, the copies of the KS id, aliases the lists name. */
function checkAccountsInRoot(abs, r, file, units, error, warn) {
  const aws = Object.entries(r.accounts).filter(([, a]) => a.provider === "aws");
  const noId = [];
  for (const [alias, a] of aws) {
    if (a.id || a["id-from"]) continue;
    if (a.status === "confirmed")
      error("A3", file, `accounts.${alias} is marked confirmed but has no id`);
    else noId.push(alias);
  }
  if (noId.length)
    warn(
      "A3",
      file,
      `AWS account${noId.length === 1 ? "" : "s"} without an id (owner-to-confirm): ${noId.join(", ")}; the owner supplies ${noId.length === 1 ? "it" : "them"}`,
    );

  const seen = new Map();
  for (const [alias, a] of Object.entries(r.accounts)) {
    if (!a.id) continue;
    if (seen.has(a.id))
      error(
        "A3",
        file,
        `accounts ${seen.get(a.id)} and ${alias} have the same id; each account has one alias`,
      );
    else seen.set(a.id, alias);
  }

  // Aliases the environment lists name must exist; the staging / production aliases must not serve the other environments (A2).
  for (const [logical, e] of Object.entries(r.environments))
    for (const alias of e.aws)
      if (!r.accounts[alias])
        error(
          "A3",
          file,
          `environments.${logical}.aws names account "${alias}", which accounts does not define`,
        );
  for (const [logical, e] of Object.entries(r.environments))
    for (const alias of e.gcp ?? [])
      if (r.accounts[alias]?.provider !== "gcp")
        error(
          "A3",
          file,
          `environments.${logical}.gcp names account "${alias}", which accounts does not define as a gcp account`,
        );
  const reserved = new Set(STRICT.flatMap((l) => r.environments[l]?.aws ?? []));
  for (const [logical, e] of Object.entries(r.environments))
    if (!STRICT.includes(logical))
      for (const alias of e.aws)
        if (reserved.has(alias))
          error(
            "A2",
            file,
            `environments.${logical}.aws lists "${alias}", which is also allowed for staging or production; keep the two sets apart`,
          );

  // The copies of the KS id in the infra configs and the workflow.
  const ks = r.accounts.ks?.id;
  if (ks)
    for (const rel of ID_COPIES) {
      const text = read(abs, rel);
      if (text === null) continue;
      const found = [...new Set(text.match(TWELVE_DIGITS) ?? [])];
      if (found.length && !found.includes(ks))
        error(
          "A3",
          rel,
          `holds an account id that differs from the root file's ks id; make the copy equal the root's (the root file is the source)`,
        );
    }
}

/** M1: a managed service with data other than none has a backup. */
function checkRootManaged(r, file, error) {
  for (const [name, m] of Object.entries(r.managed ?? {}))
    if (m.data !== "none" && !m.backup)
      error(
        "M1",
        file,
        `managed.${name} holds ${m.data} data but declares no backup; add backup: <how it is kept>`,
      );
}

/**
 * D1 (M1 for a managed entry's missing region): the region against the root's data-class rule.
 * entries: [{ file, label, data, region, exception, managed }]
 */
function checkRegionOf({ entries, root, error, warn }) {
  const data = root.regions.data;
  const exceptions = root.regions.exceptions ?? [];
  const covers = (list, region) => list.some((x) => x === region || region.startsWith(`${x}-`));
  for (const e of entries) {
    if (!e.data) continue; // not stated: nothing to rule on
    const at = e.label;
    const cited = e.exception ? exceptions.find((x) => x.id === e.exception) : null;
    if (e.exception && !cited) {
      error(
        "D1",
        e.file,
        `${at}.exception "${e.exception}" is not in the root file's regions.exceptions`,
      );
      continue;
    }
    if (e.data === "none") {
      if (
        e.region &&
        !["edge", "none"].includes(e.region) &&
        !data.none.includes("any") &&
        !data.none.includes(e.region)
      )
        error(
          "D1",
          e.file,
          `${at}: region ${e.region} is not allowed for data none (root regions.data.none: ${names(data.none)})`,
        );
      continue;
    }
    if (!e.region) {
      warn(
        e.managed ? "M1" : "D1",
        e.file,
        `${at} holds ${e.data} data but states no region, so the region rule cannot be checked; add region`,
      );
      continue;
    }
    if (["edge", "none"].includes(e.region)) {
      error(
        "D1",
        e.file,
        `${at}: region ${e.region} is only for data none, but this holds ${e.data} data`,
      );
      continue;
    }
    if (covers(data[e.data], e.region)) continue;
    if (cited && cited.data === e.data && covers(cited.regions, e.region)) continue;
    error(
      "D1",
      e.file,
      `${at}: ${e.data} data in region ${e.region}, but the root allows ${names(data[e.data])}${cited ? ` and exception ${cited.id} does not cover it` : "; cite a named exception (regions.exceptions) or move it"}`,
    );
  }
}
