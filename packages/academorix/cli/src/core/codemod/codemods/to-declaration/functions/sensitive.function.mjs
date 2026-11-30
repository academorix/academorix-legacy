// meta.sensitive for the endpoints the to-declaration codemod declares (check note, 17 Nov).
//
// The codemod used to write `sensitive: false` on every endpoint. For a service that holds special-category
// data (apps/academorix/docs/src/internal/privacy/field-classes.json, class `special`) that understates the catalogue and the AI tool
// table. It now DECIDES the value and says why, per endpoint:
//
//   true   the api() options already say `sensitive: true` (such an endpoint is still refused and stays by
//          hand, see the `http-option` reason; the decision is printed for it anyway), or
//   true   the service has a field classed `special` and the endpoint reads or writes an entity holding one
//          (best effort, below), or
//   true   the service has such a field and the codemod cannot tell which entity the endpoint touches
//          (unsure means true), and
//   false  otherwise.
//
// "The entity the endpoint touches" is read with the TypeScript parser, nothing is run: every identifier in
// the handler's steps (prepare, before, the transaction callback, afterCommit, finish) that names an entity
// of the service, plus the same for every function of the service the steps call, followed through the
// service's own files (by name). It is unsure (so true) when
//   - a call on the transaction (`em.find(x)`) names no entity of the service as its first argument, or runs
//     raw SQL (getConnection, execute, raw, getKnex),
//   - the transaction is handed to a function the service does not define (a helper in another package), or
//   - no entity of the service is named anywhere in the endpoint.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { unwrap } from "../../../../gen/functions/declaration.function.mjs";
import { FIELD_CLASSES_PATH } from "../../../../scripts/gen/field-classes.script.mjs";

/** Methods of an entity manager whose first argument is the entity class. */
const ENTITY_FIRST = new Set([
  "find",
  "findOne",
  "findOneOrFail",
  "findAll",
  "findAndCount",
  "findByCursor",
  "create",
  "count",
  "nativeUpdate",
  "nativeDelete",
  "upsert",
  "upsertMany",
  "insert",
  "insertMany",
  "getReference",
  "qb",
  "createQueryBuilder",
]);
const RAW = new Set(["getConnection", "execute", "raw", "getKnex"]);
const EM_NAMES = ["em", "tx", "manager"];

/**
 * The special fields of one service: `{ entities: Set<name>, special: Map<entity, field[]> }` from
 * apps/academorix/docs/src/internal/privacy/field-classes.json under `root`. A missing file or a service with no entry gives no special
 * fields (the codemod then says "not sensitive": there is nothing to compare with).
 */
export function loadFieldClasses(root, id) {
  const path = join(root, FIELD_CLASSES_PATH);
  const out = { entities: new Set(), special: new Map() };
  if (!existsSync(path)) return out;
  let doc;
  try {
    doc = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return out;
  }
  const entities = doc.services?.[id]?.entities ?? {};
  for (const [name, e] of Object.entries(entities)) {
    out.entities.add(name);
    const fields = Object.entries(e.fields ?? {})
      .filter(([, c]) => c === "special")
      .map(([f]) => f)
      .sort();
    if (fields.length) out.special.set(name, fields);
  }
  return out;
}

/** True when the api() options of `call` say `sensitive: true` (a literal). */
export function optionSensitive(ts, call) {
  const opts = call.arguments[0] && unwrap(ts, call.arguments[0]);
  if (!opts || !ts.isObjectLiteralExpression(opts)) return false;
  return opts.properties.some(
    (p) =>
      ts.isPropertyAssignment(p) &&
      (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)) &&
      p.name.text === "sensitive" &&
      p.initializer.kind === ts.SyntaxKind.TrueKeyword,
  );
}

/**
 * Every named function, method and const of a service's source files, by name: `name -> [node]`. `files` is
 * `[{ name, text }]`. A name defined twice keeps both (the scan reads both: unsure leans to more).
 */
export function helperIndex(ts, files) {
  const index = new Map();
  const add = (name, node) => index.set(name, [...(index.get(name) ?? []), node]);
  for (const f of files) {
    const sf = ts.createSourceFile(f.name, f.text, ts.ScriptTarget.Latest, true);
    (function walk(n) {
      if (ts.isFunctionDeclaration(n) && n.name) add(n.name.text, n);
      else if (ts.isMethodDeclaration(n) && ts.isIdentifier(n.name)) add(n.name.text, n);
      else if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer)
        add(n.name.text, n.initializer);
      else if (
        ts.isPropertyAssignment(n) &&
        ts.isIdentifier(n.name) &&
        (ts.isArrowFunction(n.initializer) || ts.isFunctionExpression(n.initializer))
      )
        add(n.name.text, n.initializer);
      ts.forEachChild(n, walk);
    })(sf);
  }
  return index;
}

/** The nodes of a plan that make up the endpoint's behaviour. */
function planNodes(p) {
  return [
    ...(p.prepare?.nodes ?? []),
    ...(p.before?.nodes ?? []),
    p.tx?.cb,
    ...(p.finish?.nodes ?? []),
    ...(p.afterCommit?.nodes ?? []),
  ].filter(Boolean);
}

/**
 * Which entities of the service does the endpoint of `plan` touch, and is anything unclear?
 * Returns `{ touched: Set<string>, unsure: string[] }`.
 */
export function touches(ts, plan, { entities, helpers }) {
  const touched = new Set();
  const unsure = [];
  const seen = new Set();
  const emNames = new Set([...EM_NAMES, plan.emName].filter(Boolean));
  const scan = (node, ems) => {
    if (seen.has(node)) return;
    seen.add(node);
    // an entity manager parameter of a helper: by name, or by its type
    const local = new Set(ems);
    if (node.parameters)
      for (const prm of node.parameters)
        if (ts.isIdentifier(prm.name) && /EntityManager/.test(prm.type?.getText() ?? ""))
          local.add(prm.name.text);
    (function walk(n) {
      if (ts.isIdentifier(n) && entities.has(n.text)) touched.add(n.text);
      if (ts.isCallExpression(n)) {
        const callee = n.expression;
        const onEm =
          ts.isPropertyAccessExpression(callee) &&
          ts.isIdentifier(callee.expression) &&
          local.has(callee.expression.text);
        if (onEm) {
          const method = callee.name.text;
          const first = n.arguments[0];
          if (RAW.has(method)) unsure.push(`${callee.expression.text}.${method}() is raw access`);
          else if (
            ENTITY_FIRST.has(method) &&
            !(first && ts.isIdentifier(first) && entities.has(first.text))
          )
            unsure.push(
              `${callee.expression.text}.${method}(${first ? first.getText().slice(0, 30) : ""}) names no entity of the service`,
            );
        } else {
          const name = ts.isIdentifier(callee)
            ? callee.text
            : ts.isPropertyAccessExpression(callee)
              ? callee.name.text
              : null;
          const passesEm = n.arguments.some((x) => ts.isIdentifier(x) && local.has(x.text));
          const defs = name ? (helpers.get(name) ?? []) : [];
          if (defs.length) for (const d of defs) scan(d, local);
          else if (passesEm)
            unsure.push(`${name ?? "a call"}() gets the transaction and is not in the service`);
        }
      }
      ts.forEachChild(n, walk);
    })(node);
  };
  for (const n of planNodes(plan)) scan(n, emNames);
  if (!touched.size && !unsure.length)
    unsure.push("no entity of the service is named in the endpoint");
  return { touched, unsure };
}

/**
 * The decision for one declared endpoint: `{ sensitive: boolean, reason: string }`, the reason as the dry run
 * prints it ("sensitive: special field AthleteRow.medicalNotes", "not sensitive").
 */
export function decideSensitive(ts, plan, { classes, helpers, optionSensitive: option = false }) {
  if (option) return { sensitive: true, reason: "sensitive: api() option sensitive: true" };
  if (!classes.special.size) return { sensitive: false, reason: "not sensitive" };
  const { touched, unsure } = touches(ts, plan, { entities: classes.entities, helpers });
  const hits = [...touched].filter((e) => classes.special.has(e)).sort();
  if (hits.length)
    return {
      sensitive: true,
      reason: `sensitive: special field ${hits.map((e) => `${e}.${classes.special.get(e)[0]}`).join(", ")}`,
    };
  if (unsure.length)
    return {
      sensitive: true,
      reason: `sensitive: unknown touch (${[...new Set(unsure)].join("; ")})`,
    };
  return { sensitive: false, reason: "not sensitive" };
}
