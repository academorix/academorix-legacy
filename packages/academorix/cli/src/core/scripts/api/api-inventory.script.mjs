#!/usr/bin/env node
// Inventory of every Encore endpoint -> apps/academorix/journeys/src/__tests__/api/inventory.json
//
//   pnpm academorix api inventory            write it
//   pnpm academorix api inventory --check    fail if the committed file is stale (CI)
//
// Why not `encore gen client --lang=openapi`: it fails on this app ("unknown builtin type ANY")
// and the TypeScript client drops auth/expose/raw. So this reads the api(...) declarations with
// the TypeScript compiler (services/tsconfig.json) and resolves request/response types with the
// type checker. Header<>/Query<> collapse to `string` in the checker, so their location is read
// from the declared type node. Needs no running Encore and no secrets.
import { createRequire } from "node:module";
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  byCodePoint,
  orderLiteralMembers,
  orderMappedRuns,
  sortLiterals,
} from "./api-inventory-order.script.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../../../../../..");
const servicesDir = join(root, "services");
const target = join(root, "apps/academorix/journeys/src/__tests__/api/inventory.json");
const check = process.argv.includes("--check");
const ts = createRequire(join(root, "apps/academorix/journeys/package.json"))("typescript");

// ---- files ---------------------------------------------------------------------------------
// Sorted: readdirSync order differs between file systems (APFS here, ext4 in CI), and the order
// the checker meets files decides type ids, and with them union member order.
const files = [];
(function walk(dir) {
  for (const name of readdirSync(dir).sort(byCodePoint)) {
    if (["node_modules", "encore.gen", ".encore", "scripts"].includes(name)) continue;
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) walk(p);
    else if (name.endsWith(".ts") && !name.endsWith(".d.ts") && !/\.(test|spec)\.ts$/.test(name))
      files.push(p);
  }
})(servicesDir);

const cfgPath = join(servicesDir, "tsconfig.json");
const cfg = ts.readConfigFile(cfgPath, ts.sys.readFile);
const parsed = ts.parseJsonConfigFileContent(cfg.config, ts.sys, servicesDir);
const program = ts.createProgram(files, { ...parsed.options, noEmit: true });
const checker = program.getTypeChecker();

// ---- service names (dir -> `new Service("name")`) ------------------------------------------
const serviceOf = new Map();
for (const f of files.filter((file) => file.endsWith("encore.service.ts"))) {
  const m = /new Service\(\s*["']([^"']+)["']/.exec(readFileSync(f, "utf8"));
  if (m) serviceOf.set(dirname(f), m[1]);
}
const serviceFor = (file) => {
  let d = dirname(file);
  while (d.startsWith(servicesDir) && d !== servicesDir) {
    if (serviceOf.has(d)) return serviceOf.get(d);
    d = dirname(d);
  }
  return relative(servicesDir, file).split("/")[0];
};

// ---- type -> schema ------------------------------------------------------------------------
const CONSTRAINT =
  /\b(Min|Max|MinLen|MaxLen|IsEmail|IsURL|StartsWith|EndsWith|MatchesRegexp)\b(?:<([^>]*)>)?/g;
const constraintsOf = (node) => {
  if (!node) return undefined;
  const out = {};
  for (const m of node.getText().matchAll(CONSTRAINT))
    out[m[1]] = m[2]?.replace(/^["']|["']$/g, "") ?? true;
  return Object.keys(out).length ? out : undefined;
};
const wrapperOf = (node) => {
  // Header<...>/Query<...> on a property's declared type node.
  if (!node || !ts.isTypeReferenceNode(node)) return undefined;
  const name = node.typeName.getText();
  if (name !== "Header" && name !== "Query") return undefined;
  const lits = (node.typeArguments ?? []).filter(
    (a) => ts.isLiteralTypeNode(a) && ts.isStringLiteral(a.literal),
  );
  const first = node.typeArguments?.[0];
  const firstIsName = first && ts.isLiteralTypeNode(first) && ts.isStringLiteral(first.literal);
  const nameArg = firstIsName ? first.literal.text : lits[1]?.literal.text;
  return { in: name.toLowerCase(), name: nameArg };
};

const MAX_DEPTH = 6;
function schemaOf(type, depth = 0, stack = []) {
  const flags = type.flags;
  if (flags & ts.TypeFlags.Any || flags & ts.TypeFlags.Unknown) return { type: "any" };
  if (flags & ts.TypeFlags.Void || flags & ts.TypeFlags.Undefined) return { type: "void" };
  if (flags & ts.TypeFlags.Null) return { type: "null" };
  if (flags & ts.TypeFlags.StringLiteral) return { type: "string", enum: [type.value] };
  if (flags & ts.TypeFlags.NumberLiteral) return { type: "number", enum: [type.value] };
  if (flags & ts.TypeFlags.BooleanLiteral)
    return { type: "boolean", enum: [type.intrinsicName === "true"] };
  if (flags & ts.TypeFlags.String) return { type: "string" };
  if (flags & (ts.TypeFlags.Number | ts.TypeFlags.BigInt)) return { type: "number" };
  if (flags & ts.TypeFlags.Boolean) return { type: "boolean" };
  if (type.isUnion()) {
    const members = type.types.filter((t) => !(t.flags & ts.TypeFlags.Undefined));
    const nullable = members.some((t) => t.flags & ts.TypeFlags.Null);
    const rest = members.filter((t) => !(t.flags & ts.TypeFlags.Null));
    if (rest.length && rest.every((t) => t.flags & ts.TypeFlags.BooleanLiteral))
      return { type: "boolean", ...(nullable ? { nullable: true } : {}) };
    if (
      rest.length &&
      rest.every((t) => t.flags & (ts.TypeFlags.StringLiteral | ts.TypeFlags.NumberLiteral))
    ) {
      const t0 = rest[0].flags & ts.TypeFlags.StringLiteral ? "string" : "number";
      // The checker's member order is type-id order (first mention wins), not source order.
      const values = sortLiterals(rest.map((t) => t.value));
      return { type: t0, enum: values, ...(nullable ? { nullable: true } : {}) };
    }
    if (rest.length === 1) {
      const s = schemaOf(rest[0], depth, stack);
      return nullable ? { ...s, nullable: true } : s;
    }
    const ordered = orderLiteralMembers(
      rest,
      (t) => t.flags & (ts.TypeFlags.StringLiteral | ts.TypeFlags.NumberLiteral),
      (t) => t.value,
    );
    return {
      anyOf: ordered.map((t) => schemaOf(t, depth + 1, stack)),
      ...(nullable ? { nullable: true } : {}),
    };
  }
  if (type.isIntersection()) {
    // Branded primitives (string & {…}) and merged object types.
    const prim = type.types.find(
      (t) => t.flags & (ts.TypeFlags.String | ts.TypeFlags.Number | ts.TypeFlags.Boolean),
    );
    if (prim) return schemaOf(prim, depth, stack);
  }
  const sym = type.getSymbol();
  const name = sym?.getName();
  if (name === "Date") return { type: "string", format: "date-time" };
  if (checker.isArrayType(type) || checker.isTupleType?.(type)) {
    const arg = checker.getTypeArguments(type)[0];
    return { type: "array", items: arg ? schemaOf(arg, depth + 1, stack) : { type: "any" } };
  }
  if (name === "Promise") return schemaOf(checker.getTypeArguments(type)[0], depth, stack);
  if (flags & ts.TypeFlags.Object || type.isIntersection()) {
    if (stack.includes(type) || depth >= MAX_DEPTH)
      return { type: "object", ref: name ?? "anon", truncated: true };
    // Well-known symbol members (`__@iterator@1762`) aren't wire fields, and their numeric suffix
    // differs between machines, which made the committed inventory "stale" in CI.
    // A mapped type's properties (Omit / Pick / Record) come in key-union order, i.e. type-id
    // order: put them back in source order (declaration file + position; by name without one).
    const props = orderMappedRuns(
      checker.getPropertiesOfType(type).filter((p) => !p.escapedName.startsWith("__@")),
      (p) => Boolean((ts.getCheckFlags?.(p) ?? 0) & (ts.CheckFlags?.Mapped ?? 0)),
      (p) => {
        const d = p.declarations?.[0];
        return d ? [0, relative(root, d.getSourceFile().fileName), d.pos] : [1, p.getName()];
      },
    );
    const out = { type: "object", properties: {} };
    const required = [];
    for (const p of props) {
      const decl = p.valueDeclaration ?? p.declarations?.[0];
      const pt = checker.getTypeOfSymbolAtLocation(
        p,
        decl ?? sym?.declarations?.[0] ?? program.getSourceFiles()[0],
      );
      const optional = Boolean(p.flags & ts.SymbolFlags.Optional);
      const node = decl && ts.isPropertySignature(decl) ? decl.type : undefined;
      const w = wrapperOf(node);
      const sc = schemaOf(pt, depth + 1, [...stack, type]);
      const c = constraintsOf(node);
      out.properties[p.getName()] = {
        ...sc,
        ...(w ? { in: w.in, ...(w.name ? { wireName: w.name } : {}) } : {}),
        ...(c ? { constraints: c } : {}),
      };
      if (!optional) required.push(p.getName());
    }
    if (checker.getIndexInfosOfType(type).length && !props.length) {
      const info = checker.getIndexInfosOfType(type)[0];
      return {
        type: "object",
        additionalProperties: schemaOf(info.type, depth + 1, [...stack, type]),
      };
    }
    if (required.length) out.required = required;
    if (name && name !== "__type" && name !== "__object") out.name = name;
    return out;
  }
  return { type: "any" };
}

// ---- options -------------------------------------------------------------------------------
function literalValue(node) {
  if (!node) return undefined;
  if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
  if (node.kind === ts.SyntaxKind.FalseKeyword) return false;
  if (ts.isStringLiteralLike(node)) return node.text;
  if (ts.isNumericLiteral(node)) return Number(node.text);
  if (ts.isArrayLiteralExpression(node)) return node.elements.map(literalValue);
  return undefined;
}
function readOptions(arg) {
  let node = arg;
  if (ts.isIdentifier(node)) {
    const s = checker.getSymbolAtLocation(node);
    const d = s?.valueDeclaration;
    if (d && ts.isVariableDeclaration(d) && d.initializer) node = d.initializer;
  }
  const o = {};
  if (!ts.isObjectLiteralExpression(node)) return { ...o, unresolvedOptions: true };
  for (const p of node.properties) {
    if (ts.isPropertyAssignment(p)) {
      const v = literalValue(p.initializer);
      if (v === undefined) {
        // A const string/identifier path (`path: BASE`) — ask the checker.
        const t = checker.getTypeAtLocation(p.initializer);
        if (t.flags & ts.TypeFlags.StringLiteral) o[p.name.getText()] = t.value;
        else if (t.flags & ts.TypeFlags.BooleanLiteral)
          o[p.name.getText()] = t.intrinsicName === "true";
        else o.unresolvedOptions = true;
      } else o[p.name.getText()] = v;
    } else if (ts.isShorthandPropertyAssignment(p)) {
      const t = checker.getTypeAtLocation(p.name);
      if (t.flags & ts.TypeFlags.StringLiteral) o[p.name.text] = t.value;
      else o.unresolvedOptions = true;
    } else o.unresolvedOptions = true;
  }
  return o;
}

// ---- walk ----------------------------------------------------------------------------------
const endpoints = [];
for (const sf of program.getSourceFiles()) {
  if (!files.includes(sf.fileName)) continue;
  const visit = (node) => {
    if (ts.isCallExpression(node)) {
      const callee = node.expression.getText(sf);
      const kind = {
        api: "typed",
        "api.raw": "raw",
        "api.streamIn": "streamIn",
        "api.streamOut": "streamOut",
        "api.streamInOut": "streamInOut",
      }[callee];
      if (kind && node.arguments.length >= 2) {
        const opts = readOptions(node.arguments[0]);
        const handlerType = checker.getTypeAtLocation(node.arguments[1]);
        const sig = checker.getSignaturesOfType(handlerType, ts.SignatureKind.Call)[0];
        const decl = ts.isVariableDeclaration(node.parent)
          ? node.parent.name.getText(sf)
          : undefined;
        const methods = [opts.method ?? (kind === "typed" ? "POST" : "*")].flat();
        const path = opts.path ?? `/${serviceFor(sf.fileName)}.${decl ?? "unknown"}`;
        const pathParams = [...path.matchAll(/[:*]([A-Za-z0-9_]+)/g)].map((m) => m[1]);
        let request, response;
        if (kind === "typed" && sig) {
          const p0 = sig.getParameters()[0];
          const t0 = p0 ? checker.getTypeOfSymbolAtLocation(p0, node.arguments[1]) : undefined;
          request = t0 ? schemaOf(t0) : { type: "void" };
          response = schemaOf(checker.getReturnType ? sig.getReturnType() : sig.getReturnType());
        }
        const fields = [];
        const idempotency = Boolean(
          request?.properties &&
          Object.values(request.properties).some(
            (p) => p.in === "header" && p.wireName?.toLowerCase() === "idempotency-key",
          ),
        );
        if (request?.properties) {
          const defaultIn = methods.every((m) => ["GET", "HEAD", "DELETE"].includes(m))
            ? "query"
            : "body";
          for (const [name, s] of Object.entries(request.properties)) {
            fields.push({
              name,
              wireName: s.wireName ?? name,
              in: pathParams.includes(name) ? "path" : (s.in ?? defaultIn),
              required: request.required?.includes(name) ?? false,
              schema: (({ in: _i, wireName: _w, ...rest }) => rest)(s),
            });
          }
        }
        const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
        const service = serviceFor(sf.fileName);
        endpoints.push({
          service,
          endpoint: decl ?? "(anonymous)",
          kind,
          methods,
          path,
          auth: opts.auth === undefined ? false : Boolean(opts.auth), // Encore: auth defaults to false
          expose: opts.expose === undefined ? false : Boolean(opts.expose),
          raw: kind === "raw",
          tags: opts.tags ?? [],
          ...(opts.sensitive ? { sensitive: true } : {}),
          pathParams,
          idempotencyKey: idempotency,
          fields,
          response: response ?? null,
          source: `${relative(root, sf.fileName)}:${line + 1}`,
          ...(opts.unresolvedOptions ? { unresolvedOptions: true } : {}),
        });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
}

// A fixed locale (not the machine's), and the source location breaks ties.
endpoints.sort(
  (a, b) =>
    (a.service + a.path + a.methods).localeCompare(b.service + b.path + b.methods, "en") ||
    byCodePoint(a.source, b.source),
);
const byService = {};
for (const e of endpoints) byService[e.service] = (byService[e.service] ?? 0) + 1;
const out =
  JSON.stringify(
    {
      note: "Generated by pnpm academorix api inventory - do not edit.",
      total: endpoints.length,
      byService,
      endpoints,
    },
    null,
    1,
  ) + "\n";

if (check) {
  let cur = "";
  try {
    cur = readFileSync(target, "utf8");
  } catch {}
  if (cur !== out) {
    console.error(
      "apps/academorix/journeys/src/__tests__/api/inventory.json is stale: run `pnpm academorix api inventory`.",
    );
    process.exit(1);
  }
  console.log("inventory up to date");
} else {
  writeFileSync(target, out);
  console.log(`wrote ${relative(root, target)}: ${endpoints.length} endpoints`);
  for (const [s, n] of Object.entries(byService)) console.log(`  ${s}: ${n}`);
  const unresolved = endpoints.filter((e) => e.unresolvedOptions);
  if (unresolved.length) console.warn(`${unresolved.length} endpoints with unresolved options`);
}
