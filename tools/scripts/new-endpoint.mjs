#!/usr/bin/env node
// Scaffold one endpoint of a declared service (platform foundations F11, option B of 17 Nov).
//
//   node tools/scripts/new-endpoint.mjs <service-dir> <name> --kind action|query --method <M> --path </p>
//        --permission <key|member> [--audit <action>] [--idempotent] [--risk L0..L4]
//        [--key <resource.verb>] [--doc "<text>"] [--no-input] [--root <dir>] [--dry-run]
//
// Adds, through tools/scripts/lib/gen-service/write-format.mjs (the printer of the split format):
//   actions/<kebab>.action.ts  or  queries/<kebab>.query.ts   the declaration, with `meta: { risk }`
//   handlers/<kebab>.ts                                       the handler stub (answers `unimplemented`)
//   inputs/<kebab>.input.ts                                   an action whose request has fields (the path
//                                                             parameters): the zod input schema, named in
//                                                             `meta.input`, so the generated wrapper calls
//                                                             validateInput before `prepare` (F20)
//   <same folder>/<kebab>.<kind>.test.ts                      the test stub (todo cases)
// appends the name to `order` in service.declaration.ts when the service has one, then runs the generator for
// the service (api.ts is rewritten by it; this script never writes it). The folders follow the ones the service
// already uses. Everything is proved on a virtual folder first: a refusal writes nothing.
//
// <service-dir> is `academy/structure` or `services/academy/structure`; <name> is the endpoint's camelCase name
// (the Encore export, the wire name: it cannot change later). `--permission` is a key of permissions.ts or the
// word `member` (any member of the academy; the handler then checks the record). `--risk` defaults to the
// level of the permission in permission-risk.ts. An action is always idempotent in this format (`--idempotent`
// is accepted and implied; a query refuses it) and records an audit line: `--audit` names it, default the key.
//
// The input stub is `export const <name>Input = z.object({...})`, one string field per path parameter. When a shared
// form schema of @academorix/forms (packages/figentra/forms/src/schemas) is named after the key's resource
// (`branch.archive` and `branchSchema`) and is a plain `z.object(...)`, the stub extends it instead, so the form and
// the server refuse the same input. `--no-input` skips the file and `meta.input`. A query, and an action with no path
// parameter, get none (nothing to check yet: add `inputs/<kebab>.input.ts` and `meta.input` with the first field).
//
// Refuses a service that has no service.declaration.ts, or that still lists its endpoints inline, and says how
// to convert it. Prints, and does NOT edit: the hooks.config.json entry, the services/endpoints.json entry, and
// the error codes with their i18n keys (`error.code.<code>`).
import { existsSync } from "node:fs";
import { join, posix, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { generate, oxfmt } from "./gen-service.mjs";
import { toText } from "./lib/findings.mjs";
import { readServiceFrom } from "./lib/gen-service/read-service.mjs";
import {
  ACTION_KEY,
  DECLARATION_FILE,
  ENDPOINT_FILE_SUFFIX,
  HTTP_METHODS,
  WRITE_METHODS,
} from "./lib/gen-service/registry.mjs";
import {
  camel,
  kebab,
  layoutDir,
  lit,
  printEndpointFile,
  proposeKey,
} from "./lib/gen-service/write-format.mjs";
import {
  auditActionKeys,
  loadTs,
  normaliseServiceId,
  overlayIo,
  permissionKeys,
  pascal,
  readReference,
  riskTable,
  snake,
  toolsRoot,
  words,
  writeAll,
} from "./lib/scaffold.mjs";

export class ScaffoldError extends Error {}

export const RISKS = ["L0", "L1", "L2", "L3", "L4"];
/** Path parameters the session decides: a request never names its tenant or scope (AGENTS.md rule 1). */
const SESSION_PARAM = /^(tenant|scope)(id|path)?$/;
const AUDIT_ACTION = /^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)+$/;
const ENDPOINT_NAME = /^[a-z][A-Za-z0-9]*$/;

// ---- helpers ------------------------------------------------------------------------------------

/** How to bring a service without a declaration (or with an inline one) to the split format. */
export function conversionHelp(id, inline) {
  return inline
    ? [
        `services/${id} lists its endpoints inline in ${DECLARATION_FILE}; this script adds files in the split format.`,
        `Convert it first (the codemod proves the generated files stay byte-identical):`,
        `  node tools/scripts/codemods/declaration-to-actions.mjs ${id} --dry-run`,
        `  node tools/scripts/codemods/declaration-to-actions.mjs ${id} --write`,
      ].join("\n")
    : [
        `services/${id} has no ${DECLARATION_FILE}, so the generator does not know the service.`,
        `Convert it first:`,
        `  1. Write ${DECLARATION_FILE} beside encore.service.ts (defineService: name, summary, middlewares, database,`,
        `     idempotency, audit, erasure, handWritten for every endpoint still written by hand). The pattern is`,
        `     services/academy/structure/${DECLARATION_FILE}; docs/plans/encore-generator-study-2026-11.md explains each field.`,
        `  2. node tools/scripts/gen-service.mjs ${id}   (writes the stubs; --check proves they are the ones it would write)`,
        `  3. node tools/scripts/codemods/declaration-to-actions.mjs ${id} --write   (when endpoints are declared inline)`,
        `For a brand new service use node tools/scripts/new-service.mjs <group>/<name> instead.`,
      ].join("\n");
}

/** `:id` and `:slug` of a path, in order. */
export const pathParams = (path) => [...path.matchAll(/:([A-Za-z_]\w*)/g)].map((m) => m[1]);

/**
 * Where the new file goes: the folder (inside the service) the service already keeps endpoints of this kind
 * in, or the mirror of the other kind's folder, or `actions/` / `queries/`.
 */
export function endpointDir(kind, existingFiles) {
  const suffix = ENDPOINT_FILE_SUFFIX;
  const dirOf = (k) => {
    const f = [...existingFiles].find((p) => p.endsWith(suffix[k]));
    return f === undefined ? null : posix.dirname(f) === "." ? "" : posix.dirname(f);
  };
  const same = dirOf(kind);
  if (same !== null) return same;
  const other = dirOf(kind === "action" ? "query" : "action");
  if (other === null) return layoutDir(kind, "folders");
  if (other === "") return "";
  const mine = layoutDir(kind, "folders"); // "actions" | "queries"
  const theirs = layoutDir(kind === "action" ? "query" : "action", "folders");
  return other === theirs ? mine : other.replace(new RegExp(`${theirs}$`), mine);
}

/** The hooks use `<Pascal>` for a read and a write alike: `useCreateThing`. */
export const hookName = (name) => `use${pascal(name)}`;

/** Replace the `order` array of a service file with one that ends in `name`; null when there is no `order`. */
export function appendToOrder(ts, text, name) {
  const sf = ts.createSourceFile(DECLARATION_FILE, text, ts.ScriptTarget.Latest, true);
  let obj = null;
  for (const st of sf.statements)
    if (ts.isVariableStatement(st))
      for (const d of st.declarationList.declarations) {
        let n = d.initializer;
        while (n && (ts.isParenthesizedExpression(n) || ts.isAsExpression(n))) n = n.expression;
        if (
          ts.isIdentifier(d.name) &&
          d.name.text === "declaration" &&
          n &&
          ts.isCallExpression(n) &&
          ts.isObjectLiteralExpression(n.arguments[0])
        )
          obj = n.arguments[0];
      }
  if (!obj) throw new ScaffoldError(`${DECLARATION_FILE} has no defineService({...}) literal`);
  const prop = obj.properties.find(
    (p) =>
      ts.isPropertyAssignment(p) &&
      (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)) &&
      p.name.text === "order",
  );
  if (!prop) return null;
  const arr = prop.initializer;
  if (!ts.isArrayLiteralExpression(arr) || !arr.elements.every((e) => ts.isStringLiteralLike(e)))
    throw new ScaffoldError(`the \`order\` of ${DECLARATION_FILE} is not a list of strings`);
  if (/\/\/|\/\*/.test(text.slice(prop.getStart(sf), prop.end)))
    throw new ScaffoldError(
      `the \`order\` of ${DECLARATION_FILE} has a comment inside it; add "${name}" to the list by hand, then run again with the declaration file in place`,
    );
  const names = arr.elements.map((e) => e.text);
  const next = `order: ${lit([...names, name])}`;
  return text.slice(0, prop.getStart(sf)) + next + text.slice(prop.end);
}

/**
 * The shared form schema named after a resource, as its export name, or null: `<camel(resource)>Schema` in
 * `@academorix/forms/schemas`, written as a plain `z.object(...)` (a refined or transformed schema cannot be
 * extended). Read as text; nothing is run.
 */
export function sharedFormSchema(ts, root, resource) {
  const dir = "packages/figentra/forms/src/schemas";
  const index = readReference(root, `${dir}/index.ts`);
  if (index === null) return null;
  const want = `${camel(resource.replace(/_/g, "-"))}Schema`;
  for (const m of index.matchAll(/export \* from "\.\/([a-z0-9-]+)";/g)) {
    const text = readReference(root, `${dir}/${m[1]}.ts`);
    if (text === null) continue;
    const sf = ts.createSourceFile(`${m[1]}.ts`, text, ts.ScriptTarget.Latest, true);
    for (const st of sf.statements) {
      if (!ts.isVariableStatement(st)) continue;
      for (const d of st.declarationList.declarations) {
        const n = d.initializer;
        if (
          ts.isIdentifier(d.name) &&
          d.name.text === want &&
          n &&
          ts.isCallExpression(n) &&
          ts.isPropertyAccessExpression(n.expression) &&
          n.expression.expression.getText(sf) === "z" &&
          n.expression.name.text === "object"
        )
          return want;
      }
    }
  }
  return null;
}

// ---- the texts ----------------------------------------------------------------------------------

function handlerTs({ id, name, kind, method, path, doc, hdir, hasRequest, reqType }) {
  const ups = "../".repeat(id.split("/").length + hdir.split("/").length);
  const kit = `${ups}lib/kit/action`;
  const file = `${hdir}/${kebab(name)}.ts`;
  const param = hasRequest ? `_req: ${reqType}` : null;
  const ctxType = "ActionContext";
  const out = "{ ok: boolean }";
  const ret = kind === "action" ? `Promise<ActionResult<${out}>>` : `Promise<${out}>`;
  const types = kind === "action" ? "ActionContext, ActionResult" : "ActionContext";
  return `import { APIError } from "encore.dev/api";

import type { ${types} } from "${kit}";

/*
 * \`${method} ${path}\`: ${doc}
 *
 * A stub made by tools/scripts/new-endpoint.mjs: it answers \`unimplemented\` until it is written. ${
   kind === "action"
     ? "A write is\n * `(ctx, req) => { out, audit }`: the generated wrapper checks the permission, replays the idempotency\n * key, opens the tenant transaction and records the audit line the declaration names."
     : "A read is `(ctx, req) => out`: the generated wrapper checks the permission and opens the\n * tenant transaction."
 }
 * Change the input and output types in the declaration (the texts \`input\` and \`output\`), then here.
 */
export async function ${name}Handler(${[`_ctx: ${ctxType}`, param].filter(Boolean).join(", ")}): ${ret} {
  throw APIError.unimplemented(
    "${name} is not written yet: replace the stub in ${file} and the types in its declaration.",
  );
}
`;
}

/** The zod input schema stub of an action: one string field per path parameter, or the shared schema extended. */
function inputTs({ name, method, path, params, shared }) {
  const fields = params.map(
    (p) => `${p}: z.string().min(1, ${JSON.stringify(`Enter ${words(p).toLowerCase()}.`)})`,
  );
  const body = shared
    ? `${shared}.partial().extend({ ${fields.join(", ")} })`
    : `z.object({ ${fields.join(", ")} })`;
  return `import { z } from "zod";
${shared ? `\nimport { ${shared} } from "@academorix/forms/schemas";\n` : ""}
/*
 * The request of ${name} (\`${method} ${path}\`), a stub made by tools/scripts/new-endpoint.mjs.
 * The declaration names it in \`meta.input\`, so the generated wrapper checks the request with it (validateInput) after the
 * permission and before \`prepare\`: a refusal is \`invalid_argument\` with one field error per failing path.
 * ${
   shared
     ? `It extends the shared form schema ${shared}, with every field optional: narrow it with .pick() or .required()\n * to the fields this request carries.`
     : `Add a field here for each one the request type in the declaration gets (the form reads the same rules).`
 }
 * The idempotency key is a header: it is not part of this schema.
 */
export const ${name}Input = ${body};
`;
}

function testTs({ name, kind, method, path, permission, audit, input }) {
  const todos = [
    permission === "member"
      ? `a signed-in member of the academy gets an answer, and the record check in the handler refuses the rest`
      : `refuses a caller who lacks ${permission} (permission_denied with a message a person can act on)`,
    `tenant B cannot reach tenant A's records: a record of another academy is not_found, never permission_denied`,
    ...(kind === "action"
      ? [
          `replays the same Idempotency-Key without a second write`,
          `records the audit line ${audit.action} once, with no personal data in it`,
        ]
      : []),
    ...(input
      ? [
          `refuses a request the input schema refuses (invalid_argument, a message under the failing field)`,
        ]
      : []),
    `answers what its doc says`,
  ];
  return `/* oxlint-disable vitest/warn-todo -- a stub: each todo is replaced by a test before the endpoint ships. */
import { describe, it } from "vitest";

/*
 * Tests of ${name} (${method} ${path}), a stub made by tools/scripts/new-endpoint.mjs.
 * Replace each todo with a test that calls the endpoint through \`~encore/clients\` with an
 * explicit \`authData\` (lib/testing).
 */
describe("${name}", () => {
${todos.map((t) => `  it.todo(${JSON.stringify(t)});`).join("\n")}
});
`;
}

// ---- the endpoint -------------------------------------------------------------------------------

/**
 * Validate the request and build the change in memory, proved by the generator:
 * `{ files, generated, changedGenerated, notes, report }`. Throws a ScaffoldError (nothing is written here).
 */
export function buildEndpoint(opts) {
  const { root = toolsRoot, ts = loadTs() } = opts;
  const id = normaliseServiceId(opts.service);
  const { name, kind, method, path, permission } = opts;
  const need = (cond, message) => {
    if (!cond) throw new ScaffoldError(message);
  };
  need(
    id.split("/").length === 2 && !id.split("/").includes(""),
    `<service-dir> is <group>/<name> (got "${opts.service}")`,
  );
  const serviceDir = `services/${id}`;
  need(existsSync(join(root, serviceDir)), `${serviceDir} does not exist`);
  const declPath = `${serviceDir}/${DECLARATION_FILE}`;
  const baseIo = overlayIo(root);
  const declText = baseIo.read(declPath);
  if (declText === undefined) throw new ScaffoldError(conversionHelp(id, false));

  // the arguments
  need(
    typeof name === "string" && ENDPOINT_NAME.test(name),
    `<name> is the endpoint's camelCase name, for example "archiveThing" (got "${name}")`,
  );
  need(
    camel(kebab(name)) === name,
    `"${name}" does not round-trip through its file name ${kebab(name)} (an acronym: write "getIban", not "getIBAN")`,
  );
  need(kind === "action" || kind === "query", "--kind is action or query");
  need(
    typeof method === "string" && HTTP_METHODS.includes(method.toUpperCase()),
    `--method is one of ${HTTP_METHODS.join(", ")}`,
  );
  const verb = method.toUpperCase();
  need(
    kind === "action" ? WRITE_METHODS.includes(verb) : verb === "GET",
    kind === "action"
      ? `an action is a write: --method is ${WRITE_METHODS.join(", ")} (got ${verb})`
      : `a query is a read: --method is GET (got ${verb})`,
  );
  need(
    typeof path === "string" && path.startsWith("/") && !/\s/.test(path),
    `--path starts with "/" (got "${path}")`,
  );
  const params = pathParams(path);
  for (const p of params)
    need(
      !SESSION_PARAM.test(p.toLowerCase().replace(/[_-]/g, "")),
      `the path parameter :${p} names the tenant or scope; the session decides those (AGENTS.md rule 1), never the request`,
    );
  need(typeof permission === "string" && permission !== "", "--permission is a key or member");
  if (permission !== "member") {
    const keys = permissionKeys(root);
    need(keys !== null, `${"packages/figentra/iam/src/academorix/permissions.ts"} is not readable`);
    if (!keys.has(permission)) {
      const near = [...keys]
        .filter((k) => k.split(".")[0] === permission.split(".")[0])
        .slice(0, 8);
      throw new ScaffoldError(
        `"${permission}" is not a permission key in permissions.ts${near.length ? `; keys of that area: ${near.join(", ")}` : ""}. Add the key there first, or use member.`,
      );
    }
  }
  need(RISKS.includes(opts.risk ?? "L0"), `--risk is one of ${RISKS.join(", ")}`);
  need(
    kind === "action" || opts.idempotent !== true,
    "a query carries no idempotency key: --idempotent is for an action",
  );
  need(
    kind === "action" || !opts.audit,
    "a query records no audit line: --audit is for an action (a read of special-category data is audited by the service itself)",
  );
  if (opts.audit !== undefined)
    need(
      AUDIT_ACTION.test(opts.audit),
      `--audit is a dotted lower snake action like "thing.archived" (got "${opts.audit}")`,
    );

  // the service as it is: it must read and generate clean before we add to it
  const before = readServiceFrom(ts, {
    dir: serviceDir,
    legacy: true,
    read: (rel) => baseIo.read(`${serviceDir}/${rel}`),
    list: () => baseIo.list(serviceDir),
  });
  if (!before.value)
    throw new ScaffoldError(`${serviceDir} does not read:\n${toText(before.findings)}`);
  if (before.extras.format !== "split") throw new ScaffoldError(conversionHelp(id, true));
  const baseline = generate({ root, id, ts, io: baseIo });
  if (baseline.findings.length)
    throw new ScaffoldError(
      `${serviceDir} does not generate clean as it is; fix that first:\n${toText(baseline.findings)}`,
    );
  const names = new Set(before.value.endpoints.map((e) => e.name));
  const handWritten = new Set((before.value.handWritten?.endpoints ?? []).map((e) => e.export));
  need(
    !names.has(name) && !handWritten.has(name),
    `${id} already has an endpoint called ${name}; names are global to the service and part of the wire`,
  );

  // the key
  const key = opts.key ?? proposeKey(name, kind);
  need(ACTION_KEY.test(key), `the key "${key}" is <resource>.<verb> in snake_case (pass --key)`);
  const keys = before.extras.keys;
  const used = [...keys.entries()].find(([, k]) => k === key);
  need(!used, `the key ${key} is already used by ${used?.[0]}; pass --key <resource.verb>`);

  // risk
  const table = riskTable(root);
  let riskNote = null;
  let risk = opts.risk;
  if (risk === undefined) {
    if (permission !== "member" && table[permission]) risk = table[permission];
    else {
      risk = kind === "action" ? (permission === "member" ? "L1" : "L2") : "L0";
      riskNote =
        permission === "member"
          ? `risk defaulted to ${risk}: a member endpoint has no permission level; pass --risk when the handler touches more than the caller's own data`
          : `risk defaulted to ${risk}: ${permission} has no row in permission-risk.ts (add one, or pass --risk)`;
    }
  }

  // the files
  const dir = endpointDir(kind, before.extras.files.values());
  const parent = dir === "" ? "" : posix.dirname(dir) === "." ? "" : posix.dirname(dir);
  const hdir = parent === "" ? "handlers" : `${parent}/handlers`;
  const kebabName = kebab(name);
  const handlerRef = `./${hdir}/${kebabName}`;
  const idir = parent === "" ? "inputs" : `${parent}/inputs`;
  const inputPath = `${idir}/${kebabName}.input.ts`;
  const inputRef = { file: `./${idir}/${kebabName}.input`, export: `${name}Input` };
  const paramsType = params.length ? `{ ${params.map((p) => `${p}: string`).join("; ")} }` : null;
  const request = kind === "action" ? (paramsType ? `Idem & ${paramsType}` : "Idem") : paramsType;
  const doc = opts.doc ?? `${words(name)}.`;
  // F20: an action whose request has fields (the path parameters) gets a zod input schema, unless --no-input
  const withInput = kind === "action" && opts.input !== false && params.length > 0;
  const shared = withInput ? sharedFormSchema(ts, root, key.split(".")[0]) : null;
  const audit = kind === "action" ? { action: opts.audit ?? key } : null;
  const model = {
    kind,
    name,
    doc: `\`${verb} ${path}\` — ${doc}`,
    http: { method: verb, path, expose: true, auth: true },
    permission: permission === "member" ? "member" : { key: permission, scope: null },
    ...(kind === "action"
      ? {
          idempotency: {
            op: `${name}${params.map((p) => `:{req.${p}}`).join("")}`,
          },
          audit,
        }
      : {}),
    request,
    response: "{ ok: boolean }",
    typeImports: [],
    handler: { file: handlerRef, export: `${name}Handler` },
    meta: withInput ? { risk, input: inputRef } : { risk },
  };
  const printed = printEndpointFile(model, { serviceId: id, dir, key, format: oxfmt });
  const handlerPath = `${hdir}/${kebabName}.ts`;
  const handlerText = oxfmt(
    `${serviceDir}/${handlerPath}`,
    handlerTs({
      id,
      name,
      kind,
      method: verb,
      path,
      doc,
      hdir,
      hasRequest: request !== null,
      reqType: paramsType ?? "unknown",
    }),
  );
  const testPath = printed.path.replace(/\.ts$/, ".test.ts");
  const testText = oxfmt(
    `${serviceDir}/${testPath}`,
    testTs({ name, kind, method: verb, path, permission, audit, input: withInput }),
  );
  const authored = [
    { path: printed.path, text: printed.text },
    { path: handlerPath, text: handlerText },
    { path: testPath, text: testText },
  ];
  if (withInput)
    authored.push({
      path: inputPath,
      text: oxfmt(
        `${serviceDir}/${inputPath}`,
        inputTs({ name, method: verb, path, params, shared }),
      ),
    });
  const overlay = new Map(authored.map((f) => [`${serviceDir}/${f.path}`, f.text]));
  const nextDecl = appendToOrder(ts, declText, name);
  if (nextDecl !== null) overlay.set(declPath, oxfmt(declPath, nextDecl));

  const g = generate({ root, id, ts, io: overlayIo(root, overlay) });
  if (g.findings.length)
    throw new ScaffoldError(
      `the generator refused the new endpoint; nothing was written:\n${toText(g.findings)}`,
    );

  const files = authored.map((f) => ({ path: `${serviceDir}/${f.path}`, text: f.text }));
  if (nextDecl !== null) files.push({ path: declPath, text: overlay.get(declPath) });
  const generated = new Set();
  const changedGenerated = [];
  for (const f of g.files) {
    const p = `${serviceDir}/${f.name}`;
    generated.add(p);
    if (baseIo.read(p) !== f.text) {
      files.push({ path: p, text: f.text });
      changedGenerated.push(f.name);
    }
  }

  // what the person does by hand, printed
  const leaf = id.split("/")[1];
  const snakeService = snake(leaf);
  const resource = key.split(".")[0];
  const codes = [
    `${snakeService}_${snake(resource)}_not_found`,
    ...(kind === "action"
      ? [
          `${snakeService}_${snake(name)}_invalid_input`,
          `${snakeService}_${snake(name)}_not_allowed_now`,
        ]
      : []),
  ];
  const notes = [];
  if (riskNote) notes.push(riskNote);
  if (withInput)
    notes.push(
      `input schema written to ${inputPath}${shared ? ` (extends ${shared} of @academorix/forms)` : ""}: keep it in step with the request type in the declaration; the form can import it the same way`,
    );
  else if (kind === "action" && opts.input !== false)
    notes.push(
      `no input schema: the request has no path parameter, so no field to check yet; when it gets fields, add inputs/${kebabName}.input.ts and meta.input (export ${name}Input)`,
    );
  if (kind === "action" && opts.audit === undefined)
    notes.push(`audit action defaulted to the key: ${key}`);
  if (kind === "action") {
    const known = auditActionKeys(root);
    if (known !== null && !known.has(audit.action))
      notes.push(
        `the audit action "${audit.action}" is not in packages/figentra/audit/src/actions.ts: add it (label, area, target, verb, retention) before the handler records a line`,
      );
  }
  const registryEntry = {
    expose: true,
    auth: true,
    method: verb,
    path,
    resource,
    ...(kind === "action" ? { invalidates: [resource], idempotent: true } : {}),
  };
  const report = {
    hooks: {
      file: "packages/academorix/api/hooks.config.json",
      path: `domains.<the domain that owns "${resource}">.endpoints`,
      entry: { [`${leaf}.${name}`]: { hooks: [{ name: hookName(name), call: name }] } },
    },
    registry: { file: "services/endpoints.json", entry: { [`${leaf}.${name}`]: registryEntry } },
    errorCodes: codes,
    i18nKeys: codes.map((c) => `error.code.${c}`),
  };
  return { id, name, key, files, generated, changedGenerated, notes, report, hash: g.hash };
}

/** The printed hand-off: what this script does not edit. */
export function renderReport(r) {
  const json = (v) => JSON.stringify(v, null, 2);
  return [
    `add to ${r.report.hooks.file}, ${r.report.hooks.path}:`,
    json(r.report.hooks.entry),
    `add to ${r.report.registry.file}:`,
    json(r.report.registry.entry),
    "error codes a handler may throw (add them to packages/academorix/domain/src/error-codes-*.ts when it throws them, and the keys to the i18n catalogue in every locale):",
    ...r.report.errorCodes.map((c) => `  ${c}  ->  error.code.${c}`),
    "then: node tools/scripts/api-inventory.mjs; pnpm api:catalogue; node tools/scripts/hooks-generator.mjs packages/academorix/api/hooks.config.json",
  ].join("\n");
}

// ---- command line -------------------------------------------------------------------------------

const VALUED = new Set([
  "--kind",
  "--method",
  "--path",
  "--permission",
  "--audit",
  "--risk",
  "--key",
  "--doc",
  "--root",
]);

function main(argv) {
  const flag = (n) => argv.includes(n);
  const value = (n) => {
    const i = argv.indexOf(n);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const positional = argv.filter((a, i) => !a.startsWith("--") && !VALUED.has(argv[i - 1]));
  if (positional.length !== 2) {
    console.error(
      "usage: new-endpoint.mjs <service-dir> <name> --kind action|query --method <M> --path </p> --permission <key|member> [--audit <action>] [--idempotent] [--risk L0..L4] [--key <resource.verb>] [--doc <text>] [--no-input] [--root <dir>] [--dry-run]",
    );
    return 2;
  }
  const root = value("--root") ? resolve(value("--root")) : toolsRoot;
  try {
    const built = buildEndpoint({
      root,
      service: positional[0],
      name: positional[1],
      kind: value("--kind"),
      method: value("--method"),
      path: value("--path"),
      permission: value("--permission"),
      audit: value("--audit"),
      idempotent: flag("--idempotent") ? true : undefined,
      risk: value("--risk"),
      key: value("--key"),
      doc: value("--doc"),
      input: flag("--no-input") ? false : undefined,
    });
    const dry = flag("--dry-run");
    if (!dry) writeAll(root, built.files);
    console.log(
      `new-endpoint: ${dry ? "would write" : "wrote"} ${built.files.length} files for ${built.id}.${built.name} (key ${built.key}, declaration sha256 ${built.hash})`,
    );
    for (const f of built.files)
      console.log(`  ${f.path}${built.generated.has(f.path) ? "  (generated)" : ""}`);
    for (const n of built.notes) console.log(`note: ${n}`);
    console.log(renderReport(built));
    return 0;
  } catch (e) {
    if (!(e instanceof ScaffoldError)) throw e;
    console.error(`new-endpoint: ${e.message}`);
    return 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  process.exit(main(process.argv.slice(2)));
