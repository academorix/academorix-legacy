// The surface proof (pilot plan 6.5): everything Encore sees as a LITERAL in a service folder, as
// one canonical JSON and its SHA-256. Read from source with the TypeScript parser, no Encore, so
// it can run on the working tree and, through `git show`, on any revision. Two surfaces that are
// equal mean the move to generated files changed no resource name, middleware, keyspace pattern,
// topic, subscription, cron job, secret name or endpoint declaration.
//
// Not part of it, on purpose: the file an endpoint lives in (endpoints move between files), the
// handler's body (not Encore-visible), the Subscription's handler (not a wire fact), and the
// layout of any text (types are printed by the TypeScript printer, then whitespace is collapsed).
import { createHash } from "node:crypto";
import { canonicalJson } from "./declaration.function.mjs";

const API_CALLEES = new Set(["api", "api.raw", "api.streamIn", "api.streamOut", "api.streamInOut"]);
const SKIP = /(\.test|\.spec|\.d)\.ts$|(^|\/)service\.declaration\.ts$/;

export function isSurfaceFile(name) {
  return name.endsWith(".ts") && !SKIP.test(name);
}

/** `files` = `[{ name, text }]` of one service folder. Returns the surface object. */
export function surfaceOf(ts, files) {
  const printer = ts.createPrinter({ removeComments: true });
  const out = {
    version: 1,
    services: [],
    databases: [],
    keyspaces: [],
    topics: [],
    subscriptions: [],
    crons: [],
    endpoints: [],
    secrets: [],
  };

  for (const { name, text } of [...files].sort((a, b) => (a.name < b.name ? -1 : 1))) {
    if (!isSurfaceFile(name)) continue;
    const sf = ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true);
    const print = (n) =>
      printer.printNode(ts.EmitHint.Unspecified, n, sf).replace(/\s+/g, " ").trim();
    const unwrap = (n) => {
      while (
        ts.isParenthesizedExpression(n) ||
        ts.isAsExpression(n) ||
        ts.isSatisfiesExpression?.(n)
      )
        n = n.expression;
      return n;
    };
    /** A literal as its value; anything else as `{ expr: "<printed>" }`. */
    const val = (node) => {
      const n = unwrap(node);
      if (ts.isStringLiteralLike(n)) return n.text;
      if (ts.isNumericLiteral(n)) return Number(n.text);
      if (n.kind === ts.SyntaxKind.TrueKeyword) return true;
      if (n.kind === ts.SyntaxKind.FalseKeyword) return false;
      if (n.kind === ts.SyntaxKind.NullKeyword) return null;
      if (ts.isArrayLiteralExpression(n)) return n.elements.map(val);
      if (ts.isObjectLiteralExpression(n)) return obj(n);
      return { expr: print(n) };
    };
    const obj = (n) => {
      const o = {};
      for (const p of n.properties) {
        if (ts.isPropertyAssignment(p))
          o[p.name.getText(sf).replace(/^["']|["']$/g, "")] = val(p.initializer);
        else if (ts.isShorthandPropertyAssignment(p)) o[p.name.text] = { expr: p.name.text };
        else o[`<${ts.SyntaxKind[p.kind]}>`] = { expr: print(p) };
      }
      return o;
    };
    const optionsOf = (arg, drop = []) => {
      if (!arg) return {};
      const n = unwrap(arg);
      if (!ts.isObjectLiteralExpression(n)) return { "<options>": val(n) };
      const o = obj(n);
      for (const k of drop) delete o[k];
      return o;
    };
    const calleeName = (e) =>
      ts.isIdentifier(e)
        ? e.text
        : ts.isPropertyAccessExpression(e) && ts.isIdentifier(e.expression)
          ? `${e.expression.text}.${e.name.text}`
          : null;

    (function walk(node) {
      if (ts.isNewExpression(node) && ts.isIdentifier(node.expression)) {
        const cls = node.expression.text;
        const args = node.arguments ?? [];
        const typeArgs = node.typeArguments?.map(print) ?? [];
        if (cls === "Service") {
          const opts = optionsOf(args[1], ["middlewares"]);
          const mw =
            args[1] && ts.isObjectLiteralExpression(unwrap(args[1]))
              ? unwrap(args[1]).properties.find(
                  (p) => ts.isPropertyAssignment(p) && p.name.getText(sf) === "middlewares",
                )
              : null;
          out.services.push({
            name: args[0] ? val(args[0]) : null,
            middlewares:
              mw && ts.isArrayLiteralExpression(unwrap(mw.initializer))
                ? unwrap(mw.initializer).elements.map(print)
                : null,
            options: opts,
          });
        } else if (cls === "SQLDatabase") {
          const opts = optionsOf(args[1]);
          let migrations = opts.migrations ?? null;
          if (migrations && typeof migrations === "object" && typeof migrations.path === "string")
            migrations = migrations.path;
          delete opts.migrations;
          out.databases.push({ name: args[0] ? val(args[0]) : null, migrations, options: opts });
        } else if (cls.endsWith("Keyspace")) {
          out.keyspaces.push({
            class: cls,
            typeArgs,
            cluster: args[0] ? print(args[0]) : null,
            options: optionsOf(args[1]),
          });
        } else if (cls === "Topic") {
          out.topics.push({
            name: args[0] ? val(args[0]) : null,
            payload: typeArgs[0] ?? null,
            options: optionsOf(args[1]),
          });
        } else if (cls === "Subscription") {
          out.subscriptions.push({
            topic: args[0] ? print(args[0]) : null,
            name: args[1] ? val(args[1]) : null,
            options: optionsOf(args[2], ["handler"]),
          });
        } else if (cls === "CronJob") {
          out.crons.push({ name: args[0] ? val(args[0]) : null, options: optionsOf(args[1]) });
        }
      } else if (ts.isCallExpression(node)) {
        const callee = calleeName(node.expression);
        if (callee === "secret" && node.arguments[0] && ts.isStringLiteralLike(node.arguments[0])) {
          out.secrets.push(node.arguments[0].text);
        } else if (callee && API_CALLEES.has(callee)) {
          const p = node.parent;
          const fn = node.arguments[1] ? unwrap(node.arguments[1]) : null;
          const isFn = fn && (ts.isArrowFunction(fn) || ts.isFunctionExpression(fn));
          const param = isFn ? fn.parameters[0] : null;
          let doc = null;
          if (p && ts.isVariableDeclaration(p)) {
            const stmt = p.parent?.parent;
            const docs = stmt ? ts.getJSDocCommentsAndTags(stmt).filter((d) => ts.isJSDoc(d)) : [];
            const last = docs[docs.length - 1];
            if (last?.comment !== undefined)
              doc = (
                typeof last.comment === "string"
                  ? last.comment
                  : last.comment.map((c) => c.text).join("")
              ).trim();
          }
          out.endpoints.push({
            export:
              p && ts.isVariableDeclaration(p) && ts.isIdentifier(p.name) ? p.name.text : null,
            callee,
            options: optionsOf(node.arguments[0]),
            request: param?.type ? print(param.type) : null,
            response: isFn && fn.type ? print(fn.type) : null,
            handler: !fn
              ? "none"
              : isFn
                ? `${fn.modifiers?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword) ? "async " : ""}${ts.isArrowFunction(fn) ? "arrow" : "function"}`
                : "identifier",
            doc,
          });
        }
      }
      ts.forEachChild(node, walk);
    })(sf);
  }

  const key = (v) => canonicalJson(v);
  for (const k of ["databases", "keyspaces", "topics", "subscriptions", "crons", "services"])
    out[k].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
  out.endpoints.sort((a, b) =>
    (a.export ?? "") < (b.export ?? "")
      ? -1
      : (a.export ?? "") > (b.export ?? "")
        ? 1
        : key(a) < key(b)
          ? -1
          : 1,
  );
  out.secrets.sort();
  return out;
}

/** The text `--surface` prints: pretty canonical JSON, then the SHA-256 of the compact form. */
export function renderSurface(surface) {
  const sortKeys = (v) =>
    Array.isArray(v)
      ? v.map(sortKeys)
      : v && typeof v === "object"
        ? Object.fromEntries(
            Object.keys(v)
              .sort()
              .map((k) => [k, sortKeys(v[k])]),
          )
        : v;
  const sha = createHash("sha256").update(canonicalJson(surface)).digest("hex");
  return `${JSON.stringify(sortKeys(surface), null, 2)}\nsha256 ${sha}\n`;
}
