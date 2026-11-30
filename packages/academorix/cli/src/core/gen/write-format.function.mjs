// The printer of the split declaration format (cbc6fc6270:docs/plans/encore-declaration-format-2026-11.md): the
// model -> `*.action.ts` / `*.query.ts` files and the service file. One printer for the codemod
// (codemods/declaration-to-actions.mjs), for the tests and for any later codemod that writes
// declarations (platform-foundations' `to-declaration`); `read-service.mjs` is its inverse.
//
// The text is not formatted here (the repository's oxfmt is the caller's, like the generator's): pass
// `format(virtualPath, text)` to get formatted text. Refs are written relative to the file that holds
// them, like an import ("../custom-attributes" from actions/). A key holding `undefined` is never printed.
import { DECLARATION_DIR, DECLARATION_PATH } from "./layout.function.mjs";
import { camel, kebab, toSpec, unrootRefs } from "./read-service.function.mjs";
import { ENDPOINT_FILE_SUFFIX } from "./registry.function.mjs";

export { camel, kebab };

// ---- literals --------------------------------------------------------------------------------------

const IDENT = /^[A-Za-z_$][\w$]*$/;
/** True for a character a template literal would not read back as written (or that is invisible). */
const unsafeInTemplate = (ch) => {
  const c = ch.charCodeAt(0);
  return (c < 32 && c !== 10 && c !== 9) || c === 127 || c === 0x2028 || c === 0x2029;
};
/** A string literal: a template literal for text with line breaks, JSON otherwise. */
function str(s) {
  if (s.includes("\n") && ![...s].some(unsafeInTemplate))
    return `\`${s.replace(/\\/g, "\\\\").replace(/`/g, "\\`").replace(/\$\{/g, "\\${")}\``;
  return JSON.stringify(s);
}

/** Any model value as a TypeScript literal on one line (`oxfmt` wraps it). */
export function lit(v) {
  if (v === null) return "null";
  if (typeof v === "string") return str(v);
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (Array.isArray(v)) return `[${v.map(lit).join(", ")}]`;
  if (typeof v === "object") {
    const parts = Object.entries(v)
      .filter(([, x]) => x !== undefined)
      .map(([k, x]) => `${IDENT.test(k) ? k : JSON.stringify(k)}: ${lit(x)}`);
    return parts.length ? `{ ${parts.join(", ")} }` : "{}";
  }
  throw new Error(`cannot print ${typeof v} as a literal`);
}

// ---- keys ------------------------------------------------------------------------------------------

const VERBS = new Set(
  "create update archive list get save publish discard assign revoke record appeal edit register decide end complete skip finish issue resolve submit confirm retry".split(
    " ",
  ),
);
const snake = (words) => words.map((w) => w.toLowerCase()).join("_");

/**
 * The key the codemod proposes (Appendix A of the format spec): split the name into camelCase words; a
 * known verb first, with more words after it, gives `<rest>.<verb>`; otherwise `<all words>.get` for a
 * query and `.run` for an action. A reviewer corrects the poor ones (the codemod's table lists them).
 */
export function proposeKey(name, kind) {
  const words = name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").split(" ");
  if (VERBS.has(words[0].toLowerCase()) && words.length > 1)
    return `${snake(words.slice(1))}.${words[0].toLowerCase()}`;
  return `${snake(words)}.${kind === "query" ? "get" : "run"}`;
}

// ---- layouts ---------------------------------------------------------------------------------------

/** The folder (inside the service folder) a file of `kind` goes to: "" (root), "actions", "src/modules/<m>/actions". */
export function layoutDir(kind, layout = "folders", module = "service") {
  const folder = kind === "action" ? "actions" : "queries";
  if (layout === "root") return "";
  if (layout === "modules") return `src/modules/${module}/${folder}`;
  if (layout === "folders") return folder;
  throw new Error(`unknown layout ${layout} (root, folders, modules)`);
}

// ---- an endpoint file ------------------------------------------------------------------------------

/** The refs of an endpoint written for a file of `dir`: every `file` / `from` re-expressed relative to it. */
function refsToSpecs(e, dir) {
  const m = (r) => (r === undefined || r === null ? r : { ...r, file: toSpec(r.file, dir) });
  const out = { ...e };
  for (const k of ["handler", "prepare", "before", "afterCommit", "finish"])
    if (e[k] !== undefined) out[k] = m(e[k]);
  if (e.typeImports !== undefined)
    out.typeImports = e.typeImports.map((t) => ({ ...t, from: toSpec(t.from, dir) }));
  const sc = e.permission?.scope;
  if (sc && typeof sc === "object")
    out.permission = { ...e.permission, scope: { ...sc, from: m(sc.from) } };
  if (e.meta?.input) out.meta = { ...e.meta, input: m(e.meta.input) };
  return out;
}

const FIELD_ORDER = [
  "key",
  "doc",
  "endpoint",
  "permission",
  "postReason",
  "idempotency",
  "audit",
  "prepare",
  "before",
  "afterCommit",
  "finish",
  "db",
  "input",
  "output",
  "typeImports",
  "handler",
  "meta",
];

/**
 * One model endpoint -> `{ path, text }`: `path` is inside the service folder (`<dir>/<kebab(name)>.<kind>.ts`),
 * `text` the unformatted source. `opts`: `serviceId` ("academorix/structure": the depth of the kit import),
 * `dir` (the folder inside the service, "" for the root; default the `folders` layout), `key` (default:
 * `proposeKey`), `comments` (what `endpointComments` found for this endpoint: they are written back where
 * they were), `format(virtualPath, text)` (formats `text`; the virtual path is `services/<id>/<path>`).
 */
export function printEndpointFile(model, { serviceId, dir, key, comments, format } = {}) {
  const d = dir ?? layoutDir(model.kind);
  const e = refsToSpecs(model, d);
  const fn = e.kind === "action" ? "defineAction" : "defineQuery";
  const fields = {
    key: key ?? proposeKey(e.name, e.kind),
    doc: e.doc,
    endpoint: e.http && {
      method: e.http.method,
      path: e.http.path,
      // an internal endpoint or a cron target: `expose: false`, and `auth` only when the model has it
      ...(e.http.expose === false ? { expose: false } : {}),
      ...(e.http.expose === false && e.http.auth !== undefined ? { auth: e.http.auth } : {}),
      ...(e.http.tags !== undefined ? { tags: e.http.tags } : {}),
      ...(e.http.sensitive !== undefined ? { sensitive: e.http.sensitive } : {}),
    },
    permission: e.permission,
    postReason: e.postReason,
    idempotency: e.idempotency,
    audit: e.audit,
    prepare: e.prepare,
    before: e.before,
    afterCommit: e.afterCommit,
    finish: e.finish,
    db: e.db,
    input: e.request,
    output: e.response,
    typeImports: e.typeImports,
    handler: e.handler,
    meta: e.meta,
  };
  const c = comments ?? { head: [], before: {}, after: {}, tail: [] };
  const printed = FIELD_ORDER.filter((k) => fields[k] !== undefined);
  const lines = [];
  // a comment of a property the file does not write (kind, name) goes above the export
  const head = [...c.head];
  for (const [k, list] of [...Object.entries(c.before), ...Object.entries(c.after)])
    if (!printed.includes(k)) head.push(...list);
  for (const k of printed) {
    for (const t of c.before[k] ?? []) lines.push(`  ${t}`);
    lines.push(`  ${k}: ${lit(fields[k])},${c.after[k]?.length ? ` ${c.after[k].join(" ")}` : ""}`);
  }
  for (const t of c.tail) lines.push(`  ${t}`);
  const depth = serviceId.split("/").length + (d ? d.split("/").length : 0);
  const kit = `${"../".repeat(depth)}platform/service-kit/kit/declaration`;
  const above = head.length ? `${head.join("\n")}\n` : "";
  const text = `import { ${fn} } from "${kit}";\n\n${above}export const ${e.name} = ${fn}({\n${lines.join("\n")}\n});\n`;
  const path = `${d ? `${d}/` : ""}${kebab(e.name)}${ENDPOINT_FILE_SUFFIX[e.kind]}`;
  return { path, text: format ? format(`services/${serviceId}/${path}`, text) : text };
}

// ---- the service file ------------------------------------------------------------------------------

const SERVICE_ORDER = [
  "name",
  "summary",
  "preset",
  "middlewares",
  "edgeProof",
  "database",
  "gate",
  "idempotency",
  "audit",
  "erasure",
  "resources",
  "generated",
  "workflows",
  "order",
  "handWritten",
];

/**
 * The whole `service.declaration.ts` of a model: its keys in the usual order, `endpoints` replaced by
 * `order` (the endpoint names, or `opts.order`). `header` is a block comment text put above the export.
 * The codemod does NOT use this on an existing file (it edits the file, so comments survive; see
 * `convertServiceFile`); this is for a service written from a model (tests, `to-declaration`).
 */
export function printServiceFile(model, { serviceId, order, header, format } = {}) {
  const { endpoints, ...rest } = model;
  // the declaration sits in src/: a reference in it is written from there, like an import
  const o = unrootRefs(
    { ...rest, order: order ?? (endpoints ?? []).map((e) => e.name) },
    DECLARATION_DIR,
  );
  const keys = [...SERVICE_ORDER, ...Object.keys(o).filter((k) => !SERVICE_ORDER.includes(k))];
  const lines = keys.filter((k) => o[k] !== undefined).map((k) => `  ${k}: ${lit(o[k])},`);
  const kit = `${"../".repeat(serviceId.split("/").length + 1)}platform/service-kit/kit/declaration`;
  const head = header ? `\n/*\n${header}\n */\n` : "";
  const text = `import { defineService } from "${kit}";\n${head}\nexport const declaration = defineService({\n${lines.join("\n")}\n});\n`;
  return format ? format(`services/${serviceId}/${DECLARATION_PATH}`, text) : text;
}

/** The object literal of `export const declaration = defineService({...})` and its `endpoints` property. */
function declarationObject(ts, sf) {
  let obj = null;
  for (const st of sf.statements)
    if (ts.isVariableStatement(st))
      for (const d of st.declarationList.declarations)
        if (ts.isIdentifier(d.name) && d.name.text === "declaration") {
          let n = d.initializer;
          while (n && (ts.isParenthesizedExpression(n) || ts.isAsExpression(n))) n = n.expression;
          if (n && ts.isCallExpression(n) && ts.isObjectLiteralExpression(n.arguments[0]))
            obj = n.arguments[0];
        }
  if (!obj) throw new Error("service.declaration.ts has no defineService({...}) literal");
  const prop = obj.properties.find(
    (p) =>
      ts.isPropertyAssignment(p) &&
      (p.name.text === "endpoints" || p.name.getText(sf) === '"endpoints"'),
  );
  if (!prop) throw new Error("service.declaration.ts has no endpoints property");
  return { obj, prop };
}

/** The property key of a property assignment, or null. */
const keyOf = (ts, p) =>
  ts.isPropertyAssignment(p) && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name))
    ? p.name.text
    : null;

/** The model key as the file names it: `http` is written `endpoint`, `request` `input`, `response` `output`. */
const FILE_FIELD = { http: "endpoint", request: "input", response: "output" };

/**
 * The comments inside the `endpoints` property of an inline declaration, by endpoint name, so the
 * codemod writes them back into the endpoint file where they were: `{ head, before, after, tail }`
 * (`head`: above the element; `before[field]` / `after[field]`: above / after a property on its line,
 * `field` as the NEW file names it; `tail`: after the last property). Returns `{ byName, unsupported }`:
 * `unsupported` lists the lines of comments in a place that has no counterpart (inside a nested value,
 * between `defineQuery(` and its object, before the `[`), which the codemod refuses (a person moves
 * them first). Comments are matched on the text with every literal blanked, so a `//` in a string
 * is not one.
 */
export function endpointComments(ts, text) {
  const sf = ts.createSourceFile("service.declaration.ts", text, ts.ScriptTarget.Latest, true);
  const { prop } = declarationObject(ts, sf);
  const byName = new Map();
  const unsupported = [];
  const start = prop.getStart(sf);
  const lineAt = (pos) => sf.getLineAndCharacterOfPosition(pos).line + 1;

  let blanked = text.slice(0, prop.end);
  (function walk(n) {
    if (
      ts.isStringLiteral(n) ||
      ts.isNoSubstitutionTemplateLiteral(n) ||
      ts.isTemplateExpression(n) ||
      ts.isRegularExpressionLiteral(n)
    ) {
      const a = n.getStart(sf);
      blanked = `${blanked.slice(0, a)}${" ".repeat(n.end - a)}${blanked.slice(n.end)}`;
    } else ts.forEachChild(n, walk);
  })(prop);
  const comments = [];
  for (const m of blanked.slice(start).matchAll(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g)) {
    const pos = start + m.index;
    comments.push({
      pos,
      end: pos + m[0].length,
      text: text.slice(pos, pos + m[0].length).trimEnd(),
    });
  }
  if (!comments.length) return { byName, unsupported };

  const init = prop.initializer;
  let arr = init;
  while (arr && (ts.isParenthesizedExpression(arr) || ts.isAsExpression(arr))) arr = arr.expression;
  const elements = arr && ts.isArrayLiteralExpression(arr) ? [...arr.elements] : [];
  // each element: the object literal (maybe inside defineQuery(...)) and the endpoint's name
  const infos = elements.map((el) => {
    let o = el;
    while (o && (ts.isParenthesizedExpression(o) || ts.isAsExpression(o))) o = o.expression;
    if (o && ts.isCallExpression(o)) o = o.arguments[0];
    const name =
      o && ts.isObjectLiteralExpression(o)
        ? o.properties
            .map((p) => (keyOf(ts, p) === "name" ? p.initializer.text : null))
            .find(Boolean)
        : null;
    return { el, o: o && ts.isObjectLiteralExpression(o) ? o : null, name };
  });
  const slot = (name) => {
    if (!byName.has(name)) byName.set(name, { head: [], before: {}, after: {}, tail: [] });
    return byName.get(name);
  };
  const sameLine = (from, to) => !text.slice(from, to).includes("\n");
  // the end of a node including a comma that follows it
  const endWithComma = (n) => (text[n.end] === "," ? n.end + 1 : n.end);

  for (const c of comments) {
    const bad = () => unsupported.push(lineAt(c.pos));
    const i = infos.findIndex(
      (x, k) =>
        c.pos >= (k === 0 ? arr.getStart(sf) + 1 : endWithComma(infos[k - 1].el)) &&
        c.pos < endWithComma(x.el),
    );
    if (i < 0) {
      // after the last element: the tail of the last one
      const last = infos.at(-1);
      if (last?.name && c.pos >= endWithComma(last.el) && c.pos < arr.end)
        slot(last.name).tail.push(c.text);
      else bad();
      continue;
    }
    const x = infos[i];
    if (!x.o || !x.name) {
      bad();
      continue;
    }
    // a comment on the line of the previous element's end belongs to that one
    if (
      i > 0 &&
      c.pos < x.el.getStart(sf) &&
      infos[i - 1].name &&
      sameLine(endWithComma(infos[i - 1].el), c.pos)
    ) {
      slot(infos[i - 1].name).tail.push(c.text);
      continue;
    }
    const s = slot(x.name);
    if (c.pos < x.el.getStart(sf)) {
      s.head.push(c.text);
      continue;
    }
    const props = [...x.o.properties];
    if (c.pos < x.o.getStart(sf) || c.pos >= x.o.end) {
      bad();
      continue;
    }
    const k = props.findIndex((p) => c.pos >= p.getFullStart() && c.pos < endWithComma(p));
    if (k < 0) {
      // after the last property's comma, before the closing brace
      if (props.length && c.pos >= endWithComma(props.at(-1))) s.tail.push(c.text);
      else bad();
      continue;
    }
    const p = props[k];
    if (c.pos >= p.getStart(sf) && c.pos < p.end) {
      bad();
      continue;
    }
    const field = keyOf(ts, p);
    const fileField = FILE_FIELD[field] ?? field;
    // after the comma of the previous property on its line, or above this one
    if (k > 0 && c.pos < p.getStart(sf) && sameLine(endWithComma(props[k - 1]), c.pos)) {
      const prev = keyOf(ts, props[k - 1]);
      const f = FILE_FIELD[prev] ?? prev;
      (s.after[f] ??= []).push(c.text);
    } else if (c.pos >= p.end) (s.after[fileField] ??= []).push(c.text);
    else (s.before[fileField] ??= []).push(c.text);
  }
  return { byName, unsupported };
}

/**
 * Turn an existing inline `service.declaration.ts` into the split one by editing its text: the
 * `endpoints` property becomes `order: [...]` IN PLACE (every comment and the header block stay where
 * they are; a comment above `endpoints` stays above `order`), and `defineAction` / `defineQuery` leave
 * the kit import. Throws when there is no `endpoints` property. The comments INSIDE `endpoints` are not
 * kept here: `endpointComments` hands them to the endpoint files.
 */
export function convertServiceFile(ts, text, order) {
  const sf = ts.createSourceFile("service.declaration.ts", text, ts.ScriptTarget.Latest, true);
  const { prop } = declarationObject(ts, sf);
  const start = prop.getStart(sf);
  const edits = [[start, prop.end, `order: ${lit(order)}`]];
  for (const st of sf.statements) {
    if (
      !ts.isImportDeclaration(st) ||
      !/kit\/declaration"$|kit\/declaration'$/.test(st.moduleSpecifier.getText(sf))
    )
      continue;
    const nb = st.importClause?.namedBindings;
    if (!nb || !ts.isNamedImports(nb)) continue;
    const keep = nb.elements.filter(
      (el) => !["defineAction", "defineQuery"].includes(el.name.text),
    );
    edits.push([nb.getStart(sf), nb.end, `{ ${keep.map((el) => el.getText(sf)).join(", ")} }`]);
  }
  let out = text;
  for (const [a, b, t] of edits.sort((x, y) => y[0] - x[0]))
    out = out.slice(0, a) + t + out.slice(b);
  return out;
}
