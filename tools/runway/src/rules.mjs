// The project-level rules of the runway standard: root file, accounts, region and data class, needs, image pins,
// managed services and derived triggers (contract: docs/plans/runway-standard-implementation-2026-11-17.md, section 4).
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
//   A4  E  an environment's account belongs to the provider its kind implies
//   A5  W  Encore Cloud staging / production (the legacy path); E once the root's `errorAfter` date has passed
//   A6  E  an AWS environment names no account
//   D1  E  personal / special data only in the root's regions (or a named exception); edge / none only for data none; W region unknown
//   D2  E  data other than none needs a backup (on the unit, or on the component)
//   D3  E  `needs[].provided-by`, `uses[]` and the root's `shared:` entries all resolve
//   D4  E  an image's tag and digest equal the ones in infra/platform/src/constructs/images.ts (skipped when absent)
//   M1  E  a `managed:` entry with data other than none has a backup; W an unknown region on personal data
//   T1  W  derived triggers differ from `legacy.triggers` (needs ./derive.mjs; skipped when it is missing)
//   S0     `withoutImageDigests`: a `sha256:` + 64 hex image digest is not a secret (used by check-runway's R10)
//
// Findings are { id, file, message }. Reads files only; nothing is changed, deployed or called over the network.

import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { loadSchema, validate } from "../../../ci/scripts/runway-lib.mjs";

// T1 needs worker D's derive.mjs; without it (not written yet, or broken) only T1 is skipped.
let deriveTriggers = null;
try {
  ({ deriveTriggers } = await import("./derive.mjs"));
} catch {
  /* T1 skipped */
}

const ROOT_FILE = "runway.yaml";
const IMAGES_TS = "infra/platform/src/constructs/images.ts";
// Files that carry a copy of the KS account id (A3).
const ID_COPIES = [
  "infra/platform/src/config.ts",
  "infra/video-analysis/src/config.ts",
  ".github/workflows/infra-platform.yml",
];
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
 *   today     a Date; A5 turns into an error after the root's `errorAfter` (default: now)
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
        `${v2Any.length} unit file${v2Any.length === 1 ? " is" : "s are"} version 2 but the tree has no root runway.yaml; add it (schema ci/schemas/runway.root.schema.json)`,
      );
  } else if (rootFile.error) {
    error("R0", rootFile.file, `does not parse as YAML (${rootFile.error}); fix the syntax`);
  } else {
    const problems = validate(rootFile.doc, loadSchema(abs, "root"));
    for (const p of problems)
      error("R0", rootFile.file, `${p} (see ci/schemas/runway.root.schema.json)`);
    rootOk = problems.length === 0;
  }

  // ---- Rules that need no root file.
  for (const u of v2) {
    checkBackups(u, error);
    checkImages(abs, u, error);
    checkTriggers(abs, u, warn);
  }
  if (!rootOk) return { errors, warnings };

  const r = rootFile.doc;
  const accounts = r.accounts;
  const allowed = (logical) => r.environments?.[logical]?.aws ?? [];
  const reserved = new Set(STRICT.flatMap(allowed)); // aliases that serve staging or production

  checkAccountsInRoot(abs, r, rootFile.file, units, error, warn);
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
      if (
        account !== undefined &&
        accounts[account] &&
        provider &&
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
      if (
        d.kind === "encore-service-group" &&
        (env.state === "legacy" || (account === "encore-cloud" && STRICT.includes(logical)))
      ) {
        const ends = r.legacy?.["encore-cloud"]?.endsWhen ?? env.endsWhen ?? "no end is stated";
        const after = r.legacy?.["encore-cloud"]?.errorAfter;
        const past = after !== undefined && today.toISOString().slice(0, 10) > after;
        const msg = `${rec.where} is on the legacy path (Encore Cloud); it ends when ${ends}${after ? ` (an error after ${after})` : ""}`;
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
  // A folder glob inside another folder glob of the other side is covered, not different
  // (the desktop shell's `apps/console/src-tauri/**` sits inside the old `apps/console/**`).
  const covers = (set, g) =>
    set.has(g) ||
    (g.endsWith("/**") && [...set].some((h) => h.endsWith("/**") && g.startsWith(h.slice(0, -2))));
  const onlyLegacy = [...mine].filter((g) => !covers(derived, g));
  const onlyDerived = [...derived].filter((g) => !covers(mine, g));
  if (onlyLegacy.length || onlyDerived.length)
    warn(
      "T1",
      u.file,
      `derived triggers differ from legacy.triggers: ${onlyLegacy.length ? `only legacy.triggers has ${names(onlyLegacy)}` : ""}${onlyLegacy.length && onlyDerived.length ? "; " : ""}${onlyDerived.length ? `only the derived set has ${names(onlyDerived)}` : ""}`,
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
