#!/usr/bin/env node
// Secrets doctor — NAMES only, never values.
//
//   node packages/academorix/cli/bin/academorix.mjs secrets doctor <dev|staging|prod> [--target T…] [--only NAME…]
//     For every row of manifest.yaml in that environment: is the name in Infisical (path + env), and
//     is it at each destination (each target's list command: encore secret list, wrangler secret
//     list, aws describe-secret, eas env:list, gh secret list)? Shows the last-updated time where the
//     target has one, and STALE when Infisical changed after the destination did. Values are never
//     read back. Exit 1 on any gap (missing in Infisical, missing or stale at a destination, Infisical
//     unreadable). A target that could not be asked is NOT CHECKED (with the reason), not a gap.
//     --target limits the destinations; Infisical is always checked for every row of the environment.
//     Auth: INFISICAL_TOKEN (box-secrets, CI) or a signed-in infisical CLI; each target's own CLI.
//     A row with a `project:` (box 1's /box/deploy rows: project academorix-box-deploy) is asked of THAT
//     project, by its slug, or by its id in INFISICAL_PROJECT_ID_<SLUG> (INFISICAL_PROJECT_ID_ACADEMORIX_BOX_DEPLOY);
//     never of the default project (academorix-legacy). The token's identity needs read (names) there too.
//
//   node packages/academorix/cli/bin/academorix.mjs secrets doctor <dev|staging|prod> --apply-plan [--target T…] [--only NAME…]
//     sync.sh --apply's plan (manifest.mjs plan's lines) without the optional rows Infisical shows unset;
//     those are named on stderr as left as they are. Asks Infisical only, for names.
//
//   node packages/academorix/cli/bin/academorix.mjs secrets doctor
//     Lists every application secret declared with secret("…") under services/, with the files
//     that declare it. It reads source code only: no vault, no Encore store, no .env.
//
//   node packages/academorix/cli/bin/academorix.mjs secrets doctor --type development [--env staging]
//     Also runs `encore secret list` (names and which environments have a value — never the
//     values) and reports declared secrets that have no value for that environment type (or the
//     named environment's override), plus stored names no code declares. Exit 1 when any is missing.
//
// sync.sh's dry run is `assess()` below with the sync wording ("would set / unchanged / missing in
// Infisical").
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import {
  ENVS,
  TARGETS,
  declaredEncoreSecrets,
  groupedPlan,
  listArg,
  plan,
  readManifest,
  repoRoot,
  validate,
} from "./manifest.script.mjs";
import {
  encoreHas,
  infisicalProject,
  listAws,
  listBox,
  listEas,
  listEncore,
  listGithub,
  listInfisical,
  listSsm,
  listWorker,
  parseSecretList,
} from "./targets.script.mjs";

export { parseSecretList };

const TYPES = ["production", "development", "local", "preview"];

/** Declared names with no value for `type` (or the `env` override), and stored names nobody declares. */
export function compareSecrets(declaredNames, stored, { type, env }) {
  const missing = [...declaredNames]
    .filter((n) => {
      const s = stored.get(n);
      return !s || !(s.types.has(type) || (env && s.envs.has(env)));
    })
    .sort();
  const undeclared = [...stored.keys()].filter((n) => !declaredNames.has(n)).sort();
  return { missing, undeclared };
}

// ---- manifest mode ----

/**
 * The key of one Infisical folder in the `infisical` map: its path in the default project (academorix-legacy), and
 * `<project>:<path>` in another project (a runtime row's `project:`, e.g. academorix-box-deploy:/box/deploy).
 */
export const folderKey = (project, path) => (project ? `${project}:${path}` : path);

/** The distinct Infisical folders of some destinations, as { project, path }, in key order. */
export function foldersOf(dests) {
  const byKey = new Map(
    dests.map((d) => [folderKey(d.project, d.path), { project: d.project ?? "", path: d.path }]),
  );
  return [...byKey].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, f]) => f);
}

/**
 * One status per planned destination. `infisical` maps folderKey → listing; `listings` maps
 * "target at" → listing (Encore: { ok, table }). Returns [{ ...dest, kind, gap, detail }].
 * kinds: infisical-error, missing-infisical, optional-unset, runtime, not-checked, missing,
 * stale, present (no time to compare), ok.
 */
export function assess(dests, { infisical, listings, envTypes = {}, strict = false }) {
  return dests.map((d) => {
    const folder = folderKey(d.project, d.path);
    const inf = infisical.get(folder);
    const at = (kind, gap, detail = "") => ({ ...d, kind, gap, detail });
    // The folder's error text is printed once, in the header.
    if (!inf?.ok) return at("infisical-error", true, `folder ${folder} unreadable, see above`);
    if (!inf.names.has(d.name))
      return d.optional ? at("optional-unset", false) : at("missing-infisical", true);
    const infTime = inf.names.get(d.name);
    if (d.target === "runtime" || d.target === "infisical") return at("runtime", false);
    const list = listings.get(`${d.target} ${d.at}`);
    if (!list?.ok) return at("not-checked", strict, list?.reason ?? "not asked");
    let present;
    let destTime = null;
    if (d.target === "encore") present = encoreHas(list.table.get(d.as), d.at, envTypes);
    else {
      const key = d.target === "aws" || d.target === "ssm" ? d.at : d.as;
      present = list.names.has(key);
      destTime = list.names.get(key) ?? null;
    }
    if (!present) return at("missing", true);
    if (infTime && destTime) {
      return Date.parse(destTime) >= Date.parse(infTime)
        ? at("ok", false, `Infisical ${infTime}, there ${destTime}`)
        : at("stale", true, `Infisical changed ${infTime}, after the copy there ${destTime}`);
    }
    return at("present", false, `${d.target} shows no update time`);
  });
}

const DOCTOR_WORDS = {
  "infisical-error": "ERROR",
  "missing-infisical": "MISSING-IN-INFISICAL",
  "optional-unset": "OPTIONAL",
  runtime: "RUNTIME",
  "not-checked": "NOT-CHECKED",
  missing: "MISSING",
  stale: "STALE",
  present: "PRESENT",
  ok: "OK",
};
const SYNC_WORDS = {
  "infisical-error": "infisical error",
  "missing-infisical": "missing in Infisical",
  "optional-unset": "optional, unset",
  runtime: "read at run time",
  "not-checked": "would set",
  missing: "would set",
  stale: "would set",
  present: "would set",
  ok: "unchanged",
};
const SYNC_DETAIL = {
  "infisical-error": (r) => r.detail,
  "optional-unset": () => "not in Infisical; the destination is left as it is",
  runtime: (r) => `${r.at} reads it from Infisical at run time; nothing to copy`,
  "not-checked": (r) => `destination not checked: ${r.detail}`,
  missing: () => "not at the destination",
  stale: (r) => r.detail,
  present: (r) => `present; ${r.detail}, so a match cannot be proved`,
  ok: (r) => r.detail,
};

export function formatLine(r, wording = "doctor") {
  const where = `${r.target} ${r.at}${r.region ? ` (${r.region})` : ""}${r.as !== r.name ? ` as ${r.as}` : ""}`;
  const from = `Infisical ${r.project ? `${r.project} ` : ""}${r.infisicalEnv}:${r.path}`;
  if (wording === "sync") {
    // box: copied by hand on box 1. ssm: the owner types each SecureString (infra/selfhost RUNBOOK-PROD.md, ACA-3137);
    // sync writes nothing there, so a missing, stale or unchecked row is "by hand", never "would set".
    const byHand =
      (r.target === "box" && r.kind === "not-checked") ||
      (r.target === "ssm" && ["not-checked", "missing", "stale"].includes(r.kind));
    const detail = byHand
      ? r.target === "ssm"
        ? "set by the owner as an SSM SecureString (infra/selfhost runbook); sync writes nothing there"
        : "copied by hand on box 1 (see the box proposal)"
      : SYNC_DETAIL[r.kind]?.(r);
    const word = byHand ? "by hand" : SYNC_WORDS[r.kind];
    return `${word.padEnd(20)} ${r.name.padEnd(36)} -> ${where}  [${from}]${detail ? `  (${detail})` : ""}`;
  }
  return `${DOCTOR_WORDS[r.kind].padEnd(20)} ${r.name.padEnd(36)} -> ${where}  [${from}]${r.detail ? `  (${r.detail})` : ""}`;
}

/**
 * The names in each Infisical folder of one environment: folderKey → listing. A folder is a path (the default
 * project, academorix-legacy) or { project, path } for a runtime row of another project: /box/deploy is asked of
 * academorix-box-deploy, never of the default project. `list` and `env` are injectable for tests.
 */
export async function listFolders(
  m,
  envName,
  folders,
  root,
  { list = listInfisical, env = process.env } = {},
) {
  const infisical = new Map();
  for (const f of folders) {
    const { project: name = "", path } = typeof f === "string" ? { path: f } : f;
    infisical.set(
      folderKey(name, path),
      await list({
        project: infisicalProject(root, env, name),
        env: m.environments[envName].infisical,
        path,
        token: env.INFISICAL_TOKEN,
        domain: env.INFISICAL_DOMAIN || env.INFISICAL_API_URL,
      }),
    );
  }
  return infisical;
}

/**
 * sync.sh --apply's destinations: an optional row whose name Infisical shows unset (the folder was listed and
 * the name is not in it) is left as it is, as the dry run says, and is not handed to a script, where a "not
 * found" read would fail the run. A folder that could not be listed keeps its rows: the script's read then
 * fails and prints why.
 */
export function applyPlan(dests, infisical) {
  const keep = [];
  const unset = [];
  for (const d of dests) {
    const inf = infisical.get(folderKey(d.project, d.path));
    (d.optional && inf?.ok && !inf.names.has(d.name) ? unset : keep).push(d);
  }
  return { keep, unset };
}

/** Ask Infisical and every destination target once. */
export async function gather(m, dests, { root, envName, allFolders }) {
  const infisical = await listFolders(m, envName, allFolders, root);
  const listings = new Map();
  const ssmFolders = new Map();
  let encore;
  for (const d of dests) {
    const key = `${d.target} ${d.at}`;
    if (listings.has(key) || d.target === "runtime") continue;
    let l;
    if (d.target === "encore") l = encore ??= listEncore({ root });
    else if (d.target === "worker") l = listWorker({ root, worker: d.at });
    else if (d.target === "aws") l = listAws({ id: d.at, region: d.region });
    else if (d.target === "ssm") {
      // one describe-parameters per folder, shared by every name in it
      const path = d.at.slice(0, d.at.lastIndexOf("/"));
      const folder = `${d.region} ${path}`;
      if (!ssmFolders.has(folder)) ssmFolders.set(folder, listSsm({ path, region: d.region }));
      l = ssmFolders.get(folder);
    } else if (d.target === "eas") l = listEas({ root, environment: d.at });
    else if (d.target === "github") l = listGithub({ repo: m.github_repo, at: d.at });
    else l = listBox();
    listings.set(key, l);
  }
  return { infisical, listings };
}

/**
 * Names found at a listed destination that no manifest row puts there (any environment). Workers
 * and GitHub only: they list secrets alone, while an EAS environment also holds plaintext build
 * values (EXPO_PUBLIC_*) that its list does not tell apart.
 */
export function unmanaged(m, listings) {
  const out = [];
  for (const [key, l] of listings) {
    const [target, at] = key.split(" ");
    if (!l.ok || !["worker", "github"].includes(target)) continue;
    const expected = new Set(
      m.secrets.flatMap((r) =>
        r.to.filter((d) => d.target === target && d.at === at).map((d) => d.as ?? r.name),
      ),
    );
    for (const name of l.names.keys())
      if (!expected.has(name)) out.push(`${target} ${at}: ${name}`);
  }
  return out.sort();
}

export async function runManifestMode(argv, { wording = "doctor" } = {}) {
  const envName = argv[0];
  const root = repoRoot();
  const m = await readManifest();
  const errors = validate(m);
  if (errors.length)
    throw new Error(
      `manifest.yaml: ${errors[0]} (${errors.length} problems; run manifest.mjs --check)`,
    );
  const targets = listArg(argv, "--target");
  for (const t of targets)
    if (!TARGETS.includes(t)) throw new Error(`unknown target ${t} (${TARGETS.join(", ")})`);
  const only = listArg(argv, "--only");
  const everyRow = plan(m, { env: envName, only });
  const dests = targets.length ? everyRow.filter((d) => targets.includes(d.target)) : everyRow;
  const allFolders = foldersOf(everyRow);
  const { infisical, listings } = await gather(m, dests, { root, envName, allFolders });
  const envTypes = m.encore.env_types ?? {};

  console.log(
    `${wording === "sync" ? "Dry run" : "Secrets doctor"}: ${envName} (Infisical environment ${m.environments[envName].infisical}); names only, no value is read or shown`,
  );
  for (const [folder, l] of infisical) {
    console.log(`  Infisical ${folder}: ${l.ok ? `${l.names.size} keys` : `ERROR ${l.reason}`}`);
  }
  const listed = [...listings].map(
    ([k, l]) => `  ${k}: ${l.ok ? "listed" : `not checked (${l.reason})`}`,
  );
  for (const line of listed) console.log(line);
  console.log("");

  // Infisical presence for every row of the environment, even when --target narrows the destinations.
  // --strict: a target that could not be asked is a gap too (CI: an expired token must not go green).
  const strict = argv.includes("--strict");
  const results = assess(dests, { infisical, listings, envTypes, strict });
  const covered = new Set(results.map((r) => r.name));
  const firstOfName = (d, i, a) => a.findIndex((x) => x.name === d.name) === i;
  const infisicalOnly = assess(
    everyRow
      .filter((d) => !covered.has(d.name))
      .filter(firstOfName)
      .map((d) => ({ ...d, target: "infisical", at: "presence", as: d.name, region: "" })),
    { infisical, listings, envTypes },
  ).filter((r) => r.kind !== "runtime"); // only the problems: present names are not repeated
  for (const r of [...results, ...infisicalOnly]) console.log(formatLine(r, wording));

  const counts = {};
  for (const r of [...results, ...infisicalOnly]) counts[r.kind] = (counts[r.kind] ?? 0) + 1;
  const gaps = [...results, ...infisicalOnly].filter((r) => r.gap);
  const extra = unmanaged(m, listings);
  if (extra.length) {
    console.log("");
    for (const u of extra)
      console.log(
        `UNMANAGED            ${u}  (at the destination, in no manifest row: delete it there or add a row)`,
      );
  }
  console.log("");
  console.log(
    `summary ${envName}: ${Object.entries(counts)
      .map(([k, n]) => `${n} ${wording === "sync" ? SYNC_WORDS[k] : DOCTOR_WORDS[k]}`)
      .join(", ")}${extra.length ? `, ${extra.length} unmanaged` : ""}`,
  );
  return { results: [...results, ...infisicalOnly], gaps, unmanaged: extra };
}

// ---- command line ----

function arg(name) {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const first = process.argv[2];
  if (ENVS.includes(first) && process.argv.includes("--apply-plan")) {
    const argv = process.argv.slice(2);
    const m = await readManifest();
    const errors = validate(m);
    if (errors.length) throw new Error(`manifest.yaml: ${errors[0]} (run manifest.mjs --check)`);
    const targets = listArg(argv, "--target");
    for (const t of targets) if (!TARGETS.includes(t)) throw new Error(`unknown target ${t}`);
    const dests = plan(m, { env: first, only: listArg(argv, "--only"), targets });
    const { keep, unset } = applyPlan(
      dests,
      await listFolders(m, first, foldersOf(dests), repoRoot()),
    );
    for (const d of unset)
      console.error(
        `optional, unset  ${d.name} -> ${d.target} ${d.at}  (not in Infisical; left as it is)`,
      );
    for (const line of groupedPlan(keep)) console.log(line);
    return;
  }
  if (ENVS.includes(first)) {
    // --as-dry-run: sync.sh's dry run (its wording, exit 0); nothing else differs.
    const dry = process.argv.includes("--as-dry-run");
    const argv = process.argv.slice(2).filter((a) => a !== "--as-dry-run");
    const { gaps } = await runManifestMode(argv, { wording: dry ? "sync" : "doctor" });
    if (gaps.length && !dry) {
      console.log(
        `${gaps.length} gaps: fix them in Infisical, then node packages/academorix/cli/bin/academorix.mjs secrets sync ${first} (apps/academorix/docs/src/internal/runbooks/secrets-sync.md)`,
      );
      process.exitCode = 1;
    }
    return;
  }

  const root = repoRoot();
  const declared = declaredEncoreSecrets(root);
  for (const name of [...declared.keys()].sort()) {
    console.log(`${name.padEnd(36)} ${[...declared.get(name)].sort().join(", ")}`);
  }
  console.log(`${declared.size} application secrets declared in services/ (names only)`);

  const type = arg("--type");
  if (!type) return;
  if (!TYPES.includes(type)) throw new Error(`--type must be one of ${TYPES.join(", ")}`);
  const env = arg("--env");
  // `encore secret list` prints names and set/unset marks only; never `encore secret get`.
  const listed = execFileSync("encore", ["secret", "list"], {
    cwd: `${root}/services`,
    encoding: "utf8",
  });
  const { missing, undeclared } = compareSecrets(
    new Set(declared.keys()),
    parseSecretList(listed),
    {
      type,
      env,
    },
  );
  const where = env ? `${type} (or env ${env})` : type;
  for (const n of missing) console.log(`MISSING  ${n} has no value for ${where}`);
  for (const n of undeclared) console.log(`UNUSED   ${n} is stored but no service declares it`);
  console.log(`${missing.length} missing, ${undeclared.length} unused for ${where}`);
  if (missing.length) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(`doctor: ${e.message}`);
    process.exit(2);
  });
}
