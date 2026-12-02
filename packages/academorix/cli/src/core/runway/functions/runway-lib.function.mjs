// Shared helpers for `runway.yaml` (the deploy description beside every deployable unit; plan
// cbc6fc6270:docs/plans/deploy-units-2026-11-16.md). Imported by check-runway.mjs and the deploy-plan collector.
// Not run by hand: `import { loadUnits, matchesAny } from "./runway-lib.function.mjs"`.
//
//   - finding and parsing the files (git when possible, a directory walk otherwise);
//   - a small JSON Schema validator, no dependency: only the keywords packages/academorix/cli/src/config/runway/runway.schema.json
//     uses, so an unknown keyword is ignored rather than half-implemented;
//   - the glob matcher behind `paths.triggers` (`**`, `*`, `?`, `{a,b}`), so the check and the
//     collector agree on what "changed" means.

import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

const SKIP_DIRS = new Set(["node_modules", ".git"]);
const here = dirname(fileURLToPath(import.meta.url));

function git(root, args) {
  return spawnSync("git", ["-C", root, ...args], {
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
  });
}

/** True when `root` is itself the top of a git work tree (not a folder inside someone else's). */
function isGitRoot(root) {
  const r = git(root, ["rev-parse", "--show-toplevel"]);
  if (r.status !== 0) return false;
  try {
    return realpathSync(r.stdout.trim()) === realpathSync(root);
  } catch {
    return false;
  }
}

function walk(root, rel, out) {
  let entries;
  try {
    entries = readdirSync(join(root, rel), { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    if (SKIP_DIRS.has(e.name)) continue;
    const p = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) walk(root, p, out);
    else if (e.isFile()) out.push(p);
  }
}

/**
 * Every file of the tree, repo-relative with `/`, sorted. In a git work tree: tracked plus untracked
 * files that are not ignored (a runway.yaml written but not yet committed still counts), minus files
 * deleted from disk. Elsewhere: a directory walk that skips node_modules and .git.
 */
export function listFiles(root) {
  const abs = resolve(root);
  let files;
  if (isGitRoot(abs)) {
    const r = git(abs, [
      "-c",
      "core.quotePath=false",
      "ls-files",
      "-z",
      "--cached",
      "--others",
      "--exclude-standard",
    ]);
    files = r.stdout.split("\0").filter(Boolean);
    files = [...new Set(files)].filter((f) => existsSync(join(abs, f)));
  } else {
    files = [];
    walk(abs, "", files);
  }
  return files.sort();
}

/** Repo-relative paths of every runway.yaml, sorted. */
export function findRunwayFiles(root) {
  return listFiles(root).filter((f) => basename(f) === "runway.yaml");
}

/** [{ file, dir, doc }] for every runway.yaml; a parse error comes back as { file, dir, error }. */
export function loadUnits(root, files = findRunwayFiles(root)) {
  const abs = resolve(root);
  // The repo-root runway.yaml is the project file (loadRoot), never a unit.
  return files
    .filter((file) => file !== ROOT_FILE)
    .map((file) => {
      const dir = dirname(file);
      try {
        return { file, dir, doc: parse(readFileSync(join(abs, file), "utf8")) };
      } catch (e) {
        return { file, dir, error: String(e.message ?? e).split("\n")[0] };
      }
    });
}

/** Schema files by name: version 1 units (default), version 2 units, and the root file. */
const SCHEMA_FILES = {
  unit: "runway.schema.json",
  "unit-v2": "runway.v2.schema.json",
  root: "runway.root.schema.json",
};

/**
 * A runway schema from `root`, or the one beside this script when `root` is a bare fixture tree.
 * `kind` is "unit" (version 1, the default), "unit-v2" or "root".
 */
export function loadSchema(root, kind = "unit") {
  const file = SCHEMA_FILES[kind];
  if (!file) throw new Error(`unknown runway schema kind ${kind}`);
  for (const base of [resolve(root), resolve(here, "..", "..", "..", "..", "..", "..", "..")]) {
    const p = join(base, "packages", "academorix", "cli", "src", "config", "runway", file);
    if (existsSync(p)) return JSON.parse(readFileSync(p, "utf8"));
  }
  throw new Error(`packages/academorix/cli/src/config/runway/${file} not found`);
}

/** The repo-root file (`runway.yaml` at the top: the whole project's needs, not a unit). */
export const ROOT_FILE = "runway.yaml";

/** { file, doc } | { file, error } for the root file, or null when the tree has none. */
export function loadRoot(root) {
  const abs = resolve(root);
  const p = join(abs, ROOT_FILE);
  if (!existsSync(p)) return null;
  try {
    return { file: ROOT_FILE, doc: parse(readFileSync(p, "utf8")) };
  } catch (e) {
    return { file: ROOT_FILE, error: String(e.message ?? e).split("\n")[0] };
  }
}

// ---------------------------------------------------------------------------------------------
// JSON Schema subset

const typeOf = (v) =>
  v === null ? "null" : Array.isArray(v) ? "array" : Number.isInteger(v) ? "integer" : typeof v;

const isType = (v, t) => {
  const actual = typeOf(v);
  return actual === t || (t === "number" && actual === "integer");
};

const show = (v) => {
  const s = JSON.stringify(v);
  return s && s.length > 60 ? `${s.slice(0, 57)}...` : s;
};

function resolveRef(ref, root) {
  if (!ref.startsWith("#/")) throw new Error(`unsupported $ref ${ref}`);
  let node = root;
  for (const part of ref.slice(2).split("/")) node = node?.[part];
  if (!node) throw new Error(`unresolved $ref ${ref}`);
  return node;
}

function check(value, schema, path, rootSchema, out) {
  if (schema.$ref) return check(value, resolveRef(schema.$ref, rootSchema), path, rootSchema, out);
  const at = path || "(root)";

  if (schema.type !== undefined) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!types.some((t) => isType(value, t))) {
      out.push(`${at}: expected ${types.join(" or ")}, got ${typeOf(value)}`);
      return; // the keywords below assume the type
    }
  }
  if ("const" in schema && JSON.stringify(value) !== JSON.stringify(schema.const))
    out.push(`${at}: must be ${show(schema.const)}, got ${show(value)}`);
  if (schema.enum && !schema.enum.some((e) => JSON.stringify(e) === JSON.stringify(value)))
    out.push(`${at}: must be one of ${schema.enum.map(show).join(", ")}, got ${show(value)}`);

  if (typeof value === "string") {
    if (schema.minLength !== undefined && value.length < schema.minLength)
      out.push(`${at}: must not be shorter than ${schema.minLength} characters`);
    if (schema.pattern !== undefined && !new RegExp(schema.pattern).test(value))
      out.push(`${at}: ${show(value)} does not match ${schema.pattern}`);
  }

  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems)
      out.push(`${at}: needs at least ${schema.minItems} item${schema.minItems === 1 ? "" : "s"}`);
    if (schema.items)
      value.forEach((item, i) => check(item, schema.items, `${path}[${i}]`, rootSchema, out));
  }

  if (value && typeof value === "object" && !Array.isArray(value)) {
    const keys = Object.keys(value);
    const props = schema.properties ?? {};
    const sub = (k) => (path ? `${path}.${k}` : k);
    for (const k of schema.required ?? []) if (!(k in value)) out.push(`${sub(k)}: required`);
    if (schema.minProperties !== undefined && keys.length < schema.minProperties)
      out.push(
        `${at}: needs at least ${schema.minProperties} propert${schema.minProperties === 1 ? "y" : "ies"}`,
      );
    if (schema.propertyNames?.enum) {
      for (const k of keys)
        if (!schema.propertyNames.enum.includes(k))
          out.push(`${sub(k)}: name must be one of ${schema.propertyNames.enum.join(", ")}`);
    }
    for (const k of keys) {
      if (k in props) check(value[k], props[k], sub(k), rootSchema, out);
      else if (schema.additionalProperties === false) out.push(`${sub(k)}: unknown property`);
      else if (schema.additionalProperties && typeof schema.additionalProperties === "object")
        check(value[k], schema.additionalProperties, sub(k), rootSchema, out);
    }
  }
}

/** Validate `doc` against `schema`; returns an array of "path: message" strings (empty = valid). */
export function validate(doc, schema) {
  const out = [];
  check(doc, schema, "", schema, out);
  return out;
}

// ---------------------------------------------------------------------------------------------
// Globs

/**
 * A glob as an anchored RegExp. `**` crosses folders (`**` + `/` also matches no folder at all),
 * `*` stays inside one segment, `?` is one character, `{a,b}` alternatives (nestable).
 */
export function globToRegExp(glob) {
  let re = "";
  let depth = 0;
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*") {
      if (glob[i + 1] === "*") {
        i++;
        if (glob[i + 1] === "/") {
          i++;
          re += "(?:.*/)?";
        } else re += ".*";
      } else re += "[^/]*";
    } else if (c === "?") re += "[^/]";
    else if (c === "{") {
      depth++;
      re += "(?:";
    } else if (c === "}" && depth > 0) {
      depth--;
      re += ")";
    } else if (c === "," && depth > 0) re += "|";
    else re += c.replace(/[.+^$()|[\]\\{}]/g, "\\$&");
  }
  while (depth-- > 0) re += ")"; // an unclosed { is closed rather than thrown on
  return new RegExp(`^${re}$`);
}

const cache = new Map();
const compiled = (glob) => {
  let re = cache.get(glob);
  if (!re) cache.set(glob, (re = globToRegExp(glob)));
  return re;
};

/** True when `path` matches at least one glob (a leading `!` is not a pattern here: callers skip it). */
export function matchesAny(path, globs) {
  return globs.some((g) => compiled(g).test(path));
}

export const isDirectory = (p) => {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
};
