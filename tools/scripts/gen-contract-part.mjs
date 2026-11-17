#!/usr/bin/env node
// One contract part of @academorix/api, generated (platform foundations, F16; ADR 0050).
//
//   node tools/scripts/gen-contract-part.mjs <domain>            write the part and its route table
//   node tools/scripts/gen-contract-part.mjs <domain> --check    fail if a committed file is stale
//   node tools/scripts/gen-contract-part.mjs <domain> --report   print the findings (never fails)
//   node tools/scripts/gen-contract-part.mjs --all [--check]     every domain that has a table
//
// The typed contract of @academorix/api is made of contract parts (packages/academorix/api/src/*.ts,
// each an exported `*Api` interface plus the wire types it speaks) and route tables
// (src/http/routes*.ts). packages/academorix/api/scripts/gen-contract.mjs reads them as text and
// compiles src/generated/academorix-client.ts. This script writes one part and its route table
// instead of a person, so the contract has one source: the catalogue.
//
// Inputs, all committed files (no running Encore, no type checker, no secrets):
//   docs/api/actions.json                                  per endpoint: verb, path, service,
//                                                          idempotency, input and output type names
//   packages/academorix/domain/src/ids.ts                  the id table: an `Id<"kind">` in the
//                                                          table must name a kind that exists
//   tools/scripts/data/contract-parts/<domain>.json        the small table a person writes: the
//                                                          closed unions, the wire types, the
//                                                          one-line summaries and the narrowed
//                                                          argument types the catalogue cannot know
//
// Outputs (committed; do not hand-edit):
//   the part file and the route table the domain's table names
//
// What the table can say (F16b widened it; every field is optional unless noted):
//   part.imports, part.idempotentType   the import lines, and `Idempotent` for `Idempotent & { ... }`
//   declarations                        { union }, { alias }, { interface, extends, doc } with fields
//                                       whose `type` is a string or the lines of a multi-line type
//                                       (a first line of "" puts the type on the next line)
//   methods: style                      "object" (default), "positional" (an argument that is not a
//                                       path parameter goes in the query object), or "query" (one
//                                       optional object argument, sent as conditional spreads)
//   methods: inputType, inputUnion      a named input interface of the table, or two shapes told
//                                       apart by their first field
//   fields: expr, spread                the expression a field is sent as; "truthy" or "defined"
//                                       sends it only when it is set
//   methods: paramType, signatureParam  (query style) the named type the signature takes instead of
//                                       the inline object, and the parameter name the contract uses
//                                       when the route callback names it differently
//   methods: input[].doc                a doc line above that field in an object-style input
//   methods: routedIn                   the route entry is written by hand in that file (a repo
//                                       path); no entry is generated, and a missing entry is a finding
//
// What F16d added (reports, development, documents):
//   part.extends                        the part interface extends another one (`ReportsApi extends AnalyticsApi`)
//   routes.prelude                      lines written after the `wire` helper (a `w()` cast helper)
//   alias type ["", ...]                a first line of "" puts the type on the next line (no trailing space)
//   methods: params                     the signature's parameters as written (a member with line breaks
//                                       is one string); the route is still built from `input`
//   methods: arg, destructure           the object argument of the call is written as is (`w(i)`,
//                                       `{ ...q }`, `rest`); `destructure` takes the path parameters
//                                       out of `i` and sends `rest`; fields are then not compared
//   methods: leading                    (query style) values sent before the argument (`q.scheduleId`)
//   fields: members                     (positional style) a trailing argument sent as its own object,
//                                       one conditional member at a time
//   fields: spread "notUndefined"       sends the field when it is not `undefined` (null still goes)
//   query objects                       an expanded object keeps the doc line above a field
//
// What F16e added (facilities, notifications, marketing):
//   fields: wireName                    the key the field is sent under, when it is not the field's name
//   methods: unrouted                   the method is in the contract but no route serves it today; no
//                                       entry is written and an info finding says so
//   methods: leading (object style)    the path arguments as written (`i.notificationId` for `:id`)
//   methods: callback (positional)     the callback's parameter names when they differ from the signature's
//   methods: params, one object type    a lone `input: {` ... `}` parameter on several lines hugs the call
//   methods: arg null                   no object argument is sent (only the leading path arguments)
//   arg on an object-style method       the callback is always `(i)`, even with no fields
//   a return type on several lines      hugs the signature: only its first line counts for the width
//
// What F16f changed (messaging, staff, studio):
//   an unwrapped answer whose `(await call)` fits but `.name,` does not breaks before `.name`
//                                       (the line a formatter writes), instead of running past 100 columns
//
// What F16g changed (support, theming, onboarding):
//   methods: callback (object style)    the callback's parameter list when it is not `(i)`; `[]` writes
//                                       `()` for a method with no input whose call still sends a fixed
//                                       argument (`arg: "{}"`)
//   methods: inputType, routedIn        unchanged; a contract method with no catalogue row (Intercom is
//                                       left out of the catalogue) stays in a hand file the part extends
//
// What F16h changed (assistant, identity, trials, verification):
//   routes without a path               a part whose route entries are all written by hand (verification:
//                                       a mapping helper or a cast on every answer) has
//                                       `routes: { hand: "<path>" }` and no generated route table;
//                                       only the part file is written
//
// The output is deterministic: no date, no duration, the order of the table. Differences between
// the table and the catalogue (a field the endpoint does not have, a wire name that moved) are
// reported as findings (check id "contract-part"); they never fail the run. A catalogue row that
// is missing, or a table that cannot be written as TypeScript, does.
import { existsSync, readdirSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { finding, report } from "./lib/findings.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../..");

export const CHECK_ID = "contract-part";
export const TABLES_DIR = "tools/scripts/data/contract-parts";
export const CATALOGUE_PATH = "docs/api/actions.json";
export const IDS_PATH = "packages/academorix/domain/src/ids.ts";
const SELF = "tools/scripts/gen-contract-part.mjs";
const WIDTH = 100;

export class GenError extends Error {}
const fail = (message) => {
  throw new GenError(message);
};

// ---- reading the inputs ------------------------------------------------------------------------

/** The catalogue as a map `service.name` -> row. */
export function indexCatalogue(catalogue) {
  const map = new Map();
  for (const row of catalogue.actions ?? []) map.set(row.key, row);
  return map;
}

/** The id kinds in `ID_PREFIX` (`athlete`, `staffInvite`, ...), read as text. */
export function readIdKinds(text) {
  const body = /export const ID_PREFIX = \{([\s\S]*?)\n\} as const/.exec(text)?.[1];
  if (body === undefined) fail(`${IDS_PATH}: ID_PREFIX was not found`);
  const kinds = new Set();
  for (const m of body.matchAll(/^\s{2}(\w+):\s*"/gm)) kinds.add(m[1]);
  return kinds;
}

/** The string members of `export const NAME ... = [ ... ]` in a source text, or null. */
export function readStringList(text, name) {
  const m = new RegExp(`export const ${name}\\b[^=]*=\\s*\\[([^\\]]*)\\]`).exec(text);
  if (!m) return null;
  return [...m[1].matchAll(/"([^"]*)"/g)].map((s) => s[1]);
}

/** The top-level field names of a catalogue input type such as `{ a: string; b?: number }`. */
export function inputFieldNames(source) {
  if (typeof source !== "string") return [];
  const type = source.replace(/\/\*[\s\S]*?\*\//g, "");
  const names = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < type.length; i++) {
    const c = type[i];
    if (c === "{" || c === "(" || c === "[" || c === "<") depth++;
    else if (c === "}" || c === ")" || c === "]" || c === ">") depth--;
    else if ((c === ";" || c === ",") && depth === 1) {
      const name = /^\s*(\w+)\??\s*:/.exec(type.slice(start, i))?.[1];
      if (name) names.push(name);
      start = i + 1;
    }
    if (i === 0) start = 1;
  }
  const last = /^\s*(\w+)\??\s*:/.exec(type.slice(start))?.[1];
  if (last) names.push(last);
  return names;
}

const pathParams = (path) => [...path.matchAll(/:(\w+)/g)].map((m) => m[1]);

// ---- writing TypeScript ------------------------------------------------------------------------

const header = (table, what) =>
  [
    `// Code generated by ${SELF} from ${TABLES_DIR}/${table.domain}.json and ${CATALOGUE_PATH}. DO NOT EDIT.`,
    `// Regenerate: node ${SELF} ${table.domain}`,
    `// ${what}`,
    "",
  ].join("\n");

/** A doc comment: a string is one line, an array is a block with one line per member. */
const doc = (text, indent = "") => {
  if (!text || (Array.isArray(text) && text.length === 0)) return [];
  if (Array.isArray(text)) {
    return [`${indent}/**`, ...text.map((l) => `${indent} * ${l}`.trimEnd()), `${indent} */`];
  }
  return [`${indent}/** ${text} */`];
};

/** A type written on several lines is stored as an array: the first line follows the name. */
const typeLines = (type) => (Array.isArray(type) ? type : [type]);
const typeText = (type) => typeLines(type).join("\n");

function union(decl) {
  const values = decl.values.map((v) => JSON.stringify(v));
  const one = `export type ${decl.union} = ${values.join(" | ")};`;
  const lines = [
    ...doc(decl.doc),
    one.length <= WIDTH
      ? one
      : `export type ${decl.union} =\n${values.map((v) => `  | ${v}`).join("\n")};`,
  ];
  if (decl.list) {
    const items = values.join(", ");
    const head = `export const ${decl.list}: readonly ${decl.union}[] = `;
    lines.push(
      "",
      `${head}[${items}];`.length <= WIDTH
        ? `${head}[${items}];`
        : `${head}[\n${values.map((v) => `  ${v},`).join("\n")}\n];`,
    );
  }
  return lines.join("\n");
}

function iface(decl) {
  const lines = [
    ...doc(decl.doc),
    `export interface ${decl.interface}${decl.extends ? ` extends ${decl.extends}` : ""} {`,
  ];
  for (const f of decl.fields) {
    const [first, ...rest] = typeLines(f.type);
    lines.push(
      ...doc(f.doc, "  "),
      `  ${f.name}${f.optional ? "?" : ""}:${first === "" ? "" : ` ${first}`}${rest.length ? "" : ";"}`,
      ...rest.map((l, i) => `  ${l}${i === rest.length - 1 ? ";" : ""}`),
    );
  }
  lines.push("}");
  return lines.join("\n");
}

function alias(decl) {
  const [first, ...rest] = typeLines(decl.type);
  return [
    ...doc(decl.doc),
    `export type ${decl.alias} =${first === "" ? "" : ` ${first}`}${rest.length ? "" : ";"}`,
    ...rest.map((l, i) => `${l}${i === rest.length - 1 ? ";" : ""}`),
  ].join("\n");
}

/** What a method's catalogue row says about its wire call. */
function wireFacts(method, row) {
  const keyedOnWire = row.idempotency !== "none" && row.idempotency != null;
  const keyedInContract = keyedOnWire || method.contractKey === true;
  return { keyedOnWire, keyedInContract };
}

const field = (f) => `${f.name}${f.optional ? "?" : ""}: ${typeText(f.type)}`;

/** The members of a method's `input` object, the idempotency key first. */
function inputMembers(method, keyedInContract, keyInline) {
  return [
    ...(keyedInContract && keyInline ? ["idempotencyKey: string"] : []),
    ...(method.input ?? []).map(field),
  ];
}

/** `name(params): returns;` on one line when it fits, else one parameter to a line. */
function signature(name, params, returns) {
  const one = `  ${name}(${params.join(", ")}): ${returns};`;
  // A return type written on several lines (an object type) hugs the signature: only its first
  // line counts, unless a parameter itself runs over several lines.
  const oneLine = params.some((p) => p.includes("\n")) ? one : one.split("\n")[0];
  if (oneLine.length <= WIDTH) return [one];
  // A single object-type parameter written on several lines hugs the parentheses.
  if (params.length === 1 && /^\w+\??: \{\n/.test(params[0]) && params[0].endsWith("\n  }")) {
    return [one];
  }
  for (const p of params) {
    const [head, ...more] = p.split("\n");
    if (
      `    ${head}${more.length ? "" : ","}`.length > WIDTH ||
      more.some((l) => l.length > WIDTH)
    ) {
      fail(`${name}: the parameter "${p}" is too wide to write`);
    }
  }
  return [`  ${name}(`, ...params.map((p) => `    ${p},`), `  ): ${returns};`];
}

/** A return type on several lines hugs the signature: only the first line counts for the width. */
const firstLine = (text) => text.split("\n")[0];

function methodSignature(method, row, part) {
  const { keyedInContract } = wireFacts(method, row);
  const style = method.style ?? "object";
  const fields = method.input ?? [];
  const returns = `Promise<${typeText(method.output)}>`;
  const lines = [
    ...doc(
      `\`${row.endpoint.method} ${row.endpoint.path}\`${method.summary ? ` - ${method.summary}` : ""}`,
      "  ",
    ),
  ];
  if (method.params) {
    return [...lines, ...signature(method.name, method.params.map(typeText), returns)];
  }
  if (method.inputType) {
    return [...lines, ...signature(method.name, [`input: ${method.inputType}`], returns)];
  }
  if (style === "query") {
    const q = method.signatureParam ?? method.param ?? "q";
    const members = fields.map(field);
    const mark = method.paramOptional ? "?" : "";
    if (method.paramType) {
      return [...lines, ...signature(method.name, [`${q}${mark}: ${method.paramType}`], returns)];
    }
    const one = `  ${method.name}(${q}${mark}: { ${members.join("; ")} }): ${returns};`;
    const documented = fields.some((f) => f.doc);
    if (!documented && firstLine(one).length <= WIDTH) return [...lines, one];
    return [
      ...lines,
      `  ${method.name}(${q}${mark}: {`,
      ...members.flatMap((m, i) => [...doc(fields[i].doc, "    "), `    ${m};`]),
      `  }): ${returns};`,
    ];
  }
  if (method.inputUnion) {
    if (keyedInContract) fail(`${method.name}: a union input cannot carry an idempotency key`);
    const branches = method.inputUnion.map((b) => `{ ${b.map(field).join("; ")} }`);
    return [...lines, ...signature(method.name, [`input: ${branches.join(" | ")}`], returns)];
  }
  if (style === "positional") {
    if (keyedInContract) {
      fail(`${method.name}: a positional method cannot carry an idempotency key`);
    }
    return [...lines, ...signature(method.name, fields.map(field), returns)];
  }
  const aliased = part.idempotentType && keyedInContract;
  const members = inputMembers(method, keyedInContract, !aliased);
  if (members.length === 0) {
    return [
      ...lines,
      aliased
        ? `  ${method.name}(input: ${part.idempotentType}): ${returns};`
        : `  ${method.name}(): ${returns};`,
    ];
  }
  const lead = aliased ? `${part.idempotentType} & ` : "";
  // A field with a `doc` forces the expanded form: the doc line sits above its member.
  const documented = fields.some((f) => f.doc);
  const offset = members.length - fields.length;
  const expanded = (indent) =>
    members.flatMap((m, i) => [...doc(fields[i - offset]?.doc, indent), `${indent}${m};`]);
  const one = `  ${method.name}(input: ${lead}{ ${members.join("; ")} }): ${returns};`;
  if (!documented && firstLine(one).length <= WIDTH) return [...lines, one];
  if (aliased) {
    const inline = `    input: ${lead}{ ${members.join("; ")} },`;
    if (!documented && inline.length <= WIDTH) {
      return [...lines, `  ${method.name}(`, inline, `  ): ${returns};`];
    }
    return [
      ...lines,
      `  ${method.name}(`,
      `    input: ${lead}{`,
      ...expanded("      "),
      "    },",
      `  ): ${returns};`,
    ];
  }
  return [...lines, `  ${method.name}(input: {`, ...expanded("    "), `  }): ${returns};`];
}

function renderPart(table, rows) {
  const out = [header(table, "The contract part: wire types and the narrowed method signatures.")];
  if (table.part.imports?.length) out.push(...table.part.imports, "");
  if (table.part.doc?.length) {
    out.push("/*", ...table.part.doc.map((l) => ` * ${l}`.trimEnd()), " */", "");
  }
  for (const decl of table.declarations) {
    out.push(decl.union ? union(decl) : decl.alias ? alias(decl) : iface(decl), "");
  }
  out.push(
    `export interface ${table.part.interface}${table.part.extends ? ` extends ${table.part.extends}` : ""} {`,
  );
  for (const method of table.methods) {
    out.push(...methodSignature(method, rows.get(method.key), table.part));
  }
  out.push("}", "");
  return out.join("\n");
}

/** The value a field is sent as: `i.name`, or the table's own expression. */
const sent = (f, acc = "i") => f.expr ?? `${acc}.${f.name}`;

/** `{ a: i.a, b: i.b }` where the key and the value agree, `{ a, b }` for a positional name. */
const entry = (name, value) => (name === value ? name : `${name}: ${value}`);

/**
 * One member of the object sent to Encore: a plain `name: value`, or a conditional spread
 * (`spread: "truthy"` sends the field when it is set, `"defined"` when it is not null or undefined).
 * `acc` is how the argument is reached (`i`, `q`); an optional argument tests through `q?.`.
 */
function member(f, acc, optionalArg) {
  const value = sent(f, acc);
  const key = f.wireName ?? f.name;
  if (!f.spread) return { flat: entry(key, value) };
  const reach = optionalArg ? `${acc}?.${f.name}` : `${acc}.${f.name}`;
  const test =
    f.spread === "defined"
      ? `${reach} != null`
      : f.spread === "notUndefined"
        ? `${reach} !== undefined`
        : reach;
  const obj = `{ ${entry(key, value)} }`;
  return {
    flat: `...(${test} ? ${obj} : {})`,
    wrap: (ind) => [`${ind}...(${test}`, `${ind}  ? ${obj}`, `${ind}  : {}),`],
  };
}

/** A member as the lines of an expanded object at `indent`; each ends in a comma. */
function memberLines(m, indent) {
  const one = `${indent}${m.flat},`;
  if (one.length <= WIDTH || !m.wrap) return [one];
  const wrapped = m.wrap(indent);
  if (wrapped.some((l) => l.length > WIDTH)) fail(`"${m.flat}" is too wide to write`);
  return wrapped;
}

/** The call on one line, however wide. */
const flatCall = (callee, leading, entries) =>
  `${callee}(${[
    ...leading,
    ...(entries[0]?.raw !== undefined
      ? [entries[0].raw]
      : entries.length
        ? [`{ ${entries.map((e) => e.flat).join(", ")} }`]
        : []),
  ].join(", ")})`;

/** The call `c.enc.<service>.<name>(...)`, as one line or with the last object argument expanded. */
function callLines(callee, leading, entries, indent, tail) {
  const flat = flatCall(callee, leading, entries);
  if (`${indent}${flat}${tail}`.length <= WIDTH) return [`${indent}${flat}${tail}`];
  if (entries.length === 0) return null;
  if (entries[0].raw !== undefined) {
    const args = [...leading, entries[0].raw].map((a) => `${indent}  ${a},`);
    if (args.some((l) => l.length > WIDTH)) return null;
    return [`${indent}${callee}(`, ...args, `${indent})${tail}`];
  }
  const head = `${indent}${callee}(${[...leading, "{"].join(", ")}`;
  return [head, ...entries.flatMap((e) => memberLines(e, `${indent}  `)), `${indent}})${tail}`];
}

/** The fields of the interface a method takes as its whole input (`inputType`). */
function inputFields(table, method) {
  const decl = table.declarations.find((d) => d.interface === method.inputType);
  if (!decl) fail(`${method.name}: inputType ${method.inputType} is not an interface of the table`);
  return decl.fields;
}

function routeEntry(method, row, table) {
  const style = method.style ?? "object";
  const { keyedOnWire } = wireFacts(method, row);
  const ns = row.service.replace(/-/g, "_");
  const params = pathParams(row.endpoint.path);
  const fields = method.input ?? [];
  const callee = `c.enc.${ns}.${row.name}`;

  let callback;
  let leading;
  let entries;
  let unionArg = null;
  if (method.inputUnion) {
    if (params.length) fail(`${method.name}: a union input cannot have path parameters`);
    callback = "(i)";
    leading = [];
    entries = [];
    const [a, b] = method.inputUnion;
    const one = (branch) => `{ ${branch.map((f) => entry(f.name, sent(f))).join(", ")} }`;
    unionArg = { test: `${JSON.stringify(a[0].name)} in i`, yes: one(a), no: one(b) };
  } else if (style === "positional") {
    for (const p of params) {
      if (!fields.some((f) => f.name === p))
        fail(`${method.name}: path parameter ${p} has no argument`);
    }
    callback = `(${(method.callback ?? fields.map((f) => f.name)).join(", ")})`;
    leading = method.leading ?? params;
    // A trailing argument with `members` is sent as its own object, member by member.
    entries = fields
      .filter((f) => !params.includes(f.name))
      .flatMap((f) =>
        f.members
          ? f.members.map((m) => member(m, f.name, f.optional === true))
          : [member({ ...f, expr: f.expr ?? f.name }, "i", false)],
      );
  } else if (style === "query") {
    const q = method.param ?? "q";
    callback = `(${q})`;
    leading = method.leading ?? [];
    entries = fields.map((f) => member(f, q, method.paramOptional === true));
  } else {
    const wireFields = method.inputType ? inputFields(table, method) : fields;
    callback =
      method.callback !== undefined
        ? `(${method.callback.join(", ")})`
        : wireFields.length || keyedOnWire || method.contractKey || method.arg !== undefined
          ? "(i)"
          : "()";
    // `leading` names the path arguments when they are not `i.<path parameter>` (the contract
    // calls the field `notificationId`, the path says `:id`); the fields they read are not sent again.
    const taken = method.leading ? method.leading.map((l) => /^i\.(\w+)$/.exec(l)?.[1]) : params;
    leading =
      method.leading ??
      params.map((p) => {
        if (method.arg === undefined && !wireFields.some((f) => f.name === p)) {
          fail(`${method.name}: path parameter ${p} is not an input field`);
        }
        return method.destructure ? p : `i.${p}`;
      });
    entries = [
      ...(keyedOnWire ? [{ flat: "idempotencyKey: i.idempotencyKey" }] : []),
      ...wireFields.filter((f) => !taken.includes(f.name)).map((f) => member(f, "i", false)),
    ];
  }
  // `arg`: the object argument is written as is (`{ ...q }`, `w(i)`, `w(rest)`); `destructure`:
  // the path parameters are taken out of `i` and the argument is the rest.
  if (method.arg === null) entries = [];
  else if (method.arg !== undefined) entries = [{ raw: method.arg }];
  if (method.destructure && (method.arg === undefined || style !== "object" || method.inputUnion)) {
    fail(`${method.name}: destructure needs an object-style method with an arg`);
  }
  const asyncKw = method.unwrap || method.output === "void" ? "async " : "";
  const stem = `    impl: (c) => ${asyncKw}${callback}`;
  const head = `${stem} =>`;
  const lines = [
    `  ${method.name}: {`,
    `    service: ${JSON.stringify(row.service)},`,
    `    endpoint: ${JSON.stringify(`${row.endpoint.method} ${row.endpoint.path}`)},`,
  ];
  if (method.destructure) {
    if (method.unwrap || method.output === "void") {
      fail(`${method.name}: destructure cannot unwrap or answer void`);
    }
    const ret = `      return wire(${flatCall(callee, leading, entries)});`;
    if (ret.length > WIDTH) {
      fail(`${method.name}: the route is too wide to write; keep it in a hand-written table`);
    }
    lines.push(`${stem} => {`, `      const { ${params.join(", ")}, ...rest } = i;`, ret, "    },");
  } else if (method.output === "void") {
    const call = callLines(callee, leading, entries, "      await ", ";");
    if (!call || call.length !== 1 || unionArg) {
      fail(`${method.name}: the route is too wide to write; keep it in a hand-written table`);
    }
    lines.push(`${stem} => {`, call[0], "    },");
  } else if (unionArg) {
    const callOne = `${callee}(${unionArg.test} ? ${unionArg.yes} : ${unionArg.no})`;
    const expr = `wire(${callOne})`;
    if (`${head} ${expr},`.length <= WIDTH) lines.push(`${head} ${expr},`);
    else if (`      ${expr},`.length <= WIDTH) lines.push(head, `      ${expr},`);
    else if (`        ${callOne},`.length <= WIDTH)
      lines.push(head, "      wire(", `        ${callOne},`, "      ),");
    else {
      lines.push(
        head,
        "      wire(",
        `        ${callee}(`,
        `          ${unionArg.test}`,
        `            ? ${unionArg.yes}`,
        `            : ${unionArg.no},`,
        "        ),",
        "      ),",
      );
    }
  } else {
    const flat = flatCall(callee, leading, entries);
    const withFlat = (call) =>
      method.unwrap ? `wire((await ${call}).${method.unwrap})` : `wire(${call})`;
    if (flat && `${head} ${withFlat(flat)},`.length <= WIDTH)
      lines.push(`${head} ${withFlat(flat)},`);
    else if (flat && `      ${withFlat(flat)},`.length <= WIDTH)
      lines.push(head, `      ${withFlat(flat)},`);
    else if (flat && `        ${method.unwrap ? `(await ${flat})` : `${flat},`}`.length <= WIDTH) {
      // An unwrapped answer breaks before `.name` when `(await call).name,` does not fit.
      const inner = method.unwrap ? `(await ${flat})` : flat;
      const tail = method.unwrap ? `.${method.unwrap},` : ",";
      lines.push(head, "      wire(");
      if (`        ${inner}${tail}`.length <= WIDTH) lines.push(`        ${inner}${tail}`);
      else lines.push(`        ${inner}`, `          ${tail}`);
      lines.push("      ),");
    } else {
      if (method.unwrap) {
        const open = callLines(callee, leading, entries, "          ", "");
        if (!open || open.length === 1) {
          fail(`${method.name}: the route is too wide to write; keep it in a hand-written table`);
        }
        const [first, ...rest] = open;
        lines.push(
          head,
          "      wire(",
          "        (",
          `          await ${first.trimStart()}`,
          ...rest,
          `        ).${method.unwrap},`,
          "      ),",
        );
      } else {
        const expanded = callLines(callee, leading, entries, "        ", ",");
        if (!expanded || expanded.length === 1) {
          fail(`${method.name}: the route is too wide to write; keep it in a hand-written table`);
        }
        lines.push(head, "      wire(", ...expanded, "      ),");
      }
    }
  }
  lines.push("  },");
  return lines;
}

function renderRoutes(table, rows) {
  const out = [
    header(table, "The route table of the part: which endpoint serves each contract method."),
    'import type { HttpRoutes } from "./routes";',
    "",
    "const wire = async <T>(p: unknown): Promise<T> => (await p) as T;",
    ...(table.routes.prelude?.length ? ["", ...table.routes.prelude] : []),
    "",
    `export const ${table.routes.const}: HttpRoutes = {`,
  ];
  for (const method of table.methods) {
    if (method.routedIn || method.unrouted) continue;
    out.push(...routeEntry(method, rows.get(method.key), table));
  }
  out.push("};", "");
  return out.join("\n");
}

// ---- checking the table against the catalogue --------------------------------------------------

function checkTable(table, rows, idKinds, readSource) {
  const findings = [];
  const path = `${TABLES_DIR}/${table.domain}.json`;
  const add = (rule, message, fix, severity = "warn") =>
    findings.push(finding({ check: CHECK_ID, rule, severity, path, message, fix }));

  for (const decl of table.declarations) {
    if (decl.union && decl.valuesFrom) {
      const text = readSource(decl.valuesFrom.file);
      const found = text === null ? null : readStringList(text, decl.valuesFrom.const);
      if (found === null) {
        add(
          "union-source-unreadable",
          `${decl.union}: ${decl.valuesFrom.const} could not be read from ${decl.valuesFrom.file}.`,
          "Point valuesFrom at the exported list the service validates with.",
        );
      } else if (found.join("|") !== decl.values.join("|")) {
        add(
          "union-differs",
          `${decl.union} lists [${decl.values.join(", ")}] but ${decl.valuesFrom.file} has [${found.join(", ")}].`,
          "Change the table to match the service, or the other way round.",
        );
      }
    }
  }
  for (const method of table.methods) {
    const row = rows.get(method.key);
    if (method.unrouted) {
      add(
        "unrouted",
        `${method.name}: ${method.key} is in the contract and the catalogue but no route serves it.`,
        "Add the route (a new wire behaviour, agreed first), or drop the method from the contract.",
        "info",
      );
      continue;
    }
    if (method.routedIn) {
      const text = readSource(method.routedIn);
      if (text === null || !new RegExp(`^ {2}${method.name}: \\{`, "m").test(text)) {
        add(
          "routed-in-missing",
          `${method.name}: ${method.routedIn} has no route entry named ${method.name}.`,
          "Write the entry there, or drop routedIn and let this tool generate it.",
        );
      }
      continue;
    }
    const { keyedOnWire } = wireFacts(method, row);
    if (method.contractKey && !keyedOnWire) {
      add(
        "key-not-on-wire",
        `${method.name}: the contract takes an idempotency key but ${method.key} has none on the wire.`,
        "Keep it only while the callers send one; otherwise drop contractKey.",
        "info",
      );
    }
    if (method.wireOutput && row.output?.type && row.output.type !== method.wireOutput) {
      add(
        "output-differs",
        `${method.name}: the table says the wire answers ${method.wireOutput}, the catalogue says ${row.output.type}.`,
        "Update wireOutput after checking the contract type still fits.",
      );
    }
    // A route written with `arg` sends the whole input as is: there are no fields to compare.
    if (method.arg !== undefined) continue;
    // A named catalogue input (`CreateStoryRequest`) has no fields to read here.
    if (typeof row.input?.type === "string" && !/^\s*\{/.test(row.input.type)) continue;
    const wireFields = new Set(inputFieldNames(row.input?.type));
    wireFields.delete("idempotencyKey");
    const mine = new Set(
      [
        ...(method.input ?? []).flatMap((f) => f.members ?? [f]),
        ...(method.inputUnion ?? []).flat(),
        ...(method.inputType ? inputFields(table, method) : []),
      ].map((f) => f.name),
    );
    for (const name of mine) {
      if (!wireFields.has(name)) {
        add(
          "input-not-on-wire",
          `${method.name}: input field ${name} is not in the catalogue input of ${method.key}.`,
          "Remove the field, or regenerate the catalogue if the endpoint gained it.",
        );
      }
    }
    for (const name of wireFields) {
      if (!mine.has(name)) {
        add(
          "input-missing",
          `${method.name}: the catalogue input of ${method.key} has field ${name} the contract leaves out.`,
          "Add the field to the table, or keep it out on purpose.",
        );
      }
    }
  }
  const types = [
    ...table.declarations.flatMap((d) =>
      d.alias ? [d.type] : (d.fields ?? []).map((f) => f.type),
    ),
    ...table.methods.flatMap((m) => [
      ...(m.input ?? []).map((f) => f.type),
      ...(m.inputUnion ?? []).flat().map((f) => f.type),
    ]),
  ].map(typeText);
  for (const type of types) {
    for (const m of type.matchAll(/\bId<"(\w+)">/g)) {
      if (!idKinds.has(m[1])) fail(`the table uses Id<"${m[1]}">, which is not in ${IDS_PATH}`);
    }
  }
  return findings;
}

function checkShape(table, rows) {
  for (const key of ["domain", "part", "routes", "declarations", "methods"]) {
    if (table[key] === undefined) fail(`the table has no "${key}"`);
  }
  const seen = new Set();
  for (const method of table.methods) {
    if (seen.has(method.name)) fail(`method ${method.name} is listed twice`);
    seen.add(method.name);
    if (!rows.has(method.key)) {
      fail(`${method.name}: the catalogue (${CATALOGUE_PATH}) has no row ${method.key}`);
    }
    if (!method.output) fail(`${method.name}: output is required`);
  }
}

// ---- the whole build ---------------------------------------------------------------------------

/**
 * Build the files of one domain.
 * `inputs`: { catalogue, idsText, readSource(path) -> text | null }
 * Returns { files: [{ path, text }], findings }.
 */
export function build(table, inputs) {
  const rows = indexCatalogue(inputs.catalogue);
  checkShape(table, rows);
  const idKinds = readIdKinds(inputs.idsText);
  const findings = checkTable(table, rows, idKinds, inputs.readSource);
  return {
    files: [
      { path: table.part.path, text: renderPart(table, rows) },
      // A part whose routes are all hand-written has no generated table: `routes.path` is left out.
      ...(table.routes.path ? [{ path: table.routes.path, text: renderRoutes(table, rows) }] : []),
    ],
    findings,
  };
}

export function loadTable(repoRoot, domain) {
  const file = join(repoRoot, TABLES_DIR, `${domain}.json`);
  if (!existsSync(file)) fail(`no table for "${domain}": ${TABLES_DIR}/${domain}.json`);
  const table = JSON.parse(readFileSync(file, "utf8"));
  if (table.domain !== domain) fail(`${domain}.json says domain "${table.domain}"`);
  return table;
}

export function loadInputs(repoRoot) {
  const read = (rel) => readFileSync(join(repoRoot, rel), "utf8");
  return {
    catalogue: JSON.parse(read(CATALOGUE_PATH)),
    idsText: read(IDS_PATH),
    readSource: (rel) => (existsSync(join(repoRoot, rel)) ? read(rel) : null),
  };
}

export function domains(repoRoot) {
  const dir = join(repoRoot, TABLES_DIR);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .map((f) => f.slice(0, -5))
    .sort();
}

// ---- main --------------------------------------------------------------------------------------

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  const check = argv.includes("--check");
  const wanted = argv.includes("--all") ? domains(root) : argv.filter((a) => !a.startsWith("--"));
  if (wanted.length === 0) {
    console.error(`usage: node ${SELF} <domain> [--check|--report] | --all [--check]`);
    process.exit(2);
  }
  try {
    const inputs = loadInputs(root);
    const findings = [];
    const stale = [];
    for (const domain of wanted) {
      const result = build(loadTable(root, domain), inputs);
      findings.push(...result.findings);
      for (const file of result.files) {
        const target = join(root, file.path);
        const current = existsSync(target) ? readFileSync(target, "utf8") : "";
        if (current === file.text) continue;
        if (check) stale.push(file.path);
        else if (!argv.includes("--report")) {
          mkdirSync(dirname(target), { recursive: true });
          writeFileSync(target, file.text);
          console.log(`wrote ${file.path}`);
        }
      }
    }
    if (argv.includes("--report")) process.exit(report(findings, { argv }));
    if (findings.length) report(findings, { argv });
    if (stale.length) {
      console.error(`${stale.join(", ")} stale: run \`node ${SELF} ${wanted.join(" ")}\`.`);
      process.exit(1);
    }
    if (check) console.log(`contract parts up to date (${wanted.join(", ")})`);
  } catch (err) {
    if (!(err instanceof GenError)) throw err;
    console.error(`gen-contract-part: ${err.message}`);
    process.exit(1);
  }
}
