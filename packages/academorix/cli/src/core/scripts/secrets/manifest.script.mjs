#!/usr/bin/env node
// The secrets manifest (manifest.yaml): which secret goes where. NAMES only, never a value.
//
//   node packages/academorix/cli/bin/academorix.mjs secrets manifest --check   exit 1 when the file is not what --write makes
//                                                      or a secret has no row (coverage below)
//   node packages/academorix/cli/bin/academorix.mjs secrets manifest --write   add the Encore rows for every secret("…") in
//                                                      services/, drop those no code declares, sort
//   node packages/academorix/cli/bin/academorix.mjs secrets manifest plan <dev|staging|prod> [--only NAME…] [--target T…]
//                                                      one |-separated line per sync call (sync.sh)
//
// Coverage: every secret("…") under services/, every Worker secret binding read by an app's runtime
// code, every `secrets.X` in .github/ and every entry of infra/platform/scripts/sync-secrets.sh has
// a row (manifest.test.mjs runs the same check).
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { DATA as RENAMES, infisicalFolder } from "../check/check-infisical-folders.script.mjs";

export const HERE = dirname(fileURLToPath(import.meta.url));
export const MANIFEST_PATH = join(HERE, "../../../config/secrets/manifest.yaml");
export const ENVS = ["dev", "staging", "prod"];
export const TARGETS = ["encore", "worker", "aws", "ssm", "eas", "github", "box", "runtime"];

/**
 * The self-host SecureStrings (Plan B, ACA-3137): `/academorix/selfhost/<stage>/secrets/<Name>`, one per Encore
 * secret("…"), in the AWS region of the self-host account. Our env `staging` is the stage `staging`, `prod` is `production`.
 */
export const SSM_AT = /^\/academorix\/selfhost\/(staging|production)\/secrets\/[A-Za-z0-9_]+$/;
const SSM_STAGE = { staging: "staging", prod: "production" };
const DEST_KEYS = [
  "target",
  "env",
  "at",
  "as",
  "path",
  "project",
  "region",
  "min_length",
  "optional",
];
const ROW_KEYS = ["name", "infisical", "optional", "note", "to"];

export function repoRoot() {
  return execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
}

/** The `yaml` package (root devDependency); CI installs it alone (secrets-doctor.yml). */
export async function loadYaml() {
  try {
    return await import("yaml");
  } catch {
    throw new Error("the yaml package is missing: run `pnpm install` (or `npm i --no-save yaml`)");
  }
}

export async function readManifest(path = MANIFEST_PATH) {
  const { parse } = await loadYaml();
  return parse(readFileSync(path, "utf8"));
}

/** Shape errors (strings). An empty list means the manifest can be used. */
export function validate(m) {
  const errors = [];
  for (const env of ENVS) {
    if (!m?.environments?.[env]?.infisical) errors.push(`environments.${env}.infisical is missing`);
  }
  // github-repo is printed for sync.sh and reaches gh's --repo.
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(m?.github_repo ?? ""))
    errors.push("github_repo must be <owner>/<repo>");
  if (m?.selfhost !== undefined) {
    if (!/^[a-z0-9-]+$/.test(m.selfhost?.region ?? ""))
      errors.push("selfhost.region must be [a-z0-9-]+");
    for (const d of m.selfhost?.destinations ?? []) {
      const stage = /^\/academorix\/selfhost\/(staging|production)\/secrets$/.exec(
        d?.at ?? "",
      )?.[1];
      if (!stage || stage !== SSM_STAGE[d?.env])
        errors.push(
          `selfhost destination ${d?.env} ${d?.at}: at must be /academorix/selfhost/<stage>/secrets with the stage of that env`,
        );
    }
  }
  const seen = new Set();
  for (const [i, row] of (m?.secrets ?? []).entries()) {
    const where = row?.name ? `secret ${row.name}` : `secrets[${i}]`;
    if (!/^[A-Za-z0-9_]+$/.test(row?.name ?? ""))
      errors.push(`${where}: name must be [A-Za-z0-9_]+`);
    if (seen.has(row?.name)) errors.push(`${where}: listed twice (one row per secret)`);
    seen.add(row?.name);
    for (const k of Object.keys(row ?? {}))
      if (!ROW_KEYS.includes(k)) errors.push(`${where}: unknown key ${k}`);
    if (!Array.isArray(row?.to) || row.to.length === 0)
      errors.push(`${where}: no destinations (to:)`);
    for (const d of row?.to ?? []) {
      const at = `${where} -> ${d?.target} ${d?.env} ${d?.at}`;
      for (const k of Object.keys(d ?? {}))
        if (!DEST_KEYS.includes(k)) errors.push(`${at}: unknown key ${k}`);
      if (!TARGETS.includes(d?.target))
        errors.push(`${at}: target must be one of ${TARGETS.join(", ")}`);
      if (!ENVS.includes(d?.env)) errors.push(`${at}: env must be one of ${ENVS.join(", ")}`);
      if (!d?.at) errors.push(`${at}: at (where, at the target) is missing`);
      if (!/^\/[A-Za-z0-9_/-]*$/.test(d?.path ?? row.infisical ?? ""))
        errors.push(`${at}: Infisical path must be /[A-Za-z0-9_/-]*`);
      if ((d?.target === "aws" || d?.target === "ssm") && !d.region)
        errors.push(`${at}: ${d.target} needs a region`);
      if (d?.target === "ssm") {
        const stage = SSM_AT.exec(d.at ?? "")?.[1];
        if (!stage) {
          errors.push(
            `${at}: ssm at must be /academorix/selfhost/<staging|production>/secrets/<Name>`,
          );
        } else if (stage !== SSM_STAGE[d.env]) {
          errors.push(`${at}: ssm stage ${stage} does not belong to env ${d.env}`);
        } else if (!d.at.endsWith(`/${row.name}`) && d.as === undefined) {
          errors.push(`${at}: ssm at must end in the secret's name (or say \`as\`)`);
        }
      }
      // What reaches a script's arguments or bash arithmetic is held to a plain shape.
      if (d?.min_length !== undefined && !Number.isInteger(d.min_length))
        errors.push(`${at}: min_length must be a whole number`);
      if (d?.as !== undefined && !/^[A-Za-z0-9_]+$/.test(d.as))
        errors.push(`${at}: as must be [A-Za-z0-9_]+`);
      if (d?.region !== undefined && !/^[a-z0-9-]+$/.test(d.region))
        errors.push(`${at}: region must be [a-z0-9-]+`);
      // `project` names the Infisical project a runtime row is read from when it is not the default one
      // (the box deploy identity's /box/deploy folder is in academorix-box-deploy). Rows that sync copies
      // always come from the default project, so only a runtime row may name another.
      if (d?.project !== undefined) {
        if (!/^[a-z0-9][a-z0-9-]*$/.test(d.project))
          errors.push(`${at}: project must be an Infisical project slug, [a-z0-9-]+`);
        if (d.target !== "runtime")
          errors.push(
            `${at}: project is only for runtime rows (sync copies from the default project)`,
          );
      }
      if (!/^[A-Za-z0-9_.:/,@=+-]+$/.test(d?.at ?? ""))
        errors.push(`${at}: at holds characters a script should not get`);
      if (d?.target === "encore" && !/^(env:[a-z0-9-]+|type:[a-z,]+)$/.test(d.at ?? "")) {
        errors.push(`${at}: encore at must be env:<name> or type:<types>`);
      }
      if (d?.target === "github" && !/^(repo|env:[A-Za-z0-9_-]+)$/.test(d.at ?? "")) {
        errors.push(`${at}: github at must be repo or env:<environment>`);
      }
    }
    // Two destinations writing the same place from different Infisical environments would overwrite
    // each other on every sync.
    const places = new Map();
    for (const d of row?.to ?? []) {
      if (d.target === "runtime") continue; // read at run time, nothing is written
      const key = `${d.target} ${d.at} ${d.as ?? row.name}`;
      if (places.has(key) && places.get(key) !== d.env) {
        errors.push(`${where}: ${key} is written from both ${places.get(key)} and ${d.env}`);
      }
      places.set(key, d.env);
    }
  }
  return errors;
}

function walk(dir, keep, skip, out = []) {
  for (const entry of readdirSync(dir)) {
    if (skip.has(entry) || entry.startsWith(".")) continue;
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) walk(path, keep, skip, out);
    else if (keep(path)) out.push(path);
  }
  return out;
}

/** secret("…") names under services/ (tests excluded, as the doctor always did) → files. */
export function declaredEncoreSecrets(root) {
  const declared = new Map();
  const files = walk(
    join(root, "services"),
    (p) => p.endsWith(".ts") && !p.endsWith(".test.ts"),
    new Set(["node_modules", "encore.gen"]),
  );
  for (const file of files) {
    for (const m of readFileSync(file, "utf8").matchAll(
      /\bsecret\(\s*["']([A-Za-z0-9_]+)["']\s*\)/g,
    )) {
      const set = declared.get(m[1]) ?? new Set();
      set.add(relative(root, file));
      declared.set(m[1], set);
    }
  }
  return declared;
}

/**
 * Worker secret bindings: names that look like a credential, read from `process.env` / `env` by the
 * runtime code of an app that has a wrangler config. Build-time names (NEXT_PUBLIC_*, VITE_*) and
 * scripts, tests and the desktop shell are not the Worker's.
 */
export const BINDING_RE =
  /(?:process\.env|[^A-Za-z0-9_]env)\.([A-Za-z][A-Za-z0-9_]*(?:SECRET|TOKEN|PASSWORD|PRIVATE|API_KEY|ApiKey|Secret|Token)[A-Za-z0-9_]*)/g;
export function workerBindings(root) {
  const out = [];
  const apps = join(root, "apps");
  const skip = new Set([
    "node_modules",
    "dist",
    "src-tauri",
    "scripts",
    "tests",
    "e2e",
    "__tests__",
  ]);
  const hasWrangler = (dir) =>
    ["wrangler.jsonc", "wrangler.json", "wrangler.toml"].some((f) => existsSync(join(dir, f)));
  const dirsIn = (dir) =>
    readdirSync(dir)
      .filter((n) => statSync(join(dir, n)).isDirectory())
      .sort();
  // an app is apps/<app>, or apps/<product>/<app> inside a product folder (ACA-2841)
  const units = [];
  for (const name of dirsIn(apps)) {
    if (hasWrangler(join(apps, name))) units.push(`apps/${name}`);
    else
      for (const unit of dirsIn(join(apps, name)))
        if (hasWrangler(join(apps, name, unit))) units.push(`apps/${name}/${unit}`);
  }
  // its Worker keeps the app's name from before window B (`academorix-web` for apps/academorix/landing): the rename rows
  const renames = join(root, RENAMES);
  const rows = existsSync(renames) ? JSON.parse(readFileSync(renames, "utf8")).apps : [];
  for (const dir of units) {
    const app = infisicalFolder(rows, dir).slice("/apps/".length);
    const files = walk(
      join(root, dir),
      (p) => /\.(ts|tsx|mjs|js)$/.test(p) && !/\.(test|spec)\.|\.config\./.test(p),
      skip,
    );
    for (const file of files) {
      for (const m of readFileSync(file, "utf8").matchAll(BINDING_RE)) {
        if (/^(NEXT_PUBLIC_|VITE_)/.test(m[1])) continue;
        out.push({ app, dir, name: m[1], file: relative(root, file) });
      }
    }
  }
  return out;
}

/** `secrets.X` in the expressions of workflows and composite actions → files. */
export function workflowSecrets(root) {
  const found = new Map();
  const files = walk(join(root, ".github"), (p) => /\.ya?ml$/.test(p), new Set());
  for (const file of files) {
    // Only inside ${{ … }} expressions, where GitHub reads them (not in comments or file names).
    for (const expr of readFileSync(file, "utf8").matchAll(/\$\{\{([\s\S]*?)\}\}/g)) {
      for (const m of expr[1].matchAll(/\bsecrets\.([A-Za-z0-9_]+)/g)) {
        const set = found.get(m[1]) ?? new Set();
        set.add(relative(root, file));
        found.set(m[1], set);
      }
    }
  }
  return found;
}

/** The MAP table of infra/platform/scripts/sync-secrets.sh: name|region|secret id. */
export function awsMap(root) {
  const text = readFileSync(join(root, "infra/platform/scripts/sync-secrets.sh"), "utf8");
  const block = text.match(/^MAP="\n([\s\S]*?)\n"$/m)?.[1] ?? "";
  return block
    .split("\n")
    .filter((l) => l.includes("|"))
    .map((l) => {
      const [name, region, id] = l.split("|");
      return { name, region, id };
    });
}

/** The self-host SecureString folders (`selfhost.destinations`, one per env); none when the block is absent. */
export function selfhostDestinations(m) {
  return m.selfhost?.destinations ?? [];
}

/**
 * The manifest with an Encore row for every declared secret (the destinations in `encore:`), an ssm row for
 * every declared secret (the folders in `selfhost:`), and no Encore or ssm destination for a name no code
 * declares. Other destinations are kept as written.
 * Returns { manifest, added, removed }.
 */
export function generate(m, declaredNames) {
  const out = structuredClone(m);
  const cfg = out.encore;
  const rows = new Map((out.secrets ?? []).map((r) => [r.name, r]));
  const added = [];
  const removed = [];
  for (const name of declaredNames) {
    let row = rows.get(name);
    if (!row) {
      row = { name, infisical: cfg.infisical, to: [] };
      rows.set(name, row);
      added.push(name);
    }
    for (const d of cfg.destinations) {
      if (!row.to.some((x) => x.target === "encore" && x.env === d.env && x.at === d.at)) {
        row.to.push({ target: "encore", env: d.env, at: d.at });
      }
    }
    for (const d of selfhostDestinations(out)) {
      const at = `${d.at}/${name}`;
      if (!row.to.some((x) => x.target === "ssm" && x.env === d.env && x.at === at)) {
        row.to.push({ target: "ssm", env: d.env, at, region: out.selfhost.region });
      }
    }
  }
  for (const [name, row] of rows) {
    const generated = (d) => d.target === "encore" || d.target === "ssm";
    if (declaredNames.has(name) || !row.to.some(generated)) continue;
    row.to = row.to.filter((d) => !generated(d));
    removed.push(name);
    if (row.to.length === 0) rows.delete(name);
  }
  const order = (d) => `${TARGETS.indexOf(d.target)} ${ENVS.indexOf(d.env)} ${d.at} ${d.as ?? ""}`;
  out.secrets = [...rows.values()]
    .map((r) => ({ ...r, to: [...r.to].sort((a, b) => order(a).localeCompare(order(b), "en")) }))
    .sort((a, b) => a.name.localeCompare(b.name, "en"));
  return { manifest: out, added, removed };
}

/** Rows missing for names the code, the workflows or the AWS script use (strings). */
export function coverage(m, { declared, bindings, workflow, aws }) {
  const problems = [];
  const rows = new Map((m.secrets ?? []).map((r) => [r.name, r]));
  const dests = (m.secrets ?? []).flatMap((r) => r.to.map((d) => ({ ...d, name: r.name })));
  for (const name of declared) {
    for (const d of m.encore.destinations) {
      if (
        !rows.get(name)?.to.some((x) => x.target === "encore" && x.env === d.env && x.at === d.at)
      ) {
        problems.push(
          `secret("${name}") has no encore ${d.env} row for ${d.at} (run manifest.mjs --write)`,
        );
      }
    }
    for (const d of selfhostDestinations(m)) {
      const at = `${d.at}/${name}`;
      if (!rows.get(name)?.to.some((x) => x.target === "ssm" && x.env === d.env && x.at === at)) {
        problems.push(
          `secret("${name}") has no ssm ${d.env} row for ${at} (run manifest.mjs --write)`,
        );
      }
    }
  }
  for (const b of bindings) {
    if (
      !dests.some(
        (d) =>
          d.target === "worker" &&
          d.at.startsWith(`academorix-${b.app}`) &&
          (d.as ?? d.name) === b.name,
      )
    ) {
      problems.push(
        `Worker binding ${b.name} (${b.dir ?? `apps/${b.app}`}, ${b.file}) has no worker row`,
      );
    }
  }
  const ignored = new Set(m.ignore?.github ?? []);
  for (const [name, files] of workflow) {
    if (ignored.has(name)) continue;
    if (!dests.some((d) => d.target === "github" && d.name === name)) {
      problems.push(`GitHub secret ${name} (${[...files].join(", ")}) has no github row`);
    }
  }
  const want = new Set(aws.map((a) => `${a.name}|${a.region}|${a.id}`));
  const have = new Set(
    dests.filter((d) => d.target === "aws").map((d) => `${d.name}|${d.region}|${d.at}`),
  );
  for (const k of want)
    if (!have.has(k)) problems.push(`sync-secrets.sh entry ${k} has no aws row`);
  for (const k of have)
    if (!want.has(k))
      problems.push(`aws row ${k} is not in infra/platform/scripts/sync-secrets.sh MAP`);
  return problems;
}

/**
 * The plan as sync.sh's calls: one line per (target, where, Infisical env, path, region, minimum length) with
 * all its names, `target|at|env|path|region|min|NAME[:BINDING] …|OPTIONAL_NAME …`. Done here so sync.sh needs no
 * associative array (macOS ships bash 3.2). A Worker name carries its binding when it differs; the last field
 * names the group's optional rows (an empty value there is left as it is, not a failure).
 */
export function groupedPlan(dests) {
  const groups = new Map();
  for (const p of dests) {
    const key = [p.target, p.at, p.infisicalEnv, p.path, p.region, p.minLength].join("|");
    const item = p.target === "worker" && p.as !== p.name ? `${p.name}:${p.as}` : p.name;
    const g = groups.get(key) ?? { items: [], optional: [] };
    g.items.push(item);
    if (p.optional) g.optional.push(p.name);
    groups.set(key, g);
  }
  return [...groups].map(([key, g]) => `${key}|${g.items.join(" ")}|${g.optional.join(" ")}`);
}

/** Destinations for one environment, optionally limited by name and target. */
export function plan(m, { env, only = [], targets = [] }) {
  const infisicalEnv = m.environments[env].infisical;
  const out = [];
  for (const row of m.secrets) {
    if (only.length && !only.includes(row.name)) continue;
    for (const d of row.to) {
      if (d.env !== env) continue;
      if (targets.length && !targets.includes(d.target)) continue;
      out.push({
        name: row.name,
        target: d.target,
        at: d.at,
        as: d.as ?? row.name,
        region: d.region ?? "",
        path: d.path ?? row.infisical,
        project: d.project ?? "",
        infisicalEnv,
        minLength: d.min_length ?? 0,
        optional: Boolean(d.optional ?? row.optional),
      });
    }
  }
  return out;
}

// ---- serialising (deterministic, so --check can compare) ----

const PLAIN = /^[A-Za-z0-9_./@-]+$/;
function scalar(v) {
  if (typeof v === "boolean" || typeof v === "number") return String(v);
  const s = String(v);
  if (PLAIN.test(s) && !/^(true|false|null|yes|no|on|off|~|[0-9.+-]+)$/i.test(s)) return s;
  return JSON.stringify(s);
}
function flow(obj, keys) {
  const ks = keys ? keys.filter((k) => obj[k] !== undefined) : Object.keys(obj);
  return `{ ${ks.map((k) => `${k}: ${scalar(obj[k])}`).join(", ")} }`;
}

export const HEADER = `# Where every secret goes. NAMES only: no value is ever written here or anywhere in the repo.
# Infisical (eu.infisical.com) is the only place a value is typed: project academorix-legacy, except the box
# deploy identity's /box/deploy folder (ENCORE_CLIENT_ID, ENCORE_CLIENT_SECRET, DEPLOY_GUARD_TOKEN), which is in
# the project academorix-box-deploy (those runtime rows say \`project:\`).
# Owner's page: apps/academorix/docs/src/internal/runbooks/secrets-sync.md
#   node packages/academorix/cli/bin/academorix.mjs secrets sync <dev|staging|prod>           dry run: what would change
#   node packages/academorix/cli/bin/academorix.mjs secrets sync <dev|staging|prod> --apply   copy Infisical -> every destination
#   node packages/academorix/cli/bin/academorix.mjs secrets doctor <dev|staging|prod>        is every destination in step?
#
# One row per secret: name, Infisical path (\`infisical\`, per destination \`path\` when it differs), and
# destinations: target (encore | worker | aws | ssm | eas | github | box | runtime), env (our environment:
# its Infisical environment is in \`environments\`), at (where: Encore env:<name> / type:<types>, the
# Worker's deployed name, the Secrets Manager id, the self-host SSM SecureString path, the EAS environment,
# GitHub repo / env:<name>, the box file; runtime = read from Infisical at run time, nothing to copy), as (the name there, when it
# differs), project (the Infisical project of a runtime row, when it is not academorix-legacy), optional
# (unset is allowed), min_length.
#
# Encore rows (one per \`encore.destinations\` entry: staging-gcp / production-gcp and the AWS UAE environments
# staging-aws / production-aws) and ssm rows (the Plan B self-host SecureStrings, \`selfhost.destinations\`,
# /academorix/selfhost/<stage>/secrets/<Name>, ACA-3137) are GENERATED from secret("…") in services/: after adding
# a secret run
#   node packages/academorix/cli/bin/academorix.mjs secrets manifest --write
# and add its other destinations by hand. manifest.test.mjs fails while any secret("…"), Worker
# secret binding, workflow \`secrets.X\` or sync-secrets.sh entry has no row.
`;

export function serialize(m) {
  const lines = [HEADER.trimEnd(), "", `version: ${m.version ?? 1}`, ""];
  lines.push("environments:");
  for (const env of ENVS) lines.push(`  ${env}: ${flow(m.environments[env])}`);
  lines.push("", "encore:");
  lines.push(`  infisical: ${scalar(m.encore.infisical)}`);
  lines.push("  destinations:");
  for (const d of m.encore.destinations) lines.push(`    - ${flow(d, ["env", "at"])}`);
  lines.push(`  env_types: ${flow(m.encore.env_types ?? {})}`);
  if (m.selfhost) {
    lines.push("", "selfhost:", `  region: ${scalar(m.selfhost.region)}`, "  destinations:");
    for (const d of m.selfhost.destinations) lines.push(`    - ${flow(d, ["env", "at"])}`);
  }
  lines.push("", `github_repo: ${scalar(m.github_repo)}`, "", "ignore:");
  for (const [k, list] of Object.entries(m.ignore ?? {}))
    lines.push(`  ${k}: [${list.map(scalar).join(", ")}]`);
  lines.push("", "secrets:");
  for (const row of m.secrets) {
    lines.push(`  - name: ${scalar(row.name)}`);
    lines.push(`    infisical: ${scalar(row.infisical)}`);
    if (row.optional !== undefined) lines.push(`    optional: ${scalar(row.optional)}`);
    if (row.note !== undefined) lines.push(`    note: ${JSON.stringify(row.note)}`);
    lines.push("    to:");
    for (const d of row.to) lines.push(`      - ${flow(d, DEST_KEYS)}`);
  }
  return `${lines.join("\n")}\n`;
}

// ---- command line ----

function listArg(argv, flag) {
  const out = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] !== flag) continue;
    for (let j = i + 1; j < argv.length && !argv[j].startsWith("--"); j++)
      out.push(...argv[j].split(","));
  }
  return out.filter(Boolean);
}
export { listArg };

export function scan(root) {
  return {
    declared: new Set(declaredEncoreSecrets(root).keys()),
    bindings: workerBindings(root),
    workflow: workflowSecrets(root),
    aws: awsMap(root),
  };
}

async function main(argv) {
  const root = repoRoot();
  const m = await readManifest();
  const errors = validate(m);
  if (errors.length) {
    for (const e of errors) console.error(`manifest: ${e}`);
    process.exit(1);
  }
  if (argv[0] === "github-repo") {
    console.log(m.github_repo);
    return;
  }
  if (argv[0] === "plan") {
    const env = argv[1];
    if (!ENVS.includes(env)) throw new Error(`plan needs an environment: ${ENVS.join(" | ")}`);
    const targets = listArg(argv, "--target");
    for (const t of targets) if (!TARGETS.includes(t)) throw new Error(`unknown target ${t}`);
    for (const line of groupedPlan(plan(m, { env, only: listArg(argv, "--only"), targets }))) {
      console.log(line);
    }
    return;
  }
  const found = scan(root);
  const { manifest, added, removed } = generate(m, found.declared);
  const text = serialize(manifest);
  if (argv.includes("--write")) {
    writeFileSync(MANIFEST_PATH, text);
    for (const n of added)
      console.log(`added    ${n} (encore rows; add its other destinations by hand)`);
    for (const n of removed)
      console.log(`removed  ${n} encore rows (no secret("${n}") in services/)`);
  }
  const problems = coverage(manifest, found);
  if (argv.includes("--check") && text !== readFileSync(MANIFEST_PATH, "utf8")) {
    problems.unshift("manifest.yaml is not what manifest.mjs --write makes (run it and commit)");
  }
  for (const p of problems) console.error(`manifest: ${p}`);
  console.log(`${manifest.secrets.length} secrets, ${problems.length} problems`);
  if (problems.length) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((e) => {
    console.error(`manifest: ${e.message}`);
    process.exit(1);
  });
}
