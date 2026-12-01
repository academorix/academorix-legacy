// Reads a service: `service.declaration.ts` plus, in the split format, one `*.action.ts` /
// `*.query.ts` file per endpoint (cbc6fc6270:docs/plans/encore-declaration-format-2026-11.md). Both formats give
// the SAME internal model `parseDeclaration` returns today (`name`, `summary`, ..., `endpoints[]`,
// `handWritten`), so `validateDeclaration`, `validateFolder`, `emitAll` and `declarationHash` do not
// know which format the folder uses. Files are READ with the TypeScript parser and never run.
//
// The two formats:
//   inline  `service.declaration.ts` holds `endpoints: [...]` (the format of the twelve services converted
//           so far). Kept until M2 removes it; with `legacy: false` it is refused (G19).
//   split   no `endpoints` property; every `*.action.ts` / `*.query.ts` of the folder (any depth, the nearest
//           ancestor `service.declaration.ts` owns it) holds one `export const <name> = defineAction({...})`;
//           the optional `order: [names]` of the service file gives the order of `api.ts`.
//
// The model of a split service is built so that its canonical JSON is the one the inline format gives:
//   * a key is added to an endpoint ONLY when the file writes it (a key holding `undefined` prints as
//     `null` in the canonical JSON and changes the hash: the prototype's first bug);
//   * `endpoint { method, path, tags? }` becomes `http { method, path, expose: true, auth: true, tags? }`; an
//     `endpoint` that writes `expose: false` (and maybe `auth`) is `http` with exactly those keys;
//     `input` / `output` become `request` / `response`; `kind` and `name` come from the wrapper and the
//     export identifier;
//   * every file reference is relative to the file that holds it and is re-rooted to `./x` (relative to
//     the service folder) before the model is built;
//   * `key` and `order` stay out of the model (they are in `extras`); `meta` is in the model as today
//     (`hashModel` keeps only the part that changes the generated text).
//
// New refusals (all blocking, reported in the file and line they are in):
//   G13 kind_suffix_mismatch   a define call whose kind does not match the file suffix, or one in a file
//                              that is neither *.action.ts nor *.query.ts
//   G14 kind_declaration_count a *.action.ts / *.query.ts with no define call and no api(), with both, with
//                              two define calls, or whose call is not `export const <name> = define...({...})`
//                              (or that has another export)
//   G15 kind_class_name        the export identifier is not camelCase of the kebab-case file stem
//   G16 order_mismatch         `order` is not a permutation of the discovered endpoint names
//   G17 key_invalid / key_duplicate  `key` missing or not `<resource>.<verb>` (snake_case), or used twice
//   G18 format_mixed           an `endpoints` property together with a define file (or with `order`)
//   G19 endpoints_inline       an `endpoints` property, once the old format is removed (`legacy: false`)
// plus the existing ones on the file's own content (G4 an `endpoint` key other than method, path, tags; G8 a
// non-literal or a reference that leaves the service folder; `shape` an unknown key, as for an inline
// endpoint; G5 two endpoints of one name).
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, posix, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadTypeScript } from "#core/api/functions/handler-facts.function.mjs";
import {
  apiExports,
  literalReader,
  parseDeclaration,
  refusal,
  unwrap,
} from "./declaration.function.mjs";
import { DECLARATION_DIR, DECLARATION_PATH } from "./layout.function.mjs";
import {
  ACTION_FILE_KEYS,
  ACTION_KEY,
  DECLARATION_FILE,
  ENDPOINT_FILE_SUFFIX,
  ENDPOINT_OPTION_KEYS,
  FILE_STEM,
  FILE_TO_MODEL_KEY,
  QUERY_FILE_KEYS,
} from "./registry.function.mjs";

/** The repository that holds this script (the TypeScript parser is loaded from it). */
const toolsRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../../../..");
const SKIP_DIRS = new Set(["node_modules", "encore.gen", ".encore"]);
const DEFINE_KIND = { defineAction: "action", defineQuery: "query" };
const DEFINE_TEXT = /\bdefine(?:Action|Query)\b/;
/** What an old key becomes in a file, for the hint of an unknown-key refusal. */
const RENAMED = {
  http: "endpoint: { method, path }",
  request: "input",
  response: "output",
  name: "the export identifier is the name (export const <name> = ...)",
  kind: "defineAction / defineQuery says it",
};

// ---- names and references ----------------------------------------------------------------------

export const kebab = (s) => s.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
export const camel = (k) => k.replace(/-([a-z0-9])/g, (_, c) => c.toUpperCase());

// posix.relative / posix.join over a base deep enough that a few `..` stay inside it
const BASE = "/r/r/r/r/r/r/r/r/svc";

/** A service-root-relative ref ("./tree") as the specifier written in a file of `fileDir` ("actions"). */
export function toSpec(rootRel, fileDir) {
  if (typeof rootRel !== "string" || !rootRel.startsWith(".")) return rootRel;
  const r = posix.relative(posix.join(BASE, fileDir || "."), posix.join(BASE, rootRel));
  return r.startsWith(".") ? r : `./${r}`;
}

/**
 * The specifier written in a file of `fileDir`, re-rooted to the service folder ("../tree" in "actions"
 * becomes "./tree"). A specifier that is not relative (a package) is returned as written. One that leaves
 * the service folder is `null`, or its normalised form with `allowLeave` (a type import of a shared file).
 */
export function fromSpec(spec, fileDir, { allowLeave = false } = {}) {
  if (typeof spec !== "string" || !spec.startsWith(".")) return spec;
  const j = posix.normalize(posix.join(fileDir || ".", spec));
  if (j === ".." || j.startsWith("../")) return allowLeave ? j : null;
  return `./${j}`;
}

/**
 * Re-roots every file reference of a declaration (a `file` or `from` string that starts with a dot) from the folder
 * the declaration sits in to the service folder, the form the model, the hash and the checks use (`./x`, or
 * `../../lib/x` for something that leaves the folder). A reference is written from where it stands, like an import,
 * so the structure commands move a file and the reference follows.
 */
export function rerootRefs(value, dir) {
  if (!dir) return value;
  const walk = (v) => {
    if (Array.isArray(v)) return v.map(walk);
    if (v === null || typeof v !== "object") return v;
    const out = {};
    for (const [k, x] of Object.entries(v))
      out[k] =
        (k === "file" || k === "from") && typeof x === "string" && x.startsWith(".")
          ? fromSpec(x, dir, { allowLeave: true })
          : walk(x);
    return out;
  };
  return walk(value);
}

/**
 * The inverse of `rerootRefs`: every file reference of a model (service-folder form) written relative to `dir`,
 * the folder the declaration sits in (`./src/things` is `./things` in src/). For printing a declaration.
 */
export function unrootRefs(value, dir) {
  if (!dir) return value;
  const walk = (v) => {
    if (Array.isArray(v)) return v.map(walk);
    if (v === null || typeof v !== "object") return v;
    const out = {};
    for (const [k, x] of Object.entries(v))
      out[k] = (k === "file" || k === "from") && typeof x === "string" ? toSpec(x, dir) : walk(x);
    return out;
  };
  return walk(value);
}

// ---- one file ------------------------------------------------------------------------------------

const lineIn = (sf, node) => sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;

/** What a `.ts` file of the service folder is, as far as the split format is concerned. */
function classify(ts, text, rel, repoFile) {
  const sf = ts.createSourceFile(repoFile, text, ts.ScriptTarget.Latest, true);
  const calls = [];
  (function walk(n) {
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text in DEFINE_KIND)
      calls.push(n);
    ts.forEachChild(n, walk);
  })(sf);
  const suffixKind = rel.endsWith(ENDPOINT_FILE_SUFFIX.action)
    ? "action"
    : rel.endsWith(ENDPOINT_FILE_SUFFIX.query)
      ? "query"
      : null;
  return { sf, calls, suffixKind, apis: apiExports(ts, text, repoFile).length };
}

/** The identifier of the one `export const <name> = <call>` and why a file is not of that shape. */
function declarationShape(ts, sf, call) {
  let name = null;
  const other = [];
  for (const st of sf.statements) {
    if (ts.isExportAssignment(st)) other.push("export default");
    else if (ts.isExportDeclaration(st)) other.push("an export list");
    else if (st.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) {
      if (ts.isVariableStatement(st)) {
        for (const d of st.declarationList.declarations) {
          if (d.initializer && unwrap(ts, d.initializer) === call && ts.isIdentifier(d.name)) {
            if (st.declarationList.flags & ts.NodeFlags.Const) name = d.name.text;
            else other.push(`${d.name.text} (not const)`);
          } else other.push(d.name.getText(sf));
        }
      } else other.push(st.name?.getText(sf) ?? ts.SyntaxKind[st.kind]);
    }
  }
  if (name === null)
    return { name, why: "the call must be the value of `export const <name> = ...`" };
  if (other.length) return { name, why: `the file has another export: ${other.join(", ")}` };
  return { name, why: null };
}

/**
 * One declaration file -> `{ endpoint, key, locs, findings }`. `rel` is the path inside the service
 * folder, `repoFile` the path findings name. `endpoint` is the model entry (refs re-rooted), `locs` maps
 * a model path ("http.method", "handler.file") to `{ file, line }`, relative to the endpoint.
 */
function endpointOf(ts, c, rel, repoFile) {
  const { sf, calls, suffixKind: kind } = c;
  const call = calls[0];
  const { name } = declarationShape(ts, sf, call);
  const out = { endpoint: null, key: null, locs: new Map(), findings: [] };
  const where = (n) => ({ file: repoFile, line: lineIn(sf, n) });
  const reader = literalReader(ts, sf, repoFile, where);
  const arg = call.arguments.length === 1 ? unwrap(ts, call.arguments[0]) : null;
  if (!arg || !ts.isObjectLiteralExpression(arg)) {
    out.findings.push(
      refusal(
        "G8",
        repoFile,
        lineIn(sf, call),
        `${call.expression.text}() takes one object literal`,
        "write the options as one literal",
      ),
    );
    return out;
  }
  const v = reader.evalProps(arg, null);
  out.findings.push(...reader.findings);
  const at = (path) => reader.locs.get(path)?.line ?? lineIn(sf, call);
  const no = (rule, path, message, fix = null) =>
    out.findings.push(refusal(rule, repoFile, at(path), message, fix));
  const label = `${kind} ${name}`;

  const allowed = kind === "action" ? ACTION_FILE_KEYS : QUERY_FILE_KEYS;
  for (const k of Object.keys(v))
    if (!allowed.includes(k))
      no(
        "shape",
        k,
        `${label}: unknown key "${k}"${k in RENAMED ? ` (${RENAMED[k]})` : ""}; the keys of a ${kind} file are ${allowed.join(", ")}`,
      );

  // key (G17: shape here, uniqueness in the service)
  if (typeof v.key !== "string" || !ACTION_KEY.test(v.key))
    no(
      "G17",
      "key",
      `${label}: key must be "<resource>.<verb>", two snake_case words (found ${JSON.stringify(v.key ?? null)})`,
      'write key: "custom_attribute.create"',
    );
  else out.key = v.key;

  // endpoint -> http
  let http = null;
  if (v.endpoint === undefined) no("shape", "", `${label}: endpoint: { method, path } is required`);
  else if (v.endpoint === null || typeof v.endpoint !== "object" || Array.isArray(v.endpoint))
    no("shape", "endpoint", `${label}: endpoint is { method, path }`);
  else {
    http = {};
    for (const k of Object.keys(v.endpoint)) {
      if (!ENDPOINT_OPTION_KEYS.includes(k))
        no(
          "G4",
          `endpoint.${k}`,
          `${label}: endpoint.${k} is refused until a service needs it (then it is added with a test; expose and auth are true for an exposed endpoint and are not written)`,
        );
      else if (k !== "expose" && k !== "auth") http[k] = v.endpoint[k];
    }
    // An exposed endpoint (the default): `expose: true, auth: true`, injected, never written. An internal
    // endpoint or a cron target writes `expose: false` and, only with it, `auth`; a key is added to the model
    // only when the file writes it (`auth` absent stays absent: `api()` then has no `auth` either).
    const w = v.endpoint;
    if ("expose" in w) {
      if (w.expose !== false)
        no(
          "G4",
          "endpoint.expose",
          `${label}: endpoint.expose is written only as false (an exposed endpoint is the default: expose: true and auth: true are not written)`,
        );
      else {
        http.expose = false;
        if ("auth" in w) http.auth = w.auth;
      }
    } else {
      if ("auth" in w)
        no(
          "G4",
          "endpoint.auth",
          `${label}: endpoint.auth is written only with expose: false (an exposed endpoint is always auth: true)`,
        );
      http.expose = true;
      http.auth = true;
    }
  }

  // the model entry: a key only when the file writes it
  const e = { kind, name };
  for (const k of [
    "doc",
    "permission",
    "postReason",
    "idempotency",
    "audit",
    "prepare",
    "before",
    "afterCommit",
    "finish",
    "db",
    "typeImports",
    "handler",
    "meta",
  ])
    if (k in v && allowed.includes(k)) e[k] = v[k];
  if (http) e.http = http;
  if ("input" in v) e.request = v.input;
  if ("output" in v) e.response = v.output;

  // references: relative to the declaring file; re-root to the service folder
  const dir = posix.dirname(rel) === "." ? "" : posix.dirname(rel);
  const fix = (holder, prop, path, allowLeave = false) => {
    if (holder === null || typeof holder !== "object" || typeof holder[prop] !== "string") return;
    const r = fromSpec(holder[prop], dir, { allowLeave });
    if (r === null)
      no(
        "G8",
        path,
        `${label}: ${holder[prop]} leaves the service folder; a reference names a file of the service`,
      );
    else holder[prop] = r;
  };
  for (const k of ["handler", "prepare", "before", "afterCommit", "finish"])
    fix(e[k], "file", `${k}.file`);
  if (e.permission && typeof e.permission === "object" && e.permission.scope?.from)
    fix(e.permission.scope.from, "file", "permission.scope.from.file");
  if (e.meta && typeof e.meta === "object") fix(e.meta.input, "file", "meta.input.file");
  if (Array.isArray(e.typeImports))
    e.typeImports.forEach((t, i) => fix(t, "from", `typeImports.${i}.from`, true));

  out.endpoint = e;
  for (const [path, loc] of reader.locs) out.locs.set(translate(path), loc);
  out.locs.set("", where(call));
  return out;
}

/** A file path ("endpoint.method", "input") as the model names it ("http.method", "request"). */
function translate(path) {
  const [head, ...rest] = path.split(".");
  return [FILE_TO_MODEL_KEY[head] ?? head, ...rest].join(".");
}

/**
 * Read ONE declaration file on its own (tests, the printer's proof): `{ kind, name, key, endpoint,
 * findings }`. `file` is its path inside the service folder; the checks that need the folder (order,
 * duplicates, other files) belong to `readServiceFrom`.
 */
export function readEndpointFile(ts, text, file, repoFile = file) {
  const c = classify(ts, text, file, repoFile);
  const f = fileFindings(ts, c, file, repoFile);
  if (f.length) return { endpoint: null, key: null, findings: f };
  const r = endpointOf(ts, c, file, repoFile);
  return { endpoint: r.findings.length ? null : r.endpoint, key: r.key, findings: r.findings };
}

/** G13, G14 and G15 for one file that holds a define call or has an endpoint suffix. */
function fileFindings(ts, c, rel, repoFile) {
  const { sf, calls, suffixKind, apis } = c;
  const out = [];
  const bad = (rule, line, message, fix = null) =>
    out.push(refusal(rule, repoFile, line, message, fix));
  if (suffixKind === null) {
    if (calls.length)
      bad(
        "G13",
        lineIn(sf, calls[0]),
        `${calls[0].expression.text}() in a file that is neither *.action.ts nor *.query.ts (kind_suffix_mismatch)`,
        "name the file <name>.action.ts or <name>.query.ts",
      );
    return out;
  }
  for (const call of calls)
    if (DEFINE_KIND[call.expression.text] !== suffixKind)
      bad(
        "G13",
        lineIn(sf, call),
        `${call.expression.text}() in a ${ENDPOINT_FILE_SUFFIX[suffixKind]} file (kind_suffix_mismatch): an action is written in *.action.ts and a query in *.query.ts`,
        "rename the file or use the other define function",
      );
  if (out.length) return out;
  if (calls.length === 0) {
    if (apis === 0)
      bad(
        "G14",
        1,
        `${rel} holds neither a define call nor api() (kind_declaration_count)`,
        `write one export const <name> = ${suffixKind === "action" ? "defineAction" : "defineQuery"}({...})`,
      );
    return out; // api() and no define call: a hand-written endpoint file, skipped by discovery
  }
  if (apis > 0)
    bad(
      "G14",
      lineIn(sf, calls[0]),
      `${rel} holds both a define call and api() (kind_declaration_count): a declaration file and a hand-written endpoint are two files`,
    );
  if (calls.length > 1)
    bad(
      "G14",
      lineIn(sf, calls[1]),
      `${rel} holds ${calls.length} define calls (kind_declaration_count): one action or query per file`,
    );
  if (out.length) return out;
  const shape = declarationShape(ts, sf, calls[0]);
  if (shape.why) {
    bad("G14", lineIn(sf, calls[0]), `${rel}: ${shape.why} (kind_declaration_count)`);
    return out;
  }
  const stem = posix.basename(rel).slice(0, -ENDPOINT_FILE_SUFFIX[suffixKind].length);
  if (!FILE_STEM.test(stem) || camel(stem) !== shape.name)
    bad(
      "G15",
      lineIn(sf, calls[0]),
      `${rel}: the export ${shape.name} is not camelCase of the file stem "${stem}" (kind_class_name); the file is ${kebab(shape.name)}${ENDPOINT_FILE_SUFFIX[suffixKind]}`,
      `export const ${camel(stem)} = ... or rename the file to ${kebab(shape.name)}${ENDPOINT_FILE_SUFFIX[suffixKind]}`,
    );
  return out;
}

// ---- one service -----------------------------------------------------------------------------------

/**
 * Read a service folder. `dir` is the folder's path as findings name it ("services/academorix/academy/org-structure"),
 * `read(rel)` the text of a file of the folder or `undefined`, `list()` every file of the folder (paths
 * inside it, code-unit order). `legacy: false` refuses the inline format (G19, after M2).
 *
 * Returns `{ value, locs, findings, extras }`: `value` is the model (null when anything was refused),
 * `locs` maps a model path to a line of the service file or to `{ file, line }` of an endpoint file,
 * `extras` is `{ format, order, keys: Map(name -> key), files: Map(name -> path in the folder) }`.
 */
export function readServiceFrom(ts, { dir, read, list, legacy = true }) {
  const repo = (rel) => `${dir}/${rel}`;
  const declPath = repo(DECLARATION_PATH);
  const text = read(DECLARATION_PATH);
  if (text === undefined)
    return {
      value: null,
      locs: new Map(),
      findings: [refusal("G8", declPath, null, `${declPath} does not exist`)],
      extras: null,
    };
  const parsed = parseDeclaration(ts, text, declPath);
  if (!parsed.value) return { ...parsed, extras: null };
  const { locs } = parsed;
  const value = rerootRefs(parsed.value, DECLARATION_DIR);
  const inline = "endpoints" in value;

  // the files this service owns: no folder that holds its own service.declaration.ts
  const files = list();
  const nested = files
    .filter((f) => f.endsWith(`/${DECLARATION_FILE}`) && f !== DECLARATION_PATH)
    .map((f) => f.slice(0, -DECLARATION_FILE.length));
  const mine = files.filter(
    (f) =>
      f.endsWith(".ts") &&
      !f.endsWith(".test.ts") &&
      !f.endsWith(".d.ts") &&
      f !== DECLARATION_PATH &&
      !nested.some((n) => f.startsWith(n)),
  );

  const findings = [];
  const decls = [];
  let defineFiles = 0;
  let firstDefine = null;
  for (const rel of mine) {
    const suffixed =
      rel.endsWith(ENDPOINT_FILE_SUFFIX.action) || rel.endsWith(ENDPOINT_FILE_SUFFIX.query);
    const src = read(rel);
    if (src === undefined) continue;
    // an inline service has no declaration files: only the files that mention a define call are looked at
    if (!(suffixed && !inline) && !DEFINE_TEXT.test(src)) continue;
    const c = classify(ts, src, rel, repo(rel));
    if (c.calls.length) {
      defineFiles++;
      firstDefine ??= rel;
    }
    if (inline) continue;
    const f = fileFindings(ts, c, rel, repo(rel));
    findings.push(...f);
    if (!f.length && c.calls.length) decls.push({ rel, c });
  }

  if (inline) {
    if (!legacy)
      return refused(
        refusal(
          "G19",
          declPath,
          locOf(locs, "endpoints"),
          "the declaration lists its endpoints inline (endpoints_inline): the format is one *.action.ts / *.query.ts file per endpoint",
          `run node packages/academorix/cli/bin/academorix.mjs codemod declaration-to-actions ${dir.replace(/^services\//, "")} --write`,
        ),
      );
    if (defineFiles > 0 || "order" in value)
      return refused(
        refusal(
          "G18",
          declPath,
          locOf(locs, "order") ?? locOf(locs, "endpoints"),
          defineFiles > 0
            ? `the declaration has an endpoints property and ${firstDefine} holds a define call (format_mixed): a service is inline or split, not both`
            : "the declaration has an endpoints property and an order list (format_mixed): order belongs to the split format",
          "run the codemod, or delete one of the two",
        ),
      );
    return {
      value,
      locs,
      findings: [],
      extras: { format: "inline", order: null, keys: new Map(), files: new Map() },
    };
  }
  if (findings.length) return refused(...findings);

  // each file -> endpoint; two of one name are G5
  const byName = new Map();
  const keys = new Map();
  const where = new Map();
  for (const { rel, c } of decls) {
    const r = endpointOf(ts, c, rel, repo(rel));
    findings.push(...r.findings);
    if (r.findings.length) continue;
    const name = r.endpoint.name;
    if (byName.has(name)) {
      findings.push(
        refusal(
          "G5",
          repo(rel),
          lineIn(c.sf, c.calls[0]),
          `two endpoints are called ${name} (${where.get(name).rel} and ${rel})`,
        ),
      );
      continue;
    }
    byName.set(name, { ...r, rel, c });
    where.set(name, { rel });
  }
  // keys are unique inside the service (G17)
  const seenKey = new Map();
  for (const [name, r] of byName) {
    if (r.key === null) continue;
    if (seenKey.has(r.key))
      findings.push(
        refusal(
          "G17",
          repo(r.rel),
          r.locs.get("key")?.line ?? null,
          `key ${r.key} is used by ${seenKey.get(r.key)} and ${name} (key_duplicate)`,
        ),
      );
    else seenKey.set(r.key, name);
    keys.set(name, r.key);
  }
  if (findings.length) return refused(...findings);

  // order (G16): the explicit list, or the path order
  const names = [...byName.keys()];
  let order;
  if ("order" in value) {
    const o = value.order;
    const line = locOf(locs, "order");
    if (!Array.isArray(o) || o.some((n) => typeof n !== "string"))
      return refused(refusal("shape", declPath, line, "order is a list of endpoint names"));
    const missing = names.filter((n) => !o.includes(n));
    const unknown = [...new Set(o.filter((n) => !byName.has(n)))];
    const twice = [...new Set(o.filter((n, i) => o.indexOf(n) !== i))];
    if (missing.length || unknown.length || twice.length)
      return refused(
        refusal(
          "G16",
          declPath,
          line,
          `order is not a permutation of the endpoints found (order_mismatch)${missing.length ? `; missing from order: ${missing.join(", ")}` : ""}${unknown.length ? `; listed with no file: ${unknown.join(", ")}` : ""}${twice.length ? `; listed twice: ${twice.join(", ")}` : ""}`,
          "list every action and query file's export name once",
        ),
      );
    order = [...o];
  } else
    order = [...byName.values()]
      .sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0))
      .map((r) => r.endpoint.name);
  delete value.order;

  value.endpoints = order.map((n) => byName.get(n).endpoint);
  order.forEach((n, i) => {
    const r = byName.get(n);
    locs.set(`endpoints.${i}`, r.locs.get(""));
    for (const [path, loc] of r.locs) if (path !== "") locs.set(`endpoints.${i}.${path}`, loc);
  });
  if (order.length) locs.set("endpoints", locs.get("endpoints.0"));
  return {
    value,
    locs,
    findings: [],
    extras: {
      format: "split",
      order,
      keys: new Map(order.map((n) => [n, keys.get(n)])),
      files: new Map(order.map((n) => [n, byName.get(n).rel])),
    },
  };
}

function refused(...findings) {
  return { value: null, locs: new Map(), findings, extras: null };
}
function locOf(locs, path) {
  const l = locs.get(path);
  return l !== null && typeof l === "object" ? l.line : (l ?? null);
}

// ---- a folder on disk ------------------------------------------------------------------------------

/** Every file under `dir`, paths inside it, code-unit order, without the folders Encore and pnpm own. */
export function walkFolder(dir, base = dir) {
  const out = [];
  for (const name of readdirSync(dir).sort()) {
    if (SKIP_DIRS.has(name)) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walkFolder(p, base));
    else out.push(relative(base, p).split("\\").join("/"));
  }
  return out;
}

/**
 * Read the service folder `serviceRoot` (an absolute path, or one relative to the working directory).
 * `dir` is how findings name it (default: the folder's own path). Same result as `readServiceFrom`.
 */
export function readService(serviceRoot, { ts, dir, legacy = true } = {}) {
  const abs = resolve(serviceRoot);
  ts ??= loadTypeScript(toolsRoot);
  return readServiceFrom(ts, {
    dir: dir ?? serviceRoot.replace(/\/$/, ""),
    legacy,
    read: (rel) => (existsSync(join(abs, rel)) ? readFileSync(join(abs, rel), "utf8") : undefined),
    list: () => walkFolder(abs),
  });
}
