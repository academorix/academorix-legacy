#!/usr/bin/env node
// runway secrets-check: secret NAMES declared in runway files against the code (offline) or against
// the names present in Infisical (online). It never reads, keeps, prints or returns a value.
//
//   node packages/academorix/cli/src/core/runway/src/functions/secrets.function.mjs [--root <dir>] [--env dev|preview|staging|production]
//                                     [--online] [--format text|json] [--strict]
//
// Offline (default): names are well formed and unique; every `sinks.encore` name is an Encore
// `secret("...")` declared in services/; a unit with `secrets.derived: [encore]` lists no Encore name
// by hand; every `secrets.ci` name appears in a workflow or script of the unit (the idea of R6).
// Online (--online): lists the folders the unit files name in the Infisical environment of --env
// (default dev; mapped through the root file's `infisical.environments`) and prints which declared
// names are present or missing. It needs INFISICAL_TOKEN and the variable the root file names for the
// project slug (`infisical.project.variable`); without either it prints a notice and exits 0.
// Exit: offline 1 on an error; online 1 on an HTTP failure, or on a missing name with --strict.
//
// Why names only: the API answers with values too. Each response is cut down to the secret keys at
// once and the rest is dropped; on failure only the HTTP status is reported (never a body, a header
// or the token). Design: cbc6fc6270:docs/plans/runway-standard-implementation-2026-11-17.md section 5.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { listFiles, loadRoot, loadUnits } from "#core/runway/functions/runway-lib.function.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const NAME = /^[A-Za-z][A-Za-z0-9_]*$/;
const MAX_BYTES = 2_000_000;
const ENVS = ["dev", "preview", "staging", "production"];
// Lists of names inside a `secrets` block. The `aws-secretsmanager` sink holds paths, not names.
const LISTS = ["ci", "runtime", "manual"];
const SINKS = ["worker", "eas", "encore"];

const wordRe = (name) => new RegExp(`(?<![A-Za-z0-9_])${name}(?![A-Za-z0-9_])`);
const strings = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === "string") : []);

/** name -> sorted files declaring it with Encore's `secret("NAME")` (tolerant: any quote, spaces). */
export function encoreSecretNames(root) {
  const abs = resolve(root);
  const out = new Map();
  for (const f of listFiles(abs)) {
    if (!f.startsWith("services/") || !/\.(ts|mts|cts)$/.test(f) || /\.test\.[mc]?ts$/.test(f))
      continue;
    if (f.includes("/node_modules/") || f.includes("/encore.gen/")) continue;
    let text;
    try {
      text = readFileSync(join(abs, f), "utf8");
    } catch {
      continue;
    }
    if (text.length > MAX_BYTES) continue;
    for (const m of text.matchAll(/\bsecret\(\s*["'`]([A-Za-z0-9_]+)["'`]\s*\)/g)) {
      const files = out.get(m[1]) ?? new Set();
      files.add(f);
      out.set(m[1], files);
    }
  }
  return new Map([...out].map(([n, s]) => [n, [...s].sort()]));
}

/**
 * Every secrets block to look at: [{ label, file, unit, folder, block, kind }]. A unit's own block, one
 * per component, and the root file's `managed:` entries (a plain list of names, no folder).
 */
function blocksOf(units, rootFile) {
  const out = [];
  for (const u of units) {
    const d = u.doc;
    if (!d || u.error || typeof d !== "object") continue;
    const unit = d.unit ?? u.file;
    if (d.secrets && typeof d.secrets === "object")
      out.push({ label: unit, file: u.file, unit, block: d.secrets, kind: "unit", doc: d });
    for (const [cname, c] of Object.entries(d.components ?? {}))
      if (c?.secrets && typeof c.secrets === "object")
        out.push({
          label: `${unit}/${cname}`,
          file: u.file,
          unit,
          block: c.secrets,
          kind: "component",
          doc: d,
        });
  }
  for (const [mname, m] of Object.entries(rootFile?.doc?.managed ?? {}))
    if (Array.isArray(m?.secrets))
      out.push({
        label: `managed.${mname}`,
        file: rootFile.file,
        unit: null,
        block: { runtime: m.secrets },
        kind: "managed",
      });
  return out;
}

/** [{ list, name }] for every name a block lists by hand. */
function listed(block) {
  const out = [];
  for (const list of LISTS) for (const name of strings(block[list])) out.push({ list, name });
  for (const sink of SINKS)
    for (const name of strings(block.sinks?.[sink])) out.push({ list: `sinks.${sink}`, name });
  return out;
}

const realFolder = (b) =>
  typeof b.block.folder === "string" && b.block.folder.startsWith("/") ? b.block.folder : null;

/** Version 2 keeps the deploy facts in `legacy.deploy`; version 1 in `deploy`. */
const deployOf = (doc) => doc.legacy?.deploy ?? doc.deploy ?? {};

function readText(abs, rel) {
  const p = join(abs, rel);
  if (!existsSync(p)) return null;
  try {
    const t = readFileSync(p, "utf8");
    return t.length > MAX_BYTES ? null : t;
  } catch {
    return null;
  }
}

/**
 * Offline rules over the unit files and the root file. No network, no values.
 * Returns { errors, warnings, names } where names is the sorted set of every secret name declared
 * (lists, Encore-derived names, managed entries, components) and `folders` maps an Infisical folder to
 * its names. Findings are { id, file, message } like check-runway's.
 */
export function checkSecretsOffline({ root, units = [], rootFile = null } = {}) {
  const abs = resolve(root ?? process.cwd());
  const errors = [];
  const warnings = [];
  const error = (id, file, message) => errors.push({ id, file, message });
  const warn = (id, file, message) => warnings.push({ id, file, message });

  const blocks = blocksOf(units, rootFile);
  const encore = encoreSecretNames(abs);
  const names = new Set();
  const folders = {};
  const byFolder = new Map(); // folder -> Map(name -> first block label)

  for (const b of blocks) {
    const items = listed(b.block);

    // SEC1: well formed, and listed once per list.
    const seen = new Map();
    for (const { list, name } of items) {
      if (!NAME.test(name)) {
        error(
          "SEC1",
          b.file,
          `${b.label}: secrets.${list} has "${name}", which is not a secret name (letters, digits and _ , starting with a letter)`,
        );
        continue;
      }
      const key = `${list}\0${name}`;
      if (seen.has(key))
        error("SEC1", b.file, `${b.label}: ${name} is listed twice in secrets.${list}`);
      seen.set(key, true);
      names.add(name);
      const folder = realFolder(b);
      if (folder) {
        (folders[folder] ??= new Set()).add(name);
        const owners = byFolder.get(folder) ?? new Map();
        const first = owners.get(name);
        if (first && first !== b.label)
          error(
            "SEC1",
            b.file,
            `${name} is listed by ${[first, b.label].sort().join(" and by ")} in the same Infisical folder ${folder}; one folder holds one value per name, so keep it in one place`,
          );
        else owners.set(name, b.label);
        byFolder.set(folder, owners);
      }
    }
    // The same name in two lists of one block (ci and runtime say different things about it).
    const lists = new Map();
    for (const { list, name } of items) {
      if (list.startsWith("sinks.")) continue; // a sink copies a name that is listed elsewhere
      lists.set(name, [...(lists.get(name) ?? []), list]);
    }
    for (const [name, ls] of lists)
      if (new Set(ls).size > 1)
        warn(
          "SEC1",
          b.file,
          `${b.label}: ${name} is in more than one list (${[...new Set(ls)].join(", ")})`,
        );

    const derivedEncore = strings(b.block.derived).includes("encore");

    // SEC2: sinks.encore names are declared by an Encore secret("...") in services/.
    for (const name of strings(b.block.sinks?.encore))
      if (!encore.has(name))
        error(
          "SEC2",
          b.file,
          `${b.label}: secrets.sinks.encore ${name} is not declared by secret("${name}") anywhere in services/; fix the name or add the secret`,
        );

    // SEC3: derived [encore] means no Encore name by hand.
    if (derivedEncore) {
      for (const { list, name } of items)
        if (encore.has(name))
          error(
            "SEC3",
            b.file,
            `${b.label}: ${name} is an Encore secret() (${encore.get(name)[0]}) but is listed by hand in secrets.${list} while secrets.derived has encore; delete it from the list`,
          );
      for (const name of encore.keys()) names.add(name);
    }

    // SEC4: secrets.ci names appear in a workflow or script of the unit (R6's idea).
    const ci = strings(b.block.ci).filter((n) => NAME.test(n));
    if (ci.length && b.kind === "unit") {
      const d = deployOf(b.doc);
      const texts = [
        ...strings(d.workflows).map((w) => readText(abs, `.github/workflows/${w}`)),
        typeof d.script === "string" ? readText(abs, d.script) : null,
      ].filter((t) => t !== null);
      if (!texts.length)
        warn(
          "SEC4",
          b.file,
          `${b.label}: secrets.ci names ${ci.length} secret${ci.length === 1 ? "" : "s"}, but the unit has no workflow or script to compare them with`,
        );
      else
        for (const name of ci)
          if (!texts.some((t) => wordRe(name).test(t)))
            error(
              "SEC4",
              b.file,
              `${b.label}: secrets.ci ${name} is not used by the unit's deploy workflows or script; fix the name, or move it to secrets.runtime / secrets.manual`,
            );
    }
  }

  return {
    errors,
    warnings,
    names: [...names].sort(),
    folders: Object.fromEntries(Object.entries(folders).map(([f, s]) => [f, [...s].sort()])),
  };
}

/**
 * Names to look for online: { folders: Map(folder -> Set(names)), unplaced: [names] }. A name is placed
 * only when its unit or component says `secrets.folder: /...`; the rest cannot be judged against a folder.
 */
export function expectedByFolder(units, rootFile) {
  const folders = new Map();
  const placed = new Set();
  const loose = new Set();
  for (const b of blocksOf(units, rootFile)) {
    const folder = realFolder(b);
    const own = listed(b.block)
      .map((i) => i.name)
      .filter((n) => NAME.test(n));
    for (const n of own) {
      if (folder) {
        if (!folders.has(folder)) folders.set(folder, new Set());
        folders.get(folder).add(n);
        placed.add(n);
      } else loose.add(n);
    }
  }
  return { folders, unplaced: [...loose].filter((n) => !placed.has(n)).sort() };
}

/**
 * Which declared names the Infisical environment holds, per folder the units name. Names only.
 *   fetchImpl  fetch-like, injectable for tests; token and project are passed in (the CLI reads the env).
 * Returns { present, missing, unplaced, failures, skipped } with names as sorted arrays; `failures` is
 * [{ folder, status }] (status is the HTTP status, 0 for a request that did not complete). Never a value.
 */
export async function checkSecretsOnline({
  root,
  rootFile,
  units = [],
  env = "dev",
  fetchImpl = globalThis.fetch,
  token,
  project,
} = {}) {
  void root; // kept in the signature for symmetry with the offline check
  const result = { present: [], missing: [], unplaced: [], failures: [], skipped: null };
  const inf = rootFile?.doc?.infisical;
  const domain = inf?.domain;
  if (!inf || typeof domain !== "string" || !domain.startsWith("https://")) {
    result.skipped = "the root file has no infisical.domain (https)";
    return result;
  }
  if (!token || !project) {
    result.skipped = "no token or project slug given";
    return result;
  }
  const infisicalEnv = inf.environments?.[env];
  if (typeof infisicalEnv !== "string") {
    result.skipped = `infisical.environments in the root file has no entry for ${env}`;
    return result;
  }
  const { folders, unplaced } = expectedByFolder(units, rootFile);
  result.unplaced = unplaced;
  const present = new Set();
  const missing = new Set();
  for (const [folder, wanted] of folders) {
    const url = new URL("/api/v3/secrets/raw", domain);
    url.searchParams.set("workspaceSlug", project);
    url.searchParams.set("environment", infisicalEnv);
    url.searchParams.set("secretPath", folder);
    url.searchParams.set("recursive", "false");
    url.searchParams.set("include_imports", "false");
    url.searchParams.set("expandSecretReferences", "false");
    url.searchParams.set("viewSecretValue", "false"); // asks the server to withhold values; we drop them anyway
    let keys = null;
    try {
      const res = await fetchImpl(url, {
        method: "GET",
        headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
        redirect: "error",
      });
      if (!res.ok) result.failures.push({ folder, status: Number(res.status) || 0 });
      else {
        let body = await res.json();
        // Keep the keys, drop everything else (values) before anything can touch it.
        keys = new Set(
          (Array.isArray(body?.secrets) ? body.secrets : [])
            .map((s) => s?.secretKey)
            .filter((k) => typeof k === "string"),
        );
        body = null;
      }
    } catch {
      result.failures.push({ folder, status: 0 });
    }
    if (!keys) continue;
    for (const n of wanted) (keys.has(n) ? present : missing).add(n);
  }
  // A name placed in two folders counts as present when any folder has it.
  for (const n of present) missing.delete(n);
  result.present = [...present].sort();
  result.missing = [...missing].sort();
  return result;
}

// ---------------------------------------------------------------------------------------------
// Output and the command line.

const line = (f) => `${f.id} ${f.file}: ${f.message}`;

/** Text for an offline run. */
export function formatOffline(r) {
  const out = [];
  for (const e of r.errors) out.push(`ERROR  ${line(e)}`);
  for (const w of r.warnings) out.push(`WARN   ${line(w)}`);
  out.push(
    `secrets-check (offline): ${r.names.length} secret names declared, ${r.errors.length} error${r.errors.length === 1 ? "" : "s"}, ${r.warnings.length} warning${r.warnings.length === 1 ? "" : "s"} (names only)`,
  );
  return out.join("\n");
}

/** Text for an online run. */
export function formatOnline(r, env) {
  if (r.skipped) return `secrets-check (online ${env}): skipped, ${r.skipped}`;
  const out = [];
  for (const n of r.present) out.push(`present  ${n}`);
  for (const n of r.missing) out.push(`missing  ${n}`);
  for (const f of r.failures)
    out.push(`failed   ${f.folder}: ${f.status ? `HTTP ${f.status}` : "request did not complete"}`);
  if (r.unplaced.length)
    out.push(
      `unplaced ${r.unplaced.length} names have no secrets.folder, so they are not checked online`,
    );
  out.push(
    `secrets-check (online ${env}): ${r.present.length} present, ${r.missing.length} missing, ${r.failures.length} folder${r.failures.length === 1 ? "" : "s"} failed (names only, no values)`,
  );
  return out.join("\n");
}

async function main() {
  const { values } = parseArgs({
    options: {
      root: { type: "string" },
      env: { type: "string", default: "dev" },
      online: { type: "boolean", default: false },
      format: { type: "string", default: "text" },
      strict: { type: "boolean", default: false },
    },
  });
  if (!ENVS.includes(values.env)) {
    process.stderr.write(`--env must be one of ${ENVS.join(", ")}\n`);
    return 2;
  }
  if (!["text", "json"].includes(values.format)) {
    process.stderr.write("--format must be text or json\n");
    return 2;
  }
  const root = resolve(values.root ?? join(here, "..", "..", "..", "..", "..", "..", "..", ".."));
  const units = loadUnits(root);
  const rootFile = loadRoot(root);
  const json = values.format === "json";

  if (!values.online) {
    const r = checkSecretsOffline({ root, units, rootFile });
    process.stdout.write(`${json ? JSON.stringify(r, null, 2) : formatOffline(r)}\n`);
    return r.errors.length ? 1 : 0;
  }

  const variable = rootFile?.doc?.infisical?.project?.variable;
  const token = process.env.INFISICAL_TOKEN;
  const project = variable ? process.env[variable] : undefined;
  if (!token || !project) {
    const need = [
      !token && "INFISICAL_TOKEN",
      !project && (variable ?? "the project slug variable"),
    ]
      .filter(Boolean)
      .join(" and ");
    const notice = `secrets-check (online ${values.env}): ${need} not set; nothing was checked (run it through box-secrets or set them)`;
    process.stdout.write(`${json ? JSON.stringify({ skipped: notice }) : notice}\n`);
    return 0;
  }
  const r = await checkSecretsOnline({ root, rootFile, units, env: values.env, token, project });
  process.stdout.write(`${json ? JSON.stringify(r, null, 2) : formatOnline(r, values.env)}\n`);
  if (r.failures.length) return 1;
  return values.strict && r.missing.length ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().then(
    (code) => process.exit(code),
    () => {
      // Never print the error object: it could carry request details.
      process.stderr.write("secrets-check failed unexpectedly\n");
      process.exit(1);
    },
  );
}
