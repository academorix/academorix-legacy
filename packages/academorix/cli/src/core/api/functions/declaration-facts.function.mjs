// What the encore-gen declarations say about each endpoint. Used by the action catalogue
// (packages/academorix/cli/src/core/scripts/api/action-catalogue.script.mjs).
//
// This file is an adapter. The declarations themselves are read by encore-gen's `readServiceFrom`
// (packages/academorix/cli/src/core/gen/functions/read-service.function.mjs), which reads both formats (inline `endpoints`
// array, and one `<kebab>.action.ts` / `<kebab>.query.ts` per endpoint) with the TypeScript parser,
// literals only, nothing run. Here the model it returns (`value.endpoints[]`) is turned into the
// shape the catalogue uses, and the catalogue keeps its own findings.
//
// Differences from the reader this file held before encore-gen published `readService`:
//   * a service is read whole: when encore-gen refuses any part of it (a non-literal, a bad file
//     name, two formats mixed, ...), no endpoint of that service is used and each refusal becomes
//     one `declaration-unreadable` finding with its file and line (`service.refusals`). The catalogue
//     then reads those rows from their handlers, as it does for a service with no declaration.
//   * an endpoint that was read but lacks a `permission` (or, for a write, an `audit` field) is not
//     usable and says so in its `problems`.
import { readFileSync } from "node:fs";
import { join, posix } from "node:path";
import { DECLARATION_FILE } from "../../gen/functions/registry.function.mjs";
import { readServiceFrom, walkFolder } from "../../gen/functions/read-service.function.mjs";

const byCodePoint = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** `a/b/c.ts` -> `a/b`; `c.ts` -> ``. */
const dirOf = (path) => {
  const i = path.lastIndexOf("/");
  return i < 0 ? "" : path.slice(0, i);
};

/** The 1-based line a `locs` entry names: a number (service file) or `{ file, line }` (endpoint file). */
const lineOf = (loc) => (loc && typeof loc === "object" ? (loc.line ?? null) : (loc ?? null));

/** One endpoint of the encore-gen model, in the shape the catalogue uses. */
function endpointOf({ e, index, locs, extras, declFile, dir }) {
  const problems = [];
  const out = {
    kind: e.kind,
    name: typeof e.name === "string" ? e.name : null,
    format: extras.format === "split" ? "file" : "inline",
    file: extras.format === "split" ? `${dir}/${extras.files.get(e.name)}` : declFile,
    line: lineOf(locs.get(`endpoints.${index}`)),
    method: typeof e.http?.method === "string" ? e.http.method : null,
    path: typeof e.http?.path === "string" ? e.http.path : null,
    doc: typeof e.doc === "string" ? e.doc : null,
    permission: null, // { member: boolean, keys: string[], scope }
    idempotency: null, // the op text, or null when none is declared
    audit: null, // the audit action, or null when none
    auditDeclared: false, // true when `audit` is written (`null` counts: "audits nothing")
    meta: e.meta && typeof e.meta === "object" && !Array.isArray(e.meta) ? e.meta : null,
    problems,
  };

  const perm = e.permission;
  if (perm === "member") out.permission = { member: true, keys: [], scope: null };
  else if (perm && typeof perm === "object" && typeof perm.key === "string")
    out.permission = { member: false, keys: [perm.key], scope: perm.scope ?? null };
  else if (perm === undefined) problems.push("permission is missing");
  else problems.push('permission is neither a key object nor "member"');

  if (e.kind === "action") {
    if (typeof e.idempotency?.op === "string") out.idempotency = e.idempotency.op;
    else problems.push("idempotency has no `op` text");
    if (e.audit === null) out.auditDeclared = true;
    else if (e.audit && typeof e.audit === "object" && typeof e.audit.action === "string") {
      out.auditDeclared = true;
      out.audit = e.audit.action;
    } else if (e.audit === undefined)
      problems.push("audit is missing (write `audit: null` for a write that audits nothing)");
    else problems.push("audit is neither null nor an `action` object");
  }
  // A field the catalogue needs and that is not readable keeps the endpoint out of use.
  out.usable =
    out.name !== null &&
    out.permission !== null &&
    (e.kind !== "action" || out.auditDeclared) &&
    !problems.some((p) => p.startsWith("permission") || p.startsWith("audit"));
  return out;
}

/** Read one service folder through encore-gen's reader and adapt the result. */
function readOne({ ts, dir, read, list }) {
  const declFile = `${dir}/${DECLARATION_FILE}`;
  const result = readServiceFrom(ts, { dir, read, list });
  const service = {
    name: posix.basename(dir),
    dir,
    file: declFile,
    endpoints: [],
    problems: [],
    refusals: [],
  };
  if (!result.value) {
    service.refusals = result.findings.map((f) => ({
      rule: f.rule,
      path: f.path ?? declFile,
      line: f.line ?? null,
      message: f.message,
    }));
    service.problems = service.refusals.map((r) => `${r.message} (${r.rule})`);
    return service;
  }
  const { value, locs, extras } = result;
  if (typeof value.name === "string") service.name = value.name;
  (value.endpoints ?? []).forEach((e, index) => {
    service.endpoints.push(endpointOf({ e, index, locs, extras, declFile, dir }));
  });
  return service;
}

/**
 * Read every service whose folder holds a `service.declaration.ts`. `paths` is every repository-
 * relative posix path to consider, `read(path)` the text of one.
 */
function readAll({ ts, paths, read }) {
  const sorted = [...paths].sort(byCodePoint);
  const dirs = sorted
    .filter((p) => posix.basename(p) === DECLARATION_FILE)
    .map(dirOf)
    .sort(byCodePoint);
  const services = dirs.map((dir) => {
    const prefix = `${dir}/`;
    const inside = sorted.filter((p) => p.startsWith(prefix)).map((p) => p.slice(prefix.length));
    return readOne({ ts, dir, read: (rel) => read(`${prefix}${rel}`), list: () => inside });
  });
  return { services };
}

/**
 * Read every declaration out of `files`, a record of repository-relative posix path -> text
 * (only `service.declaration.ts`, `*.action.ts`, `*.query.ts` and the files a declaration's
 * handlers live in need be present).
 *
 * Returns `{ services }`, sorted by folder; each service is
 *   { name, dir, file, endpoints: [endpoint...], problems: [string...], refusals: [...] }
 * and an endpoint is the shape of `endpointOf` above.
 */
export function readDeclarationsFrom({ ts, files }) {
  return readAll({ ts, paths: Object.keys(files), read: (p) => files[p] });
}

/** Walk `repoRoot/services` and read every declaration on disk. */
export function readDeclarations(repoRoot, ts) {
  const paths = walkFolder(join(repoRoot, "services")).map((p) => `services/${p}`);
  return readAll({
    ts,
    paths,
    read: (p) => {
      try {
        return readFileSync(join(repoRoot, p), "utf8");
      } catch {
        return undefined;
      }
    },
  });
}

/**
 * `"<service>.<endpoint>"` -> endpoint, for the endpoints the catalogue can use. The first one
 * wins when a key is declared twice; the duplicate is returned in `duplicates`.
 */
export function declaredIndex(result) {
  const index = new Map();
  const duplicates = [];
  for (const service of result.services) {
    for (const endpoint of service.endpoints) {
      if (!endpoint.usable) continue;
      const key = `${service.name}.${endpoint.name}`;
      if (index.has(key)) duplicates.push(key);
      else index.set(key, { ...endpoint, service: service.name, dir: service.dir });
    }
  }
  return { index, duplicates };
}
