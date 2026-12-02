#!/usr/bin/env node
/*
 * Hooks generator (REMAINING-TASKS 14.1, ADR 0018, cbc6fc6270:docs/plans/api-hooks-generator.md).
 *
 * Reads the endpoint registry (`services/endpoints.json`, the `buildEndpointRegistry()` format of
 * ADR 0019) and the generated Encore client, and writes, per domain of the product's config:
 *
 *   <outDir>/hooks/<domain>.ts      useX · useInfiniteX (cursor lists) · useXMutation · useXStream
 *   <outDir>/fixtures/<domain>.ts   one typed fake response per endpoint (+ fixtures/index.ts)
 *   <outDir>/query-keys.ts          the endpoint specs and the query keys built from them
 *   <refine.out>                    the console's Refine map: per data resource, the registry endpoint
 *                                   and client method behind getList · getOne · create · update ·
 *                                   deleteOne (ACA-184); the data provider dispatches over it
 *
 * Every hook is one call into the runtime helpers (`useEndpointQuery`, `useEndpointInfiniteQuery`,
 * `useEndpointMutation`, `useEndpointStream`), so a rule lives there once. The generator refuses to
 * write when the registry breaks a rule: a write without a resource, an invalidation or an
 * idempotency key; a tenant or scope parameter; a streaming write; a registry entry the client
 * does not have (or has under another method / path).
 *
 * Product-neutral: no resource, service or hook name lives here. What the registry cannot say yet
 * (which client method a hook calls, a name kept from a hand-written hook, a transitional key
 * root) is the product's `hooks.config.json`.
 *
 *   node packages/academorix/cli/bin/academorix.mjs gen hooks-generator <hooks.config.json>            write
 *   node packages/academorix/cli/bin/academorix.mjs gen hooks-generator <hooks.config.json> --check    fail on drift, write nothing
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { checkEndpointRegistry, isWrite } from "../api/endpoint-registry.script.mjs";
import { readClientText } from "../../api/functions/encore-client-split.function.mjs";

// ---------------------------------------------------------------------------------------------
// Rules shared with the runtime (`endpoint-registry.ts` in the product's api package)
// ---------------------------------------------------------------------------------------------

/** Normalised (lower case, no `_`/`-`) names a client never sends: the session decides them. */
const SESSION_PARAMS = new Set([
  "tenant",
  "tenantid",
  "activetenantid",
  "scope",
  "scopeid",
  "scopepath",
  "activescopepath",
]);

export function isSessionParam(name) {
  return SESSION_PARAMS.has(String(name).replace(/[_-]/g, "").toLowerCase());
}

const OPS = new Set(["list", "get", "create", "update", "action", "delete", "stream"]);

// ---------------------------------------------------------------------------------------------
// The generated Encore client: endpoints and wire types, read without a TypeScript compiler
// ---------------------------------------------------------------------------------------------

/** Index just past the bracket that closes the one at `open` (`()`, `{}`, `[]` or `<>`). */
function closeOf(src, open) {
  const pairs = { "(": ")", "{": "}", "[": "]", "<": ">" };
  const stack = [];
  for (let i = open; i < src.length; i++) {
    const c = src[i];
    if (c === "/" && (src[i + 1] === "*" || src[i + 1] === "/")) {
      i = endOfComment(src, i) - 1;
      continue;
    }
    if (c === '"' || c === "`") {
      i = endOfString(src, i) - 1;
      continue;
    }
    if (c === "=" && src[i + 1] === ">") {
      i++; // an arrow, not a closing angle bracket
      continue;
    }
    if (c in pairs) stack.push(pairs[c]);
    else if (c === stack[stack.length - 1]) {
      stack.pop();
      if (stack.length === 0) return i + 1;
    }
  }
  throw new Error(`unbalanced bracket at offset ${open}`);
}

function endOfComment(src, start) {
  const end = src[start + 1] === "*" ? src.indexOf("*/", start + 2) : src.indexOf("\n", start);
  if (end < 0) return src.length;
  return src[start + 1] === "*" ? end + 2 : end;
}

function endOfString(src, start) {
  const quote = src[start];
  for (let i = start + 1; i < src.length; i++) {
    if (src[i] === "\\") i++;
    else if (src[i] === quote) return i + 1;
  }
  throw new Error(`unterminated string at offset ${start}`);
}

/** `a: string, params: { x: number }` → `[{ name, optional, type }]`. */
function splitArgs(text) {
  const args = [];
  let depth = 0;
  let start = 0;
  const push = (end) => {
    const part = text.slice(start, end).trim();
    if (!part) return;
    const m = /^(\w+)(\?)?\s*:\s*([\s\S]+)$/.exec(part);
    if (!m) throw new Error(`cannot read argument "${part}"`);
    args.push({ name: m[1], optional: Boolean(m[2]), type: m[3].trim() });
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "/" && (text[i + 1] === "*" || text[i + 1] === "/")) i = endOfComment(text, i) - 1;
    else if (c === '"' || c === "`") i = endOfString(text, i) - 1;
    else if ("({[<".includes(c)) depth++;
    else if (c === ">" && text[i - 1] === "=") continue;
    else if (")}]>".includes(c)) depth--;
    else if (c === "," && depth === 0) {
      push(i);
      start = i + 1;
    }
  }
  push(text.length);
  return args;
}

/**
 * `{ services: { <namespace>: { methods: { <name>: endpoint }, types: { <name>: source } } } }`.
 * An endpoint: `{ method, path, pathParams, params, paramsType, returns, stream }`; raw endpoints
 * (no typed call) are left out.
 */
export function parseEncoreClient(src) {
  const services = {};
  const nsRe = /^export namespace (\w+) \{$/gm;
  const starts = [...src.matchAll(nsRe)].map((m) => ({ name: m[1], at: m.index }));
  starts.forEach((ns, i) => {
    const body = src.slice(ns.at, i + 1 < starts.length ? starts[i + 1].at : src.length);
    services[ns.name] = { methods: readMethods(body), types: readTypes(body) };
  });
  return { services };
}

function readMethods(body) {
  const methods = {};
  const classAt = body.indexOf("    export class ServiceClient {");
  if (classAt < 0) return methods;
  const cls = body.slice(classAt);
  const re = /^ {8}public async (\w+)\(/gm;
  for (const m of cls.matchAll(re)) {
    const name = m[1];
    const open = m.index + m[0].length - 1;
    const argsEnd = closeOf(cls, open);
    const args = splitArgs(cls.slice(open + 1, argsEnd - 1));
    const afterArgs = cls.slice(argsEnd);
    const ret = /^\s*:\s*Promise</.exec(afterArgs);
    if (!ret) continue;
    const retOpen = argsEnd + ret[0].length - 1;
    const retEnd = closeOf(cls, retOpen);
    const returns = cls.slice(retOpen + 1, retEnd - 1).trim();
    const bodyEnd = cls.indexOf("\n        }\n", retEnd);
    const code = cls.slice(retEnd, bodyEnd < 0 ? cls.length : bodyEnd);

    const typed = /callTypedAPI\("([A-Z]+)",\s*`([^`]*)`/.exec(code);
    const stream = /createStream(InOut|In|Out)\(`([^`]*)`/.exec(code);
    if (!typed && !stream) continue; // a raw endpoint: no typed request or response to bind
    const template = typed ? typed[2] : stream[2];
    const pathParams = [];
    const path = template.replace(/\$\{([^}]*)\}/g, (_all, expr) => {
      const one = /^encodeURIComponent\((\w+)\)$/.exec(expr);
      const rest = /^(\w+)\.map\(encodeURIComponent\)\.join\("\/"\)$/.exec(expr);
      const param = one?.[1] ?? rest?.[1];
      if (!param) throw new Error(`${name}: cannot read path segment \${${expr}}`);
      pathParams.push(param);
      return one ? `:${param}` : `*${param}`;
    });
    const paramsArg = args.find((a) => !pathParams.includes(a.name)) ?? null;
    const fields = new Set();
    if (paramsArg) {
      const dot = new RegExp(`\\b${paramsArg.name}\\.(\\w+)`, "g");
      const idx = new RegExp(`\\b${paramsArg.name}\\["([^"]+)"\\]`, "g");
      for (const f of code.matchAll(dot)) fields.add(f[1]);
      for (const f of code.matchAll(idx)) fields.add(f[1]);
    }
    methods[name] = {
      method: typed ? typed[1] : "GET",
      path,
      pathParams,
      params: [...pathParams, ...[...fields].sort()],
      paramsArg: paramsArg ? paramsArg.name : null,
      paramsType: paramsArg ? paramsArg.type : null,
      returns,
      stream: stream ? stream[1] : null,
    };
  }
  return methods;
}

/** Where a type alias ends in `rest` (its text after `=`): at a newline outside every bracket that is followed by a new declaration. */
function aliasEnd(rest) {
  let depth = 0;
  for (let i = 0; i < rest.length; i++) {
    const c = rest[i];
    if (c === "/" && (rest[i + 1] === "*" || rest[i + 1] === "/")) {
      i = endOfComment(rest, i) - 1;
      continue;
    }
    if (c === '"' || c === "`") {
      i = endOfString(rest, i) - 1;
      continue;
    }
    if (c === "=" && rest[i + 1] === ">") {
      i++;
      continue;
    }
    if ("{[(<".includes(c)) depth++;
    else if (")}]>".includes(c)) {
      if (depth === 0) return i; // the namespace's own closing brace
      depth--;
    } else if (
      c === "\n" &&
      depth === 0 &&
      /^\s*(?:export |\/\*\*|\/\/|\}|$)/.test(rest.slice(i + 1, i + 40))
    )
      return i;
  }
  return rest.length;
}

function readTypes(body) {
  const types = {};
  const re = /^ {4}export (interface|type) (\w+)(?: =)? /gm;
  for (const m of body.matchAll(re)) {
    const from = m.index + m[0].length;
    if (m[1] === "interface") {
      types[m[2]] = body.slice(from, closeOf(body, body.indexOf("{", from - 1)));
    } else {
      // an alias runs to the next declaration at namespace level (or the namespace's end); the
      // closing brace of a union member (`} | {`) sits at the same indent, so brackets are counted
      const rest = body.slice(from);
      types[m[2]] = rest.slice(0, aliasEnd(rest)).trim();
    }
  }
  return types;
}

// --- a parser for the subset of TypeScript types the Encore client generator writes ------------

function tokenize(text) {
  const src = text.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/\/\/[^\n]*/g, " ");
  const out = [];
  const re =
    /\s+|("(?:[^"\\]|\\.)*")|(-?\d+(?:\.\d+)?)|([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)|(.)/gy;
  for (const m of src.matchAll(re)) {
    if (m[1] !== undefined) out.push({ t: "str", v: JSON.parse(m[1]) });
    else if (m[2] !== undefined) out.push({ t: "num", v: Number(m[2]) });
    else if (m[3] !== undefined) out.push({ t: "id", v: m[3] });
    else if (m[4] !== undefined) out.push({ t: "p", v: m[4] });
  }
  return out;
}

export function parseType(text) {
  const toks = tokenize(text);
  let i = 0;
  const peek = (v) => toks[i]?.t === "p" && toks[i].v === v;
  const eat = (v) => {
    if (!peek(v)) throw new Error(`expected "${v}" in type: ${text.slice(0, 120)}`);
    i++;
  };

  function union() {
    if (peek("|")) i++;
    const of = [intersection()];
    while (peek("|")) {
      i++;
      of.push(intersection());
    }
    return of.length === 1 ? of[0] : { k: "union", of };
  }
  function intersection() {
    const of = [postfix()];
    while (peek("&")) {
      i++;
      of.push(postfix());
    }
    return of.length === 1 ? of[0] : { k: "inter", of };
  }
  function postfix() {
    let node = primary();
    while (peek("[") && toks[i + 1]?.t === "p" && toks[i + 1].v === "]") {
      i += 2;
      node = { k: "arr", of: node };
    }
    return node;
  }
  function primary() {
    const tok = toks[i];
    if (!tok) throw new Error(`unexpected end of type: ${text.slice(0, 120)}`);
    if (tok.t === "str" || tok.t === "num") {
      i++;
      return { k: "lit", v: tok.v };
    }
    if (peek("(")) {
      i++;
      const inner = union();
      eat(")");
      return inner;
    }
    if (peek("{")) return object();
    if (tok.t === "id") {
      i++;
      if (tok.v === "true" || tok.v === "false") return { k: "lit", v: tok.v === "true" };
      const args = [];
      if (peek("<")) {
        i++;
        args.push(union());
        while (peek(",")) {
          i++;
          args.push(union());
        }
        eat(">");
      }
      return { k: "ref", name: tok.v, args };
    }
    throw new Error(`unexpected "${tok.v}" in type: ${text.slice(0, 120)}`);
  }
  function object() {
    eat("{");
    const fields = [];
    let index = null;
    while (!peek("}")) {
      if (peek("[")) {
        // `[key: string]: T`
        i++;
        while (!peek("]")) i++;
        i++;
        eat(":");
        index = union();
      } else {
        const name = toks[i++];
        if (!name || (name.t !== "id" && name.t !== "str"))
          throw new Error(`expected a field name in type: ${text.slice(0, 120)}`);
        const optional = peek("?");
        if (optional) i++;
        eat(":");
        fields.push({ name: String(name.v), optional, type: union() });
      }
      if (peek(";") || peek(",")) i++;
    }
    eat("}");
    return { k: "obj", fields, index };
  }

  const node = union();
  if (i !== toks.length) throw new Error(`trailing tokens in type: ${text.slice(0, 120)}`);
  return node;
}

// --- typed fakes: one value that satisfies a wire type -----------------------------------------

const RECURSIVE = Symbol("recursive");
const PRIMITIVES = new Set([
  "string",
  "number",
  "boolean",
  "null",
  "undefined",
  "void",
  "any",
  "unknown",
  "never",
  "object",
]);

/**
 * A deterministic value of the type `text`, as seen from namespace `ns` of the parsed client.
 * Nullable → null (a fake page has no next cursor), strings → the field's name, numbers → 1,
 * booleans → false, arrays → one element. A type that contains itself stops at `[]` / null / an
 * omitted optional field.
 */
export function fakeValue(client, ns, text) {
  const cache = new Map();
  const parsed = (space, name) => {
    const key = `${space}.${name}`;
    if (!cache.has(key)) cache.set(key, parseType(client.services[space].types[name]));
    return cache.get(key);
  };
  const lookup = (space, name) => {
    if (name.includes(".")) {
      const [other, ...rest] = name.split(".");
      return { space: other, name: rest.join(".") };
    }
    return { space, name };
  };

  function value(node, space, field, stack) {
    switch (node.k) {
      case "lit":
        return node.v;
      case "arr": {
        const item = value(node.of, space, field, stack);
        return item === RECURSIVE ? [] : [item];
      }
      case "union": {
        const names = node.of.map((n) => (n.k === "ref" ? n.name : ""));
        if (names.includes("null")) return null;
        for (const member of node.of) {
          if (member.k === "ref" && member.name === "undefined") continue;
          const v = value(member, space, field, stack);
          if (v !== RECURSIVE) return v;
        }
        return RECURSIVE;
      }
      case "inter": {
        const merged = {};
        for (const part of node.of) {
          const v = value(part, space, field, stack);
          if (v === RECURSIVE) return RECURSIVE;
          Object.assign(merged, v);
        }
        return merged;
      }
      case "obj": {
        const out = {};
        for (const f of node.fields) {
          const v = value(f.type, space, f.name, stack);
          if (v === RECURSIVE) {
            if (f.optional) continue;
            return RECURSIVE;
          }
          if (v !== undefined) out[f.name] = v;
        }
        return out;
      }
      case "ref":
        return ref(node, space, field, stack);
      default:
        throw new Error(`unknown type node ${node.k}`);
    }
  }

  function ref(node, space, field, stack) {
    if (PRIMITIVES.has(node.name)) {
      if (node.name === "string") return field ?? "string";
      if (node.name === "number") return 1;
      if (node.name === "boolean") return false;
      if (node.name === "undefined" || node.name === "void") return undefined;
      if (node.name === "object") return {};
      return null; // null, any, unknown, never
    }
    if (node.name === "Array" || node.name === "ReadonlyArray") {
      const item = value(node.args[0], space, field, stack);
      return item === RECURSIVE ? [] : [item];
    }
    if (node.name === "Record") return {};
    if (node.name === "Date") return "2026-01-01T00:00:00.000Z";
    const at = lookup(space, node.name);
    if (!client.services[at.space]?.types[at.name])
      throw new Error(`unknown type ${node.name} (seen from namespace ${space})`);
    const key = `${at.space}.${at.name}`;
    if (stack.includes(key)) return RECURSIVE;
    return value(parsed(at.space, at.name), at.space, field, [...stack, key]);
  }

  const v = value(parseType(text), ns, null, []);
  if (v === RECURSIVE) throw new Error(`cannot build a finite value of ${text}`);
  return v;
}

/** True when every field of the object type `text` (inline or named in `ns`) is optional. */
function allOptional(client, ns, text) {
  let node = parseType(text);
  for (let hops = 0; node.k === "ref" && hops < 8; hops++) {
    const [space, name] = node.name.includes(".") ? node.name.split(".") : [ns, node.name];
    const src = client.services[space]?.types[name];
    if (!src) return false;
    ns = space;
    node = parseType(src);
  }
  return node.k === "obj" && node.fields.every((f) => f.optional);
}

function hasField(client, ns, text, field) {
  let node = parseType(text);
  for (let hops = 0; node.k === "ref" && hops < 8; hops++) {
    const [space, name] = node.name.includes(".") ? node.name.split(".") : [ns, node.name];
    const src = client.services[space]?.types[name];
    if (!src) return false;
    ns = space;
    node = parseType(src);
  }
  return node.k === "obj" && node.fields.some((f) => f.name === field);
}

// ---------------------------------------------------------------------------------------------
// The model: registry + client + config → what each file holds
// ---------------------------------------------------------------------------------------------

const upper = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const lower = (s) => s.charAt(0).toLowerCase() + s.slice(1);
const ident = (s) => /^[A-Za-z_$][\w$]*$/.test(s);
const namespaceOf = (service) => service.replace(/-/g, "_");

/** What an endpoint does, when the config does not say: read from its method and path. */
function deriveOp(entry, meta, registry) {
  if (meta.stream) return "stream";
  const lastIsParam = /\/[:*]\w+$/.test(entry.path);
  if (entry.method === "GET") return lastIsParam ? "get" : "list";
  if (entry.method === "DELETE") return "delete";
  if (entry.method === "POST") {
    const collection = Object.values(registry).some(
      (e) => e.method === "GET" && e.path === entry.path,
    );
    return collection ? "create" : "action";
  }
  return lastIsParam ? "update" : "action";
}

export function buildModel({ registry, client, config }) {
  const errors = [];
  const fail = (msg) => errors.push(msg);

  for (const p of checkEndpointRegistry(registry)) fail(p);

  const domainOfResource = new Map();
  for (const [domain, d] of Object.entries(config.domains ?? {})) {
    if (!ident(domain) && !/^[a-z][a-z0-9-]*$/.test(domain))
      fail(`domain "${domain}": not a file name`);
    for (const r of d.resources ?? []) {
      if (domainOfResource.has(r))
        fail(`resource "${r}" is in two domains (${domainOfResource.get(r)}, ${domain})`);
      domainOfResource.set(r, domain);
    }
    for (const name of Object.keys(d.endpoints ?? {})) {
      if (!registry[name]) fail(`${domain}: config names ${name}, which is not in the registry`);
    }
  }

  const domains = {};
  const skipped = [];
  for (const [name, entry] of Object.entries(registry).sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (entry.expose === false) continue; // internal: no client calls it
    const domain = domainOfResource.get(entry.resource);
    if (!domain) {
      skipped.push(name);
      continue;
    }
    const d = config.domains[domain];
    const cfg = d.endpoints?.[name] ?? {};
    const [service, exportName] = name.split(".");
    const ns = namespaceOf(service);
    const meta = client.services[ns]?.methods[exportName];
    if (!meta) {
      fail(`${name}: not in the generated client (${ns}.ServiceClient.${exportName})`);
      continue;
    }
    if (meta.method !== entry.method || meta.path !== entry.path) {
      fail(
        `${name}: the registry says ${entry.method} ${entry.path}, the client ${meta.method} ${meta.path}`,
      );
      continue;
    }
    const op = cfg.op ?? deriveOp(entry, meta, registry);
    if (!OPS.has(op)) fail(`${name}: unknown op "${op}"`);
    const write = op !== "stream" && isWrite(entry);
    if (op === "stream" && entry.method !== "GET")
      fail(`${name}: a streaming endpoint is a read; writes go through a mutation`);
    if (write && entry.idempotent !== true) fail(`${name}: every write carries an idempotency key`);
    for (const p of meta.params) {
      if (p === "idempotencyKey" || p === "idempotency-key") continue;
      if (isSessionParam(p) && !(cfg.tenantHint && p.toLowerCase().startsWith("tenant")))
        fail(`${name}: "${p}" comes from the session, never from a parameter`);
    }
    const paginated =
      !write &&
      op !== "stream" &&
      meta.params.includes("cursor") &&
      hasField(client, ns, meta.returns, "nextCursor");

    const hookCfgs = cfg.hooks ?? [{}];
    if (hookCfgs.length === 0 && !cfg.why)
      fail(`${name}: "hooks": [] needs a "why" (which hand-written hook composes it)`);

    const target = (domains[domain] ??= { name: domain, endpoints: [], hooks: [] });
    target.endpoints.push({
      name,
      service,
      ns,
      exportName,
      entry,
      meta,
      op,
      write,
      paginated,
      why: cfg.why,
    });

    for (const h of hookCfgs) {
      const kind = op === "stream" ? "stream" : write ? "mutation" : "query";
      const base = upper(exportName);
      const hookName =
        h.name ??
        (kind === "mutation"
          ? `use${base}Mutation`
          : kind === "stream"
            ? `use${base.replace(/Stream$/, "")}Stream`
            : `use${base}`);
      if (!/^use[A-Z]\w*$/.test(hookName)) fail(`${name}: "${hookName}" is not a hook name`);
      if (kind === "mutation" && !hookName.endsWith("Mutation"))
        fail(`${name}: a write hook is named useXMutation (got ${hookName})`);
      if (kind === "stream" && !hookName.endsWith("Stream"))
        fail(`${name}: a stream hook is named useXStream (got ${hookName})`);
      const specKey = lower(
        hookName.slice(3).replace(kind === "mutation" ? /Mutation$/ : /^$/, ""),
      );

      let arg = null;
      if (kind === "query") {
        const derived =
          meta.pathParams.length === 1 && !meta.paramsArg
            ? { kind: "scalar", name: meta.pathParams[0] }
            : meta.pathParams.length === 0 && !meta.paramsArg
              ? { kind: "none" }
              : {
                  kind: "object",
                  optional:
                    meta.pathParams.length === 0 && allOptional(client, ns, meta.paramsType),
                };
        arg = { ...derived, ...h.arg, nullable: Boolean(h.nullable) };
        if (arg.kind === "scalar" && !ident(arg.name ?? ""))
          fail(`${name}: a scalar argument needs a name`);
        if (arg.kind === "none" && arg.nullable) fail(`${name}: nothing to make nullable`);
        if (h.pollWhile && !(h.pollWhile.module && h.pollWhile.name && h.pollWhile.ms > 0))
          fail(
            `${name}: "pollWhile" is { "module", "name", "ms" } (a predicate on the last result)`,
          );
        if (h.staleTime !== undefined && h.staleTime !== "Infinity" && !(h.staleTime >= 0))
          fail(`${name}: "staleTime" is milliseconds or "Infinity"`);
        if (h.gcTime !== undefined && !(h.gcTime >= 0)) fail(`${name}: "gcTime" is milliseconds`);
        if (h.retryWhen && !(h.retryWhen.module && h.retryWhen.name && h.retryWhen.times > 0))
          fail(
            `${name}: "retryWhen" is { "module", "name", "times" } (retry while the rule holds)`,
          );
        if (h.retryWhen && h.retry !== undefined)
          fail(`${name}: "retry" and "retryWhen" are two answers to one question`);
      } else if (kind === "mutation" && h.arg) {
        const fields = meta.params.filter((p) => p !== "idempotencyKey" && p !== "idempotency-key");
        if (h.arg.kind !== "scalar" || !ident(h.arg.name ?? "") || fields.length !== 1)
          fail(
            `${name}: a write's "arg" is { "kind": "scalar", "name" } for a write with one field`,
          );
        else if (fields[0] !== h.arg.name)
          fail(`${name}: the write's one field is "${fields[0]}", not "${h.arg.name}"`);
        arg = { kind: "scalar", name: h.arg.name };
      } else if (
        h.gate ||
        h.pollWhile ||
        h.refetchInterval !== undefined ||
        h.refetchOnFocus !== undefined
      ) {
        fail(`${name}: "gate", "pollWhile", "refetchInterval" and "refetchOnFocus" are for reads`);
      }
      if (h.refreshAll && kind !== "mutation") {
        fail(`${name}: "refreshAll" is for writes`);
      }
      if (h.callbacks && kind !== "mutation") fail(`${name}: "callbacks" is for writes`);
      if (h.extra && kind !== "query") fail(`${name}: "extra" is for reads`);
      if (h.defaults) {
        const keys = Object.keys(h.defaults);
        const fields = meta.params;
        if (kind !== "mutation" || h.arg || keys.length === 0 || !keys.every((k) => ident(k)))
          fail(`${name}: "defaults" is { field: value } on a write with no bare argument`);
        for (const k of keys)
          if (!fields.includes(k)) fail(`${name}: "defaults" names "${k}", which is not a field`);
      }
      if (h.key && (!Array.isArray(h.key) || h.key.length !== 2 || kind !== "query"))
        fail(`${name}: "key" is [root, name] on a read`);
      if (kind === "stream" && !(h.open?.module && h.open?.name))
        fail(`${name}: a stream hook needs "open": { "module", "name" } (realtime adapter)`);

      target.hooks.push({
        endpoint: name,
        kind,
        hookName,
        specKey,
        call: h.call ?? exportName,
        arg,
        key: h.key ?? null,
        keepPrevious: Boolean(h.keepPrevious),
        gate: h.gate === "opts" ? "opts" : Boolean(h.gate),
        refreshAll: Boolean(h.refreshAll),
        callbacks: Boolean(h.callbacks),
        extra: Boolean(h.extra),
        defaults: h.defaults ?? null,
        refetchInterval: h.refetchInterval,
        refetchOnFocus: h.refetchOnFocus,
        pollWhile: h.pollWhile ?? null,
        retryWhen: h.retryWhen ?? null,
        staleTime: h.staleTime,
        gcTime: h.gcTime,
        retry: h.retry,
        infinite: kind === "query" && paginated && h.infinite !== false && arg?.kind === "object",
        open: h.open ?? null,
        legacyInvalidates: h.legacyInvalidates ?? [],
        entry,
        meta,
        op,
        paginated,
      });
    }
  }

  // Roots a resource's reads are keyed under: the resource itself plus any transitional key root.
  const rootsOf = new Map();
  for (const d of Object.values(domains)) {
    for (const h of d.hooks) {
      if (h.kind !== "query") continue;
      const roots = rootsOf.get(h.entry.resource) ?? new Set();
      if (h.key) roots.add(h.key[0]);
      rootsOf.set(h.entry.resource, roots);
    }
  }
  // Two reads under one `[root, name]` would share a cache entry whenever their params match
  // (a draft and a published version of the same key): each read needs its own prefix.
  const prefixes = new Map();
  for (const d of Object.values(domains)) {
    for (const h of d.hooks) {
      if (h.kind !== "query") continue;
      const prefix = JSON.stringify(h.key ?? [h.entry.resource, h.op]);
      if (prefixes.has(prefix))
        fail(
          `${h.hookName}: its key ${prefix} is also ${prefixes.get(prefix)}'s — give one a "key"`,
        );
      else prefixes.set(prefix, h.hookName);
    }
  }
  for (const d of Object.values(domains)) {
    const cfg = config.domains[d.name];
    const seen = new Set();
    for (const h of d.hooks) {
      for (const n of [h.hookName, ...(h.infinite ? [`useInfinite${h.hookName.slice(3)}`] : [])]) {
        if (seen.has(n)) fail(`${d.name}: two hooks named ${n}`);
        seen.add(n);
      }
      if (h.kind !== "mutation") continue;
      const out = [];
      const add = (r) => out.includes(r) || out.push(r);
      for (const r of h.entry.invalidates ?? []) {
        add(r);
        for (const root of rootsOf.get(r) ?? []) add(root);
      }
      for (const r of cfg.legacyInvalidates ?? []) add(r);
      for (const r of h.legacyInvalidates) add(r);
      h.invalidates = out;
    }
    const keys = d.hooks.map((h) => h.specKey);
    for (const k of keys)
      if (keys.indexOf(k) !== keys.lastIndexOf(k)) fail(`${d.name}: two specs named ${k}`);
  }

  if (errors.length)
    throw new Error(
      `hooks-generator: ${errors.length} problem(s)\n  ${[...new Set(errors)].join("\n  ")}`,
    );
  return { domains: Object.values(domains).sort((a, b) => (a.name < b.name ? -1 : 1)), skipped };
}

// ---------------------------------------------------------------------------------------------
// Emit
// ---------------------------------------------------------------------------------------------

function header(sources) {
  return [
    "// Code generated by pnpm academorix gen hooks-generator. DO NOT EDIT.",
    `// Sources: ${sources.join(" + ")}.`,
    "// Regenerate with `pnpm academorix gen hooks`; `pnpm academorix gen hooks --check` fails on drift.",
    "",
  ].join("\n");
}

/** A value as a TypeScript literal: identifier keys unquoted, two-space indent, trailing commas. */
export function literal(value, indent = "") {
  if (value === undefined) return "undefined";
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  const inner = `${indent}  `;
  if (Array.isArray(value)) {
    if (value.length === 0) return "[]";
    const flat = `[${value.map((v) => literal(v, inner)).join(", ")}]`;
    if (
      value.every((v) => v === null || typeof v !== "object") &&
      flat.length + indent.length <= 88
    )
      return flat;
    return `[\n${value.map((v) => `${inner}${literal(v, inner)},`).join("\n")}\n${indent}]`;
  }
  const entries = Object.entries(value).filter(([, v]) => v !== undefined);
  if (entries.length === 0) return "{}";
  const lines = entries.map(
    ([k, v]) => `${inner}${ident(k) ? k : JSON.stringify(k)}: ${literal(v, inner)},`,
  );
  return `{\n${lines.join("\n")}\n${indent}}`;
}

function importPath(fromFile, toModule) {
  let rel = relative(dirname(fromFile), toModule)
    .replace(/\\/g, "/")
    .replace(/\.(tsx?|mjs|js)$/, "");
  if (!rel.startsWith(".")) rel = `./${rel}`;
  return rel;
}

const domainConst = (name) => name.replace(/-([a-z0-9])/g, (_m, c) => c.toUpperCase());

function specOf(h) {
  const spec = { resource: h.entry.resource, op: h.op, method: h.entry.method };
  const params = h.meta.params.filter((p) => p !== "idempotencyKey" && p !== "idempotency-key");
  if (params.length) spec.params = params;
  if (h.kind === "mutation") {
    spec.invalidates = h.invalidates;
    if (h.refreshAll) spec.refreshAll = true;
    spec.idempotent = true;
  }
  if (h.entry.specialCategory) spec.specialCategory = true;
  if (h.kind === "query" && h.paginated && h.infinite) spec.paginated = "cursor";
  if (h.key) spec.key = h.key;
  return spec;
}

function emitQueryKeys(model, paths) {
  const file = join(paths.outDir, "query-keys.ts");
  const out = [header([paths.registryLabel, paths.clientLabel, paths.configLabel])];
  out.push(
    `import { endpointKey, infiniteKey, type EndpointSpec } from "${importPath(file, paths.rules)}";`,
    "",
    "/*",
    " * The spec of every generated hook, by domain, and the query keys built from them:",
    " * `[resource, op, params]`, or the `[root, name, params]` a read keeps while hand-written hooks",
    " * still invalidate that root. Hooks read their spec here; nothing else builds a key by hand.",
    " */",
    "",
    "export const endpointSpecs = {",
  );
  for (const d of model.domains) {
    out.push(`  ${domainConst(d.name)}: {`);
    for (const h of d.hooks) {
      out.push(`    /** \`${h.entry.method} ${h.entry.path}\` (${h.endpoint}) */`);
      out.push(`    ${h.specKey}: ${literal(specOf(h), "    ")},`);
    }
    out.push("  },");
  }
  out.push("} as const satisfies Record<string, Record<string, EndpointSpec>>;", "");
  out.push("export const endpointKeys = {");
  for (const d of model.domains) {
    const dc = domainConst(d.name);
    out.push(`  ${dc}: {`);
    for (const h of d.hooks.filter((x) => x.kind === "query")) {
      const spec = `endpointSpecs.${dc}.${h.specKey}`;
      if (h.arg.kind === "none") out.push(`    ${h.specKey}: () => endpointKey(${spec}),`);
      else if (h.arg.kind === "scalar")
        out.push(
          `    ${h.specKey}: (${h.arg.name}: unknown) => endpointKey(${spec}, { ${h.arg.name} }),`,
        );
      else out.push(`    ${h.specKey}: (params: object = {}) => endpointKey(${spec}, params),`);
      if (h.infinite)
        out.push(
          `    infinite${upper(h.specKey)}: (params: object = {}) => infiniteKey(${spec}, params),`,
        );
    }
    out.push("  },");
  }
  out.push("} as const;", "");
  out.push(
    "/** Query-key roots the reads of each generated resource live under (what a write must refresh). */",
    "export const resourceRoots = {",
  );
  const roots = new Map();
  for (const d of model.domains)
    for (const h of d.hooks.filter((x) => x.kind === "query")) {
      const set = roots.get(h.entry.resource) ?? new Set();
      set.add(h.key ? h.key[0] : h.entry.resource);
      roots.set(h.entry.resource, set);
    }
  for (const [resource, set] of [...roots].sort(([a], [b]) => (a < b ? -1 : 1)))
    out.push(
      `  ${ident(resource) ? resource : JSON.stringify(resource)}: ${literal([...set].sort())},`,
    );
  out.push("} as const;", "");
  return { file, text: out.join("\n") };
}

/** `staleTime` as code: milliseconds, or "Infinity" (a read that never goes stale on its own). */
const staleTimeOf = (h) => (h.staleTime === "Infinity" ? "Infinity" : JSON.stringify(h.staleTime));

export function emitHooks(d, paths) {
  const file = join(paths.outDir, "hooks", `${d.name}.ts`);
  const C = paths.clientType;
  const used = new Set();
  const body = [];
  const dc = domainConst(d.name);

  for (const h of d.hooks) {
    const spec = `E.${h.specKey}`;
    const doc = `/** \`${h.entry.method} ${h.entry.path}\` (${h.endpoint})`;
    const In = `In<"${h.call}">`;
    const Out = `Out<"${h.call}">`;
    if (h.kind === "mutation") {
      used.add("useEndpointMutation");
      used.add("type EndpointMutationOptions");
      const scalar = h.arg?.kind === "scalar" ? h.arg.name : null;
      const defaults = h.defaults ? Object.entries(h.defaults) : [];
      const variables = scalar
        ? `${In}["${scalar}"]`
        : defaults.length
          ? `WithDefaults<${In}, ${defaults.map(([k]) => JSON.stringify(k)).join(" | ")}>`
          : `WriteVariables<${In}>`;
      if (defaults.length) used.add("type WithDefaults");
      else if (h.callbacks && !scalar) used.add("type WriteVariables");
      const optionsType = h.callbacks
        ? `EndpointMutationOptions<${Out}, ${variables}, C>`
        : "EndpointMutationOptions";
      const adapt = scalar
        ? `, (${scalar}: ${variables}) => ({ ${scalar} })`
        : defaults.length
          ? `, (input: ${variables}) => ({ ...input, ${defaults.map(([k, v]) => `${k}: input.${k} ?? ${JSON.stringify(v)}`).join(", ")} })`
          : "";
      body.push(
        `${doc}; the idempotency key is added here${scalar ? `, and \`mutate\` takes the bare \`${scalar}\`` : ""}${defaults.length ? `; ${defaults.map(([k]) => `\`${k}\``).join(", ")} may be left out (filled in here)` : ""}. Refreshes: ${h.refreshAll ? "every read" : h.invalidates.join(", ")}.${h.callbacks ? " Takes the screen's own `onSuccess`." : ""} */`,
        `export const ${h.hookName} = ${h.callbacks ? "<C = unknown>" : ""}(options?: ${optionsType}) =>`,
        h.callbacks
          ? `  useEndpointMutation<${In}, ${Out}, ${variables}, C>(${spec}, (api, input) => api.${h.call}(input), options${adapt});`
          : `  useEndpointMutation(${spec}, (api, input: ${In}) => api.${h.call}(input), options${adapt});`,
        "",
      );
      continue;
    }
    if (h.kind === "stream") {
      used.add("useEndpointStream");
      body.push(
        `${doc}: the latest event while mounted; null without a realtime connection. */`,
        `export const ${h.hookName} = (params: Parameters<typeof ${h.open.name}>[1] | null) =>`,
        `  useEndpointStream(${spec}, params, ${h.open.name});`,
        "",
      );
      continue;
    }
    used.add("useEndpointQuery");
    const opts = [];
    const ready = [];
    if (h.arg.nullable) ready.push(`${h.arg.kind === "scalar" ? h.arg.name : "params"} != null`);
    // `gate: true` is a trailing `enabled = true`; `gate: "opts"` the `opts: { enabled?: boolean } = {}`
    // the hand-written hooks took (a caller passes `{ enabled }`).
    const gateOpts = h.gate === "opts";
    if (h.gate)
      ready.push(
        gateOpts ? (ready.length ? "(opts.enabled ?? true)" : "opts.enabled ?? true") : "enabled",
      );
    if (ready.length)
      opts.push(
        ready.length === 1 && h.gate && !gateOpts ? "enabled" : `enabled: ${ready.join(" && ")}`,
      );
    if (h.keepPrevious) opts.push("keepPrevious: true");
    if (h.staleTime !== undefined) opts.push(`staleTime: ${staleTimeOf(h)}`);
    if (h.gcTime !== undefined) opts.push(`gcTime: ${JSON.stringify(h.gcTime)}`);
    if (h.retry !== undefined) opts.push(`retry: ${JSON.stringify(h.retry)}`);
    if (h.retryWhen)
      opts.push(
        `retry: (count, error) => count < ${JSON.stringify(h.retryWhen.times)} && ${h.retryWhen.name}(error)`,
      );
    if (h.refetchOnFocus === false) opts.push("refetchOnWindowFocus: false");
    if (h.refetchInterval !== undefined)
      opts.push(`refetchInterval: ${JSON.stringify(h.refetchInterval)}`);
    if (h.pollWhile)
      opts.push(
        `refetchInterval: (data) => (${h.pollWhile.name}(data) ? ${JSON.stringify(h.pollWhile.ms)} : false)`,
      );
    // `extra`: a caller that polls on what it knows (a socket is up) passes `refetchInterval` itself.
    if (h.extra) {
      used.add("type EndpointQueryOptions");
      opts.push("...extra");
    }
    const gate =
      (h.gate === "opts"
        ? ", opts: { enabled?: boolean } = {}"
        : h.gate
          ? ", enabled = true"
          : "") +
      (h.extra ? `, extra: Pick<EndpointQueryOptions<${Out}>, "refetchInterval"> = {}` : "");
    const optArg = opts.length ? `, { ${opts.join(", ")} }` : "";
    const specialCategory = h.entry.specialCategory ? " Never cached (gcTime 0)." : "";
    body.push(
      `${doc}.${specialCategory}${h.arg.nullable ? " Pass null (or undefined) until ready." : ""}${h.gate ? (gateOpts ? " Idle while `opts.enabled` is false." : " Idle while `enabled` is false.") : ""}${h.pollWhile ? ` Polls every ${h.pollWhile.ms} ms while ${h.pollWhile.name}(data).` : ""} */`,
    );
    if (h.arg.kind === "none") {
      body.push(
        `export const ${h.hookName} = (${gate.slice(2)}) =>`,
        `  useEndpointQuery(${spec}, {}, (api) => api.${h.call}()${optArg});`,
      );
    } else if (h.arg.kind === "scalar") {
      const a = h.arg.name;
      body.push(
        `export const ${h.hookName} = (${a}: ${In}${h.arg.nullable ? " | null | undefined" : ""}${gate}) =>`,
        h.arg.nullable
          ? `  useEndpointQuery(${spec}, { ${a} }, (api) => api.${h.call}(${a} as ${In})${optArg});`
          : `  useEndpointQuery(${spec}, { ${a} }, (api, p) => api.${h.call}(p.${a})${optArg});`,
      );
    } else if (h.arg.nullable) {
      body.push(
        `export const ${h.hookName} = (params: NonNullable<${In}> | null | undefined${gate}) =>`,
        `  useEndpointQuery<object, ${Out}>(${spec}, params ?? {}, (api) => api.${h.call}(params as ${In})${optArg});`,
      );
    } else if (h.arg.optional) {
      body.push(
        `export const ${h.hookName} = (params?: ${In}${gate}) =>`,
        `  useEndpointQuery<NonNullable<${In}>, ${Out}>(${spec}, params ?? {}, (api, p) => api.${h.call}(p)${optArg});`,
      );
    } else {
      body.push(
        `export const ${h.hookName} = (params: ${In}${gate}) =>`,
        `  useEndpointQuery<${In}, ${Out}>(${spec}, params, (api, p) => api.${h.call}(p)${optArg});`,
      );
    }
    body.push("");
    if (h.infinite) {
      used.add("useEndpointInfiniteQuery");
      const q = h.arg.optional ? "?" : "";
      const value = h.arg.optional ? "params ?? {}" : "params";
      const pageOpts = [
        ...(h.gate ? [gateOpts ? "enabled: opts.enabled ?? true" : "enabled"] : []),
        ...(h.staleTime !== undefined ? [`staleTime: ${staleTimeOf(h)}`] : []),
      ];
      const pageOptArg = pageOpts.length ? `, { ${pageOpts.join(", ")} }` : "";
      body.push(
        `${doc}, page by page: \`fetchNextPage()\` sends the last \`nextCursor\`; limit ≤ 100. */`,
        `export const useInfinite${h.hookName.slice(3)} = (params${q}: Omit<NonNullable<${In}>, "cursor">${gate}) =>`,
        `  useEndpointInfiniteQuery<NonNullable<${In}>, ${Out}>(${spec}, ${value}, (api, p) => api.${h.call}(p)${pageOptArg});`,
        "",
      );
    }
  }

  const opens = new Map();
  for (const h of d.hooks) {
    const refs = [h.kind === "stream" ? h.open : h.pollWhile, h.retryWhen].filter(Boolean);
    for (const ref of refs) {
      const mod = importPath(file, resolve(paths.configDir, ref.module));
      opens.set(mod, [...(opens.get(mod) ?? []), ref.name]);
    }
  }
  const out = [header([paths.registryLabel, paths.clientLabel, paths.configLabel])];
  out.push(`import type { ${C} } from "${importPath(file, paths.clientModule)}";`);
  out.push(`import { ${[...used].sort().join(", ")} } from "${importPath(file, paths.hooks)}";`);
  for (const [mod, names] of [...opens].sort(([a], [b]) => (a < b ? -1 : 1)))
    out.push(`import { ${[...new Set(names)].sort().join(", ")} } from "${mod}";`);
  out.push(`import { endpointSpecs } from "../query-keys";`, "");
  out.push(
    "/*",
    ` * ${d.name}: hooks for ${d.endpoints.length} registry endpoint(s). Tenant and scope are never parameters`,
    " * (the session decides them); writes add their idempotency key and refresh what they declare.",
  );
  for (const e of d.endpoints.filter((x) => x.why)) out.push(` * No hook for ${e.name}: ${e.why}`);
  out.push(" */", "");
  const needsIn = body.some((l) => l.includes("In<"));
  const needsOut = body.some((l) => l.includes("Out<"));
  if (needsIn)
    out.push(
      `type In<K extends keyof ${C}> = ${C}[K] extends (input: infer A) => unknown ? A : never;`,
    );
  if (needsOut)
    out.push(
      `type Out<K extends keyof ${C}> = ${C}[K] extends (...args: never[]) => Promise<infer R> ? R : never;`,
    );
  out.push(`const E = endpointSpecs.${dc};`, "", ...body);
  return { file, text: out.join("\n").replace(/\n+$/, "\n") };
}

/**
 * Export names that more than one registry endpoint uses (`verification.myCases` and
 * `commerce.myCases`): their fixtures are named after the namespace too, so the fixtures index
 * re-exports every one without a clash.
 */
function sharedExportNames(model) {
  const seen = new Map();
  for (const d of model.domains)
    for (const e of d.endpoints) seen.set(e.exportName, (seen.get(e.exportName) ?? 0) + 1);
  return new Set([...seen].filter(([, n]) => n > 1).map(([name]) => name));
}

function fixtureName(e, shared) {
  if (!shared.has(e.exportName)) return `${e.exportName}Fixture`;
  const ns = e.ns.replace(/_(\w)/g, (_all, c) => c.toUpperCase());
  return `${ns}${upper(e.exportName)}Fixture`;
}

function emitFixtures(d, client, paths, shared = new Set()) {
  const file = join(paths.outDir, "fixtures", `${d.name}.ts`);
  const dc = domainConst(d.name);
  const namespaces = [...new Set(d.endpoints.map((e) => e.ns))].sort();
  const out = [header([paths.registryLabel, paths.clientLabel])];
  out.push(
    `import type { ${namespaces.join(", ")} } from "${importPath(file, paths.client)}";`,
    "",
  );
  out.push(
    "/*",
    ` * ${d.name}: one typed fake response per registry endpoint, as the server sends it. Each value is`,
    " * checked against the generated client's response type, so a fixture cannot drift from the API.",
    " * Serve them from a test fetcher (by `method` + `path`) or spread one and override a field.",
    " */",
    "",
    "type Res<C, M extends keyof C> = C[M] extends (...args: never[]) => Promise<infer R> ? R : never;",
    "",
  );
  const rows = [];
  for (const e of d.endpoints) {
    if (e.meta.stream) continue; // a stream has frames, not one response
    const name = fixtureName(e, shared);
    const value = fakeValue(client, e.ns, e.meta.returns);
    out.push(
      `/** \`${e.entry.method} ${e.entry.path}\` (${e.name}) */`,
      `export const ${name}: Res<${e.ns}.ServiceClient, "${e.exportName}"> = ${literal(value)};`,
      "",
    );
    rows.push(
      `  ${JSON.stringify(e.name)}: { method: ${JSON.stringify(e.entry.method)}, path: ${JSON.stringify(e.entry.path)}, response: ${name} },`,
    );
  }
  out.push(
    "/** Every fixture of the domain by registry name, with the route that returns it. */",
    `export const ${dc}Fixtures = {`,
    ...rows,
    "} as const;",
    "",
  );
  return { file, text: out.join("\n") };
}

// ---------------------------------------------------------------------------------------------
// Run
// ---------------------------------------------------------------------------------------------

// ---------------------------------------------------------------------------------------------
// The Refine map (ACA-184): the console's data provider dispatches over it
// ---------------------------------------------------------------------------------------------

/** Refine's operations a registry endpoint can serve, and whether each one reads. */
const REFINE_OPS = {
  getList: { read: true, byId: false },
  getOne: { read: true, byId: true },
  create: { read: false },
  update: { read: false },
  deleteOne: { read: false },
};
const REFINE_KEYS = new Set([
  "endpoint",
  "call",
  "filters",
  "rows",
  "id",
  "extra",
  "stampId",
  "idParam",
]);

/**
 * `{ <resource>: { <operation>: { endpoint, method, path, call, … } } }` from the config's
 * `refine.resources`. Refuses an operation whose endpoint is not in the registry or the client, a
 * read served by a write (or the reverse), a write without an idempotency key, a list filter the
 * endpoint does not take, and an update that does not say where the record id goes.
 */
export function buildRefineMap({ registry, client, refine }) {
  const errors = [];
  const fail = (msg) => errors.push(msg);
  const map = {};
  for (const [resource, ops] of Object.entries(refine?.resources ?? {})) {
    if (!/^[a-z][a-z0-9-]*$/.test(resource)) fail(`refine "${resource}": not a resource name`);
    const out = {};
    for (const [op, cfg] of Object.entries(ops)) {
      if (op === "why") continue;
      const at = `refine ${resource}.${op}`;
      const rule = REFINE_OPS[op];
      if (!rule) {
        fail(`${at}: not a Refine operation (${Object.keys(REFINE_OPS).join(", ")})`);
        continue;
      }
      for (const k of Object.keys(cfg)) if (!REFINE_KEYS.has(k)) fail(`${at}: unknown key "${k}"`);
      const entry = registry[cfg.endpoint];
      if (!entry) {
        fail(`${at}: ${cfg.endpoint} is not in the registry`);
        continue;
      }
      const [service, exportName] = cfg.endpoint.split(".");
      const meta = client.services[namespaceOf(service)]?.methods[exportName];
      if (!meta) {
        fail(`${at}: ${cfg.endpoint} is not in the generated client`);
        continue;
      }
      if (meta.method !== entry.method || meta.path !== entry.path) {
        fail(
          `${at}: the registry says ${entry.method} ${entry.path}, the client ${meta.method} ${meta.path}`,
        );
        continue;
      }
      const write = isWrite(entry);
      if (rule.read && write) fail(`${at}: ${cfg.endpoint} is a write; ${op} reads`);
      if (!rule.read && !write) fail(`${at}: ${cfg.endpoint} is a read; ${op} writes`);
      if (write && entry.idempotent !== true) fail(`${at}: every write carries an idempotency key`);
      if (rule.read && (meta.pathParams.length === 1) !== rule.byId)
        fail(
          rule.byId
            ? `${at}: one record is read by its id (one path parameter)`
            : `${at}: a list takes no path parameter`,
        );
      if (!ident(cfg.call ?? "")) fail(`${at}: "call" names the client method`);
      for (const f of cfg.filters ?? [])
        if (!meta.params.includes(f))
          fail(`${at}: filter "${f}" is not a parameter of ${cfg.endpoint}`);
      if (op !== "getList" && (cfg.filters || cfg.rows || cfg.id || cfg.extra))
        fail(`${at}: "filters", "rows", "id" and "extra" are for getList`);
      if (op !== "getOne" && cfg.stampId) fail(`${at}: "stampId" is for getOne`);
      if (op === "update" && !cfg.idParam)
        fail(`${at}: "idParam" names the input field the id goes in`);
      if (op !== "update" && cfg.idParam) fail(`${at}: "idParam" is for update`);
      if (cfg.idParam && !meta.params.includes(cfg.idParam))
        fail(`${at}: "${cfg.idParam}" is not a parameter of ${cfg.endpoint}`);
      if (entry.resource === undefined) fail(`${at}: ${cfg.endpoint} has no registry resource`);
      out[op] = {
        endpoint: cfg.endpoint,
        method: entry.method,
        path: entry.path,
        call: cfg.call,
        ...(cfg.filters?.length ? { filters: cfg.filters } : {}),
        ...(cfg.rows ? { rows: cfg.rows } : {}),
        ...(cfg.id ? { id: cfg.id } : {}),
        ...(cfg.extra?.length ? { extra: cfg.extra } : {}),
        ...(cfg.stampId ? { stampId: true } : {}),
        ...(cfg.idParam ? { idParam: cfg.idParam } : {}),
      };
    }
    map[resource] = out;
  }
  if (errors.length)
    throw new Error(
      `hooks-generator: ${errors.length} problem(s)\n  ${[...new Set(errors)].join("\n  ")}`,
    );
  return map;
}

function emitRefine(map, refine, paths) {
  const file = resolve(paths.configDir, refine.out);
  const C = paths.clientType;
  const text = [
    header([paths.registryLabel, paths.clientLabel, paths.configLabel]),
    `import type { ${C} } from "${refine.clientImport}";`,
    "",
    "/*",
    " * The Refine map (ACA-184): per data resource, the registry endpoint and the client method behind",
    " * each operation. The data provider dispatches over it; a resource or an operation that is not",
    " * here is one of the provider's special cases. To change it, edit `refine` in hooks.config.json.",
    " */",
    "",
    "/** One Refine operation: a registry endpoint and the client method that calls it. */",
    "export interface RefineOp {",
    "  /** The registry name (`services/endpoints.json`). */",
    "  readonly endpoint: string;",
    "  readonly method: string;",
    "  readonly path: string;",
    `  readonly call: keyof ${C};`,
    "  /** getList: `eq` filters sent as parameters of the same name; the provider applies the rest. */",
    "  readonly filters?: readonly string[];",
    "  /** getList: the response field that holds the rows (the response itself when unset). */",
    "  readonly rows?: string;",
    "  /** getList: the row field (a dot path) that is the record id; rows keep their own `id` when unset. */",
    "  readonly id?: string;",
    "  /** getList: response fields handed back beside the rows (`canManage` …). */",
    "  readonly extra?: readonly string[];",
    "  /** getOne: the record gets the requested id. */",
    "  readonly stampId?: boolean;",
    "  /** update: the input field the record id goes in. */",
    "  readonly idParam?: string;",
    "}",
    "",
    'export type RefineOperation = "getList" | "getOne" | "create" | "update" | "deleteOne";',
    "export type RefineOps = Readonly<Partial<Record<RefineOperation, RefineOp>>>;",
    "",
    `export const REFINE_MAP = ${literal(map)} as const satisfies Readonly<Record<string, RefineOps>>;`,
    "",
  ].join("\n");
  return { file, text };
}

export function generate(configPath) {
  const configFile = resolve(configPath);
  const configDir = dirname(configFile);
  const config = JSON.parse(readFileSync(configFile, "utf8"));
  const at = (p) => resolve(configDir, p);
  const repo = resolve(fileURLToPath(new URL("../../../../../../..", import.meta.url)));
  const label = (p) => relative(repo, p).replace(/\\/g, "/");

  const registryFile = at(config.registry);
  const clientFile = at(config.encoreClient);
  const registry = JSON.parse(readFileSync(registryFile, "utf8"));
  // The barrel and the per-service files it re-exports, as one text (gen-client.mjs splits it).
  const client = parseEncoreClient(readClientText(clientFile));
  const model = buildModel({ registry, client, config });

  const paths = {
    configDir,
    outDir: at(config.outDir),
    client: clientFile,
    clientModule: at(config.client.module),
    clientType: config.client.type,
    hooks: at(config.runtime.hooks),
    rules: at(config.runtime.rules),
    registryLabel: label(registryFile),
    clientLabel: label(clientFile),
    configLabel: label(configFile),
  };
  const files = [emitQueryKeys(model, paths)];
  const shared = sharedExportNames(model);
  for (const d of model.domains)
    files.push(emitHooks(d, paths), emitFixtures(d, client, paths, shared));
  files.push({
    file: join(paths.outDir, "fixtures", "index.ts"),
    text: [
      header([paths.registryLabel, paths.clientLabel]),
      "// Typed fake responses, one module per domain. For tests only: never import from app code.",
      ...model.domains.map((d) => `export * from "./${d.name}";`),
      "",
    ].join("\n"),
  });
  if (config.refine) {
    if (!config.refine.out || !config.refine.clientImport)
      throw new Error('hooks-generator: "refine" needs "out" and "clientImport"');
    files.push(
      emitRefine(buildRefineMap({ registry, client, refine: config.refine }), config.refine, paths),
    );
  }
  return { files, model, paths, label };
}

function main(argv) {
  const check = argv.includes("--check");
  const configPath = argv.find((a) => !a.startsWith("--"));
  if (!configPath) {
    console.error("usage: hooks-generator.mjs <hooks.config.json> [--check]");
    process.exit(2);
  }
  let result;
  try {
    result = generate(configPath);
  } catch (err) {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  }
  const { files, model, paths, label } = result;
  const expected = new Set(files.map((f) => f.file));
  // Files a previous run wrote for a domain that has since left the config.
  const orphans = [];
  for (const dir of ["hooks", "fixtures"]) {
    const full = join(paths.outDir, dir);
    if (!existsSync(full)) continue;
    for (const name of readdirSync(full)) {
      const p = join(full, name);
      if (name.endsWith(".ts") && !expected.has(p)) orphans.push(p);
    }
  }

  if (check) {
    const drift = files.filter(
      (f) => !existsSync(f.file) || readFileSync(f.file, "utf8") !== f.text,
    );
    for (const f of drift) console.error(`hooks-generator: ${label(f.file)} is out of date`);
    for (const p of orphans) console.error(`hooks-generator: ${label(p)} is no longer generated`);
    if (drift.length || orphans.length) {
      console.error("hooks-generator: run `pnpm academorix gen api` and commit the result");
      process.exit(1);
    }
    console.log(`hooks-generator: ok (${files.length} files up to date)`);
    return;
  }
  for (const p of orphans) {
    console.error(`hooks-generator: ${label(p)} is no longer generated — delete it`);
    process.exitCode = 1;
  }
  let written = 0;
  for (const f of files) {
    if (existsSync(f.file) && readFileSync(f.file, "utf8") === f.text) continue;
    mkdirSync(dirname(f.file), { recursive: true });
    writeFileSync(f.file, f.text);
    written++;
  }
  const hooks = model.domains.reduce((n, d) => n + d.hooks.length, 0);
  console.log(
    `hooks-generator: ${model.domains.length} domain(s), ${hooks} hook spec(s), ${written} file(s) written` +
      (model.skipped.length
        ? `; ${model.skipped.length} registry endpoint(s) outside a domain`
        : ""),
  );
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2));
}
