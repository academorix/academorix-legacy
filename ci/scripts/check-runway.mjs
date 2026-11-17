#!/usr/bin/env node
// Consistency check for every `runway.yaml` (plan docs/plans/deploy-units-2026-11-16.md, section 3).
//
//   node ci/scripts/check-runway.mjs [--root <dir>] [--json]
//
// Rules (E = error, W = warning; warnings never fail):
//   R1  E  every runway.yaml parses and validates against ci/schemas/runway.schema.json
//   R2  E  `unit` keys are unique
//   R3  E  every deployable folder is in exactly one unit's paths.own; every own folder exists
//   R4  E  `pnpm --filter <pkg> <script>` in build / checks names a real package script
//   R5  E  deploy.workflows and deploy.script exist; deploy.target is in the script usage and the workflow options
//   R6  E  secrets.ci appear in the unit's workflows or script; runtime / manual names appear in the repo
//   R7  E  Cloudflare units: environment targets and hosts appear in the unit's wrangler config
//   R8  E  a production environment deployed by workflow / eas is gated, and the gate workflow is called
//   R9  E  every own folder is matched by on.push.paths of the unit's deploy workflows
//   R10 E  no secret-looking value in the file (a value is never printed, only its line)
//   R11 W  a sibling figentra.yaml disagrees (secret names, hosts, health path, kind)
//   R12 W  paths.triggers lacks an own folder, or a glob matches no file
//
// Exit 1 when there is an error. Nothing is changed or deployed: this only reads files.

import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { parse } from "yaml";

import {
  isDirectory,
  listFiles,
  loadSchema,
  loadUnits,
  matchesAny,
  validate,
} from "./runway-lib.mjs";

const WORKFLOWS = ".github/workflows";
const GATE = "approve-production.yml";
const CLOUDFLARE = /^cloudflare-worker-/;
// Not read when looking for a secret name elsewhere in the repo.
const BINARY =
  /\.(png|jpe?g|gif|webp|avif|ico|icns|pdf|zip|gz|woff2?|ttf|otf|mp4|mov|webm|mp3|wav|glb|wasm|keystore|jar|bin)$/i;
const MAX_BYTES = 2 * 1024 * 1024;

// ---------------------------------------------------------------------------------------------
// Small readers

const read = (root, rel) => {
  try {
    return readFileSync(join(root, rel), "utf8");
  } catch {
    return null;
  }
};

/** JSONC text without comments (string-aware), enough for a text search of names. */
export function stripJsonComments(text) {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j;
    } else if (c === "/" && text[i + 1] === "/") {
      while (i < text.length && text[i] !== "\n") i++;
      out += "\n";
    } else if (c === "/" && text[i + 1] === "*") {
      const end = text.indexOf("*/", i + 2);
      i = end < 0 ? text.length : end + 1;
    } else out += c;
  }
  return out;
}

const wordRe = (name) =>
  new RegExp(`(?<![A-Za-z0-9_])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![A-Za-z0-9_])`);

/** The `on:` block of a parsed workflow (YAML 1.1 readers turn `on` into `true`). */
const onBlock = (doc) => doc?.on ?? doc?.[true] ?? {};

/** `pnpm --filter <pkg> <script>` pairs in a command line (a chain with && gives several). */
export function pnpmFilterCalls(command) {
  const calls = [];
  const re = /\bpnpm\s+(?:--filter|-F)[ =]+(\S+)\s+(?:run\s+)?(\S+)/g;
  for (const m of command.matchAll(re)) calls.push({ pkg: m[1], script: m[2] });
  return calls;
}

// pnpm commands that are not package scripts.
const PNPM_BUILTINS = new Set([
  "exec",
  "dlx",
  "install",
  "i",
  "add",
  "remove",
  "rm",
  "update",
  "up",
  "rebuild",
  "list",
  "ls",
  "why",
  "dedupe",
  "prune",
  "outdated",
]);

// R10: tight patterns on purpose (names in UPPER_CASE, hosts and paths must not match).
const SECRET_PATTERNS = [
  ["a private key header", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ["a long hex run", /(?<![0-9A-Za-z])[0-9a-fA-F]{32,}(?![0-9A-Za-z])/],
  [
    "a provider key prefix",
    /(?<![A-Za-z0-9])(?:sk_(?:live|test)_[A-Za-z0-9]{8,}|rk_(?:live|test)_[A-Za-z0-9]{8,}|sk-ant-[A-Za-z0-9_-]{8,}|ghp_[A-Za-z0-9]{20,}|gho_[A-Za-z0-9]{20,}|ghs_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|xox[baprs]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{35})/,
  ],
  ["credentials inside a URL", /:\/\/[^\s/:@]+:[^\s/@]+@/],
];

/** A base64-looking token: 40+ characters with upper, lower and a digit, and not a path (at most 2 slashes). */
function longBase64(line) {
  for (const m of line.matchAll(/[A-Za-z0-9+/=]{40,}/g)) {
    const t = m[0];
    if (/[A-Z]/.test(t) && /[a-z]/.test(t) && /\d/.test(t) && (t.match(/\//g) ?? []).length <= 2)
      return true;
  }
  return false;
}

/** Lines (1-based) of `text` that look like a secret value, with what they look like; never the value. */
export function secretLooking(text) {
  const hits = [];
  text.split(/\r?\n/).forEach((line, i) => {
    for (const [what, re] of SECRET_PATTERNS)
      if (re.test(line)) {
        hits.push({ line: i + 1, what });
        return;
      }
    if (longBase64(line)) hits.push({ line: i + 1, what: "a long base64 run" });
  });
  return hits;
}

// figentra kind word -> runway kinds that agree with it. Unknown words are not compared.
const FIGENTRA_KINDS = {
  "kind-encore-app": ["encore-app"],
  "kind-web-app": ["cloudflare-worker-vite", "cloudflare-worker-opennext"],
  "kind-web-nextjs": ["cloudflare-worker-opennext"],
  "kind-docs-site": [
    "cloudflare-worker-static",
    "cloudflare-worker-opennext",
    "cloudflare-worker-vite",
  ],
  "kind-sanity-studio": ["sanity-studio"],
};

// ---------------------------------------------------------------------------------------------
// The check

export function runCheck({ root = process.cwd() } = {}) {
  const abs = resolve(root);
  const errors = [];
  const warnings = [];
  const error = (id, file, message) => errors.push({ id, file, message });
  const warn = (id, file, message) => warnings.push({ id, file, message });

  const files = listFiles(abs);
  const fileSet = new Set(files);
  const runwayFiles = files.filter((f) => f.split("/").pop() === "runway.yaml");
  const loaded = loadUnits(abs, runwayFiles);
  const schema = loadSchema(abs);

  // Workflows, parsed once.
  const workflowCache = new Map();
  const workflow = (name) => {
    if (!workflowCache.has(name)) {
      const rel = `${WORKFLOWS}/${name}`;
      const text = read(abs, rel);
      let doc = null;
      let parseError = null;
      if (text !== null)
        try {
          doc = parse(text);
        } catch (e) {
          parseError = String(e.message ?? e).split("\n")[0];
        }
      workflowCache.set(name, { rel, text, doc, parseError });
    }
    return workflowCache.get(name);
  };
  const callsGate = (w) => {
    const jobs = w.doc?.jobs ?? {};
    const viaJobs = Object.values(jobs).some(
      (j) => typeof j?.uses === "string" && j.uses.endsWith(`/${GATE}`),
    );
    return (
      viaJobs ||
      new RegExp(`uses:\\s*\\./\\.github/workflows/${GATE.replace(".", "\\.")}`).test(w.text ?? "")
    );
  };

  // R1: parse and schema.
  const good = [];
  for (const u of loaded) {
    if (u.error) {
      error("R1", u.file, `does not parse as YAML (${u.error}); fix the syntax`);
      continue;
    }
    const problems = validate(u.doc, schema);
    for (const p of problems) error("R1", u.file, `${p} (see ci/schemas/runway.schema.json)`);
    if (!problems.length) good.push(u);
  }

  // R2: unique unit keys (over every file that has a string key, valid or not).
  const byKey = new Map();
  for (const u of loaded)
    if (typeof u.doc?.unit === "string")
      byKey.set(u.doc.unit, [...(byKey.get(u.doc.unit) ?? []), u.file]);
  for (const [key, where] of byKey)
    if (where.length > 1)
      for (const f of where)
        error(
          "R2",
          f,
          `unit "${key}" is also defined in ${where.filter((w) => w !== f).join(", ")}; rename one`,
        );

  // R3: ownership of deployable folders.
  const owners = new Map(); // folder -> [unit files]
  for (const u of good)
    for (const f of u.doc.paths.own) owners.set(f, [...(owners.get(f) ?? []), u]);
  for (const [folder, us] of owners) {
    if (us.length > 1)
      for (const u of us)
        error(
          "R3",
          u.file,
          `folder ${folder} is also owned by unit ${us
            .filter((x) => x !== u)
            .map((x) => x.doc.unit)
            .join(", ")}; keep it in one unit's paths.own`,
        );
    if (!isDirectory(join(abs, folder)))
      for (const u of us)
        error("R3", u.file, `paths.own folder ${folder} does not exist; fix the name or remove it`);
  }
  const deployable = new Set();
  for (const f of files) {
    const seg = f.split("/");
    if (seg.length >= 3 && ["apps", "workers", "infra"].includes(seg[0]))
      deployable.add(`${seg[0]}/${seg[1]}`);
    if (seg.length >= 4 && seg[0] === "apps" && seg[2] === "src-tauri")
      deployable.add(`apps/${seg[1]}/src-tauri`);
  }
  if (fileSet.has("services/encore.app")) deployable.add("services");
  for (const folder of [...deployable].sort())
    if (!owners.has(folder))
      error(
        "R3",
        folder,
        `deployable folder ${folder} is in no unit's paths.own; add it to the runway.yaml of its unit (or create ${folder}/runway.yaml)`,
      );

  // R4: pnpm --filter references.
  const packages = new Map(); // name -> scripts
  for (const f of files)
    if (f.endsWith("package.json") && f.split("/").pop() === "package.json") {
      try {
        const pkg = JSON.parse(read(abs, f) ?? "");
        if (typeof pkg.name === "string") packages.set(pkg.name, pkg.scripts ?? {});
      } catch {
        /* an unparsable package.json is not this check's business */
      }
    }
  for (const u of good) {
    const commands = [u.doc.build.command, ...u.doc.checks];
    for (const cmd of commands)
      for (const { pkg, script } of pnpmFilterCalls(cmd)) {
        const name = pkg.replace(/^\.\.\./, "").replace(/\.\.\.$/, "");
        if (/[*{}]|^\.{0,2}\//.test(name) || script.startsWith("-") || PNPM_BUILTINS.has(script))
          continue;
        const scripts = packages.get(name);
        if (!scripts)
          error(
            "R4",
            u.file,
            `"${cmd}": no workspace package named ${name}; use the name in its package.json`,
          );
        else if (!(script in scripts))
          error(
            "R4",
            u.file,
            `"${cmd}": package ${name} has no script "${script}"; add it to its package.json or fix the command`,
          );
      }
  }

  // R5: workflows, script, target.
  for (const u of good) {
    const d = u.doc.deploy;
    for (const name of d.workflows ?? []) {
      const w = workflow(name);
      if (w.text === null)
        error(
          "R5",
          u.file,
          `deploy.workflows names ${WORKFLOWS}/${name}, which does not exist; fix the name`,
        );
      else if (w.parseError) error("R5", u.file, `${w.rel} does not parse (${w.parseError})`);
    }
    let usage = null;
    if (d.script) {
      const text = read(abs, d.script);
      if (text === null)
        error("R5", u.file, `deploy.script ${d.script} does not exist; fix the path`);
      else
        usage = text
          .split(/\r?\n/)
          .filter((l) => /usage/i.test(l))
          .join("\n");
    }
    if (d.target) {
      if (usage !== null && !wordRe(d.target).test(usage))
        error(
          "R5",
          u.file,
          `deploy.target "${d.target}" is not in the usage line of ${d.script}; use a target the script accepts`,
        );
      if ((d.workflows ?? []).includes("frontends.yml")) {
        const w = workflow("frontends.yml");
        const options = onBlock(w.doc)?.workflow_dispatch?.inputs?.target?.options;
        if (w.doc && !Array.isArray(options))
          error(
            "R5",
            u.file,
            `${w.rel} has no workflow_dispatch input "target" with options; deploy.target "${d.target}" cannot be checked`,
          );
        else if (Array.isArray(options) && !options.includes(d.target))
          error(
            "R5",
            u.file,
            `deploy.target "${d.target}" is not one of the target options of ${w.rel} (${options.join(", ")}); fix it or add the option`,
          );
      }
    }
  }

  // R6: secret names.
  const wanted = new Map(); // name -> unit files that need it somewhere in the repo
  for (const u of good) {
    const d = u.doc.deploy;
    const ci = u.doc.secrets?.ci ?? [];
    if (ci.length) {
      const texts = [
        ...(d.workflows ?? []).map((n) => workflow(n).text),
        d.script ? read(abs, d.script) : null,
      ].filter((t) => t !== null);
      for (const name of ci)
        if (!texts.some((t) => wordRe(name).test(t)))
          error(
            "R6",
            u.file,
            `secrets.ci ${name} is not used by the unit's deploy workflows or script; fix the name, or move it to secrets.runtime / secrets.manual`,
          );
    }
    for (const name of [...(u.doc.secrets?.runtime ?? []), ...(u.doc.secrets?.manual ?? [])])
      wanted.set(name, [...(wanted.get(name) ?? []), u.file]);
  }
  if (wanted.size) {
    const missing = new Set(wanted.keys());
    for (const f of files) {
      if (!missing.size) break;
      if (f.split("/").pop() === "runway.yaml" || BINARY.test(f)) continue;
      const text = read(abs, f);
      if (text === null || text.length > MAX_BYTES) continue;
      for (const name of missing)
        if (text.includes(name) && wordRe(name).test(text)) missing.delete(name);
    }
    for (const name of missing)
      for (const f of wanted.get(name))
        error(
          "R6",
          f,
          `secret name ${name} appears nowhere else in the repo; fix the typo or point it at where it is read`,
        );
  }

  // R7: Cloudflare names and hosts in wrangler config.
  for (const u of good) {
    if (!CLOUDFLARE.test(u.doc.kind)) continue;
    const wrangler = u.doc.paths.own
      .flatMap((o) => ["wrangler.jsonc", "wrangler.json", "wrangler.toml"].map((n) => `${o}/${n}`))
      .find((p) => fileSet.has(p));
    if (!wrangler) {
      error(
        "R7",
        u.file,
        `kind ${u.doc.kind} but no wrangler.jsonc in ${u.doc.paths.own.join(", ")}; add it or fix the kind`,
      );
      continue;
    }
    const text = stripJsonComments(read(abs, wrangler) ?? "");
    for (const [env, e] of Object.entries(u.doc.environments)) {
      // A placeholder (pr-<N>, {slug}) cannot be searched literally.
      const concrete = (s) => !/[<{]/.test(s);
      if (
        e.target &&
        concrete(e.target) &&
        !text.includes(`"${e.target}"`) &&
        !text.includes(`'${e.target}'`)
      )
        error(
          "R7",
          u.file,
          `environments.${env}.target "${e.target}" is not a name in ${wrangler}; fix it or add the Worker name there`,
        );
      for (const h of e.hosts ?? [])
        if (!h.endsWith(".workers.dev") && concrete(h) && !text.includes(h))
          error(
            "R7",
            u.file,
            `environments.${env}.hosts "${h}" is not in ${wrangler}; add the route there or remove the host`,
          );
    }
  }

  // R8: production is gated.
  for (const u of good) {
    const prod = u.doc.environments.production;
    if (!prod || !["workflow", "eas"].includes(u.doc.deploy.by)) continue;
    if (!["approve-production", "e2e-gate"].includes(prod.approval))
      error(
        "R8",
        u.file,
        `environments.production.approval is "${prod.approval}"; a unit deployed by ${u.doc.deploy.by} needs approve-production (or e2e-gate)`,
      );
    else if (
      prod.approval === "approve-production" &&
      !(u.doc.deploy.workflows ?? []).some((n) => callsGate(workflow(n)))
    )
      error(
        "R8",
        u.file,
        `production is approve-production but none of deploy.workflows calls ${GATE}; list the workflow that does, or fix the approval`,
      );
  }

  // R9: a change inside the unit must start its workflow.
  for (const u of good) {
    if (!["workflow", "eas"].includes(u.doc.deploy.by)) continue;
    for (const name of u.doc.deploy.workflows ?? []) {
      const w = workflow(name);
      const paths = onBlock(w.doc)?.push?.paths;
      if (!Array.isArray(paths)) continue;
      const include = paths.filter((p) => typeof p === "string" && !p.startsWith("!"));
      for (const own of u.doc.paths.own)
        if (!matchesAny(`${own}/file`, include))
          error(
            "R9",
            u.file,
            `${w.rel} on.push.paths does not match ${own}; add "${own}/**" to the workflow (a change to the unit would not start it)`,
          );
    }
  }

  // R10: nothing that looks like a secret value, in any runway file (valid or not).
  for (const u of loaded) {
    const text = read(abs, u.file) ?? "";
    for (const h of secretLooking(text))
      error(
        "R10",
        u.file,
        `line ${h.line} looks like ${h.what}; secrets go in by NAME only, remove the value`,
      );
  }

  // R11: a sibling figentra.yaml (verify-only manifest) should say the same thing.
  for (const u of good) {
    const sib = u.dir === "." ? "figentra.yaml" : `${u.dir}/figentra.yaml`;
    if (!fileSet.has(sib)) continue;
    let fig;
    try {
      fig = parse(read(abs, sib) ?? "");
    } catch {
      warn("R11", u.file, `${sib} does not parse, so it was not compared`);
      continue;
    }
    if (!fig || typeof fig !== "object") continue;
    const mine = new Set([
      ...(u.doc.secrets?.ci ?? []),
      ...(u.doc.secrets?.runtime ?? []),
      ...(u.doc.secrets?.manual ?? []),
    ]);
    for (const store of Object.values(fig.secrets ?? {}))
      for (const name of store?.names ?? [])
        if (!mine.has(name))
          warn("R11", u.file, `${sib} lists secret ${name}, which runway.yaml does not`);
    const myHosts = new Set(Object.values(u.doc.environments).flatMap((e) => e.hosts ?? []));
    for (const list of Object.values(fig.capabilities?.["cap-custom-domains"]?.hosts ?? {}))
      for (const h of Array.isArray(list) ? list : [])
        if (!myHosts.has(h))
          warn("R11", u.file, `${sib} lists host ${h}, which no runway.yaml environment does`);
    const figHealth = fig.deploy?.health?.http;
    if (typeof figHealth === "string" && u.doc.health?.path && figHealth !== u.doc.health.path)
      warn(
        "R11",
        u.file,
        `health path differs: ${sib} says ${figHealth}, runway.yaml says ${u.doc.health.path}`,
      );
    const kinds = FIGENTRA_KINDS[fig.kind];
    if (kinds && !kinds.includes(u.doc.kind))
      warn("R11", u.file, `kind differs: ${sib} says ${fig.kind}, runway.yaml says ${u.doc.kind}`);
  }

  // R12: triggers cover the own folders and name real files.
  for (const u of good) {
    const triggers = u.doc.paths.triggers.filter((t) => !t.startsWith("!"));
    for (const own of u.doc.paths.own)
      if (!matchesAny(`${own}/file`, triggers))
        warn("R12", u.file, `paths.triggers does not cover own folder ${own}; add "${own}/**"`);
    for (const t of triggers)
      if (!files.some((f) => matchesAny(f, [t])))
        warn("R12", u.file, `paths.triggers "${t}" matches no file; fix or remove it`);
  }

  const order = (a, b) =>
    a.file.localeCompare(b.file) || a.id.localeCompare(b.id, "en", { numeric: true });
  errors.sort(order);
  warnings.sort(order);
  return { errors, warnings, runwayFiles: runwayFiles.length };
}

// ---------------------------------------------------------------------------------------------
// CLI

export function formatReport({ errors, warnings, runwayFiles }) {
  const lines = [];
  const all = [
    ...errors.map((f) => ({ ...f, level: "ERROR" })),
    ...warnings.map((f) => ({ ...f, level: "WARN" })),
  ].sort((a, b) => a.file.localeCompare(b.file));
  let last = null;
  for (const f of all) {
    if (f.file !== last && last !== null) lines.push("");
    last = f.file;
    lines.push(`${f.level} ${f.id} ${f.file}: ${f.message}`);
  }
  if (all.length) lines.push("");
  lines.push(
    `check-runway: ${errors.length} error${errors.length === 1 ? "" : "s"}, ${warnings.length} warning${warnings.length === 1 ? "" : "s"} (${runwayFiles} runway file${runwayFiles === 1 ? "" : "s"})`,
  );
  return lines.join("\n");
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const { values } = parseArgs({
    options: { root: { type: "string" }, json: { type: "boolean" } },
    strict: false,
  });
  const root = resolve(
    typeof values.root === "string"
      ? values.root
      : join(dirname(fileURLToPath(import.meta.url)), "..", ".."),
  );
  if (!existsSync(root)) {
    console.error(`check-runway: no such directory ${root}`);
    process.exit(2);
  }
  const result = runCheck({ root });
  if (values.json)
    console.log(JSON.stringify({ errors: result.errors, warnings: result.warnings }, null, 2));
  else console.log(formatReport(result));
  process.exit(result.errors.length ? 1 : 0);
}
