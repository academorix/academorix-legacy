// The templates: one function per generated file. Each returns the text without its header; the
// caller adds the two header lines and runs the repository's formatter, so the files are what the
// pre-commit hook would leave. Nothing here reads the clock or a random value.
import { emittedMeta } from "./declaration.function.mjs";
import { ENTITIES_PATH, fixedHandFiles, places, ref, specifierFor } from "./layout.function.mjs";
import {
  DEFAULT_TOPIC_FILE,
  FILES,
  IMPERSONATION_TOKEN,
  MIDDLEWARES,
  OP_PLACEHOLDER,
  SCOPE_ANY_GRANTED,
  WORKFLOW_ENGINE,
  WORKFLOW_EXPORTS,
  servicesPrefix,
  workflowNames,
} from "./registry.function.mjs";
import { supersedesOf } from "./topic-versions.function.mjs";
import { workflowOptions } from "./workflows.function.mjs";

const q = (s) => JSON.stringify(s);
const WIDTH = 100;

// ---- imports --------------------------------------------------------------------------------

/**
 * A set of imports: `add(module, name, { type })`; `render()` groups packages, the `#lib` alias, `../`, then `./`.
 * A module that starts with a dot is a reference relative to the SERVICE folder (`./src/database/orm`, or
 * `../../platform/audit/src/infra/topics`); `from` is the path of the file being written, and render writes each
 * reference as the specifier that file needs (`services/platform/service-kit` as `#lib/…`).
 */
export function imports({ id = null, from = null } = {}) {
  const mods = new Map();
  const add = (module, name, { type = false } = {}) => {
    if (!mods.has(module)) mods.set(module, { values: new Set(), types: new Set() });
    const m = mods.get(module);
    if (type) {
      if (!m.values.has(name)) m.types.add(name);
    } else {
      m.types.delete(name);
      m.values.add(name);
    }
  };
  const sort = (set) => [...set].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const line = (module, { values, types }) => {
    const names = [...sort(values), ...sort(types).map((t) => (values.size ? `type ${t}` : t))];
    return `import ${values.size ? "" : "type "}{ ${names.join(", ")} } from ${q(module)};`;
  };
  const render = () => {
    const groups = [[], [], [], []];
    const written = new Map(); // specifier -> { values, types }: two references that become one specifier share a line
    for (const module of mods.keys()) {
      const spec = id === null ? module : specifierFor(id, from, module);
      if (!written.has(spec)) written.set(spec, { values: new Set(), types: new Set() });
      const into = written.get(spec);
      const m = mods.get(module);
      for (const v of m.values) {
        into.types.delete(v);
        into.values.add(v);
      }
      for (const t of m.types) if (!into.values.has(t)) into.types.add(t);
    }
    for (const spec of sort(new Set(written.keys()))) {
      const g = spec.startsWith("./")
        ? 3
        : spec.startsWith("../")
          ? 2
          : spec.startsWith("#")
            ? 1
            : 0;
      groups[g].push(line(spec, written.get(spec)));
    }
    return groups
      .filter((g) => g.length)
      .map((g) => g.join("\n"))
      .join("\n\n");
  };
  return { add, render };
}

// ---- comments -------------------------------------------------------------------------------

function commentLines(text) {
  return text
    .split("\n")
    .map((l) => (l === "" ? " *" : ` * ${l}`))
    .join("\n");
}
// One line (`/** x */`) when the text has no line break and fits, else the block form.
export function docComment(text) {
  const one = `/** ${text} */`;
  return !text.includes("\n") && one.length <= WIDTH ? one : `/**\n${commentLines(text)}\n */`;
}
const blockComment = (text) => `/*\n${commentLines(text)}\n */`;

const capitalise = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const join = (...parts) => parts.filter((p) => p !== null && p !== "").join("\n\n") + "\n";

// ---- the small files ------------------------------------------------------------------------

export function encoreService(d, id) {
  const home = places(id);
  const lib = `${servicesPrefix(id)}lib/`;
  const im = imports({ id, from: home.service });
  im.add("encore.dev/service", "Service");
  // The self-host boot assertion (ACA-3982 r2): every service refuses to start when the self-host marker and the
  // Encore environment name disagree, at module load before the Service is declared (service-kit selfhost-boot.ts).
  im.add(`${lib}selfhost-boot`, "assertSelfhostBoot");
  const boot = `assertSelfhostBoot(${q(d.name)});`;
  const names = [];
  for (const token of d.middlewares) {
    const m = MIDDLEWARES[token];
    const local = m.local === undefined ? null : fixedHandFiles(id).noStore;
    im.add(local ?? `${lib}${m.lib}`, m.import);
    if (m.needs) im.add(ref(home.supportRecorder), m.needs.import);
    names.push(token === IMPERSONATION_TOKEN ? "impersonationGuard(supportRecorder)" : m.import);
  }
  // `edgeProof`: the block 13 services share byte for byte. The secret is declared by hand in src/infra/secrets.ts
  // with the service's other secrets (validateFolder refuses a service without it); this file registers it. It names
  // the secret, never a value: the value is set by a human and read only through `readAppSecret`.
  let edge = null;
  if (d.edgeProof) {
    im.add(`${lib}rate-limit`, "registerEdgeProof");
    im.add(`${lib}secrets`, "readAppSecret");
    im.add(fixedHandFiles(id).secrets, "edgeWorkerSharedSecret");
    edge = `registerEdgeProof(() => readAppSecret(edgeWorkerSharedSecret));`;
  }
  return join(
    im.render(),
    boot,
    edge,
    `/**\n${commentLines(d.summary)}\n */\nexport default new Service(${q(d.name)}, {\n  middlewares: [\n${names.map((n) => `    ${n},`).join("\n")}\n  ],\n});`,
  );
}

/**
 * src/database/database.ts: the database is declared where its migrations are (Encore reads a migrations path as a
 * folder at or below the declaring file, so the path is `./migrations`).
 */
export function db(d) {
  const name = d.database.name;
  return join(
    `import { SQLDatabase } from "encore.dev/storage/sqldb";`,
    `/**\n * ${capitalise(name)}'s own Postgres database (Encore provisions one per service).\n * Migrations are plain SQL in ./migrations/.\n */\nexport const db = new SQLDatabase(${q(name)}, { migrations: ${q(d.database.migrations)} });`,
  );
}

/** src/infra/database.ts: the resource file the rest of the service imports; it re-exports the declaration. */
export function infraDatabase() {
  return join(
    `// Encore reads a migrations path as a folder at or below the declaring file, so the database is declared in\n// ../database/database.ts, beside its migrations; this file is the resource file the rest of the service imports.`,
    `export { db } from "../database/database";`,
  );
}

export function orm(d, id) {
  const home = places(id);
  const im = imports({ id, from: home.orm });
  im.add("@academorix/db", "serviceOrm");
  im.add(ref(home.infraDb), "db");
  for (const e of d.database.entities) im.add(ref(ENTITIES_PATH), e);
  return join(
    im.render(),
    `export const getOrm = serviceOrm({\n  connectionString: () => db.connectionString,\n  entities: [${d.database.entities.join(", ")}],\n});`,
  );
}

export function cache(d, id) {
  const lib = `${servicesPrefix(id)}lib/`;
  const im = imports({ id, from: places(id).cache });
  im.add("encore.dev/storage/cache", "StructKeyspace");
  im.add("encore.dev/storage/cache", "expireInHours");
  im.add(`${lib}cache-cluster`, "cluster");
  im.add(`${lib}idempotency`, "IdempotencyKey", { type: true });
  im.add(`${lib}idempotency`, "IdempotencyRecord", { type: true });
  const hours = d.idempotency.hours;
  return join(
    im.render(),
    `/**\n * Idempotency keyspace for ${d.name} writes (${hours}h deduplication per tenant).\n */\nexport const idempotencyStore = new StructKeyspace<IdempotencyKey, IdempotencyRecord>(cluster, {\n  keyPattern: ${q(`${d.name}/idem/:tenant/:op/:key`)},\n  defaultExpiry: expireInHours(${hours}),\n});`,
  );
}

export function auditPublish(d, id) {
  const events =
    id === "platform/audit"
      ? ref(places(id).topics)
      : `${servicesPrefix(id)}platform/audit/src/infra/topics`;
  const im = imports({ id, from: places(id).audit });
  im.add(events, "auditRecorded");
  im.add(`${servicesPrefix(id)}lib/kit/audit`, "makeAuditRecorders");
  // the actor's name is fetched per write from identity (AuthData carries ids only, ACA-2952)
  im.add("~encore/clients", "identity");
  return join(
    im.render(),
    `const recorders = makeAuditRecorders((m) => auditRecorded.publish(m), (req) => identity.callerNames(req));`,
    d.audit.recorders.map((r) => `export const ${r} = recorders.${r};`).join("\n"),
  );
}

/**
 * The 15-line file that 30 services share, byte for byte (the header is added by the caller). The
 * `apiKey` line reports a served API-key request to the key's request log (ACA-949): method, route
 * template, status and time taken only; support reads the key's id from the caller, never its value.
 */
export function supportRecorder() {
  return `import { support } from "~encore/clients";

import type { ImpersonationRecorder } from "#lib/impersonation";

/**
 * Records every request this service serves inside an Impersonation Session (spec 046) through
 * the Support Service — mounted by \`impersonationGuard\` in encore.service.ts. Lives in this
 * service's own file so Encore attributes the calls to this service (see lib/impersonation.ts).
 */
export const supportRecorder: ImpersonationRecorder = {
  begin: (route) => support.beginImpersonatedRequest(route),
  end: (req) => support.endImpersonatedRequest(req),
  // ACA-949: requests an academy API key made here, for the key's request log.
  apiKey: (r) => support.recordApiKeyRequest(r),
};
`;
}

export function erasure(d, id) {
  const prefix = servicesPrefix(id);
  const home = places(id);
  const im = imports({ id, from: home.erasure });
  im.add("encore.dev/pubsub", "Subscription");
  im.add(`${prefix}lib/tenant-erasure`, "handleTenantErasure");
  im.add(`${prefix}lib/tenant-erasure`, "TenantErasureResult", { type: true });
  const tenancyTopics = `${prefix}platform/tenancy/src/infra/topics`;
  im.add(tenancyTopics, "tenantErasureHandled");
  im.add(tenancyTopics, "tenantErasureRequested");
  im.add(tenancyTopics, "TenantErasureRequestedV1", { type: true });
  im.add(ref(home.orm), "getOrm");
  return join(
    im.render(),
    `${blockComment(d.erasure.summary)}
export async function onTenantErasure(
  msg: TenantErasureRequestedV1,
): Promise<TenantErasureResult | null> {
  return handleTenantErasure(
    (m) => tenantErasureHandled.publish(m),
    ${q(d.erasure.name ?? d.name)},
    await getOrm(),
    msg,
  );
}`,
    `export const _tenantErasure = new Subscription(tenantErasureRequested, ${q(`${d.erasure.name ?? d.name}-tenant-erasure`)}, {
  handler: onTenantErasure,
});`,
  );
}

// ---- api.ts ---------------------------------------------------------------------------------

export function api(d, id) {
  const lib = `${servicesPrefix(id)}lib/`;
  const home = places(id);
  const hand = fixedHandFiles(id);
  const im = imports({ id, from: home.api });
  im.add("encore.dev/api", "api");
  im.add(`${lib}errors`, "guard");
  if (d.endpoints.some((e) => !noCaller(e))) im.add(`${lib}authz`, "tenantCaller");
  // a service whose every read is `db: false` and that has no write opens no transaction at all; an
  // endpoint with no caller opens `withGlobal` (no tenant is set), the others `withTenant` unless global
  if (d.endpoints.some((e) => usesDb(e) && !noCaller(e)))
    im.add("@academorix/db", isGlobal(d) ? "withGlobal" : "withTenant");
  if (d.endpoints.some((e) => usesDb(e) && noCaller(e))) im.add("@academorix/db", "withGlobal");
  if (d.endpoints.some(usesDb)) im.add(ref(home.orm), "getOrm");
  if (d.gate) im.add(d.gate.file, d.gate.export);
  if (d.endpoints.some((e) => anyGranted(e) || orKeys(e).length)) {
    im.add(`${lib}authz`, "can");
    im.add(`${lib}errors`, "coded");
  }
  const texts = d.endpoints.flatMap((e) => [e.request ?? "", e.response]);
  const idemAlias = texts.some((t) => /\bIdem\b/.test(t));
  if (idemAlias || texts.some((t) => /\bHeader\b/.test(t)))
    im.add("encore.dev/api", "Header", { type: true });
  if (texts.some((t) => /\bQuery\b/.test(t))) im.add("encore.dev/api", "Query", { type: true });
  if (d.endpoints.some((e) => hasPermissionKey(e) && !anyGranted(e) && !orKeys(e).length))
    im.add(`${lib}authz`, "requirePermission");
  // a write with no key (`idempotency: null`) needs no replay, no keyspace
  if (d.endpoints.some((e) => e.kind === "action" && e.idempotency !== null)) {
    im.add(`${lib}idempotency`, "idempotent");
    im.add(`${lib}idempotency`, "idempotencyActor");
    im.add(ref(home.cache), "idempotencyStore");
  }
  // a write that records no audit line (`audit: null`) needs no recorder
  if (d.endpoints.some((e) => e.kind === "action" && e.audit !== null))
    im.add(ref(home.audit), "recordAudit");
  for (const e of d.endpoints) {
    im.add(e.handler.file, e.handler.export);
    if (e.prepare) im.add(e.prepare.file, e.prepare.export);
    if (e.finish) im.add(e.finish.file, e.finish.export);
    if (e.before) im.add(e.before.file, e.before.export);
    if (e.afterCommit) im.add(e.afterCommit.file, e.afterCommit.export);
    const scope = scopeOf(e);
    if (scope) im.add(scope.file, scope.export);
    // `meta`: only what asks writes an import (`app`, `input`, and on a write `live`)
    const meta = emittedMeta(e);
    // `meta.module`: the service's own module gate (`./gate.ts`, makeModuleGate)
    if (meta?.module) im.add(hand.gate, "gate");
    if (meta?.app) {
      im.add(`${lib}app-gate`, "assertApp");
      im.add("~encore/clients", "tenancy");
    }
    if (meta?.input) {
      im.add(`${lib}kit/validate-input`, "validateInput");
      im.add(meta.input.file, meta.input.export);
    }
    if (meta?.live) {
      im.add(`${lib}realtime/changes`, "announce");
      im.add(`${lib}realtime/changes`, "recordChange");
      im.add(
        id === "platform/live"
          ? ref(home.topics)
          : `${servicesPrefix(id)}platform/live/src/infra/topics`,
        "recordChanged",
      );
    }
    for (const t of e.typeImports) for (const n of t.names) im.add(t.from, n, { type: true });
  }
  const alias = idemAlias ? `type Idem = { idempotencyKey: Header<"Idempotency-Key"> };` : null;
  return join(im.render(), alias, ...d.endpoints.map((e) => endpoint(e, d)));
}

/** `database.access: "global"`: no tenant is set; the wrapper opens `withGlobal(orm, ...)`. */
const isGlobal = (d) => d.database?.access === "global";
/** `permission.scope: "anyGranted"`: the permission is held on any granted path, own stable code. */
const anyGranted = (e) => hasPermissionKey(e) && e.permission.scope === SCOPE_ANY_GRANTED;
/** `permission: "none"`: no caller at all (an internal endpoint or a cron target, `expose: false`, no session). */
const noCaller = (e) => e.permission === "none";
/** A permission with a key (not the literals "member" and "none"). */
const hasPermissionKey = (e) => typeof e.permission === "object" && e.permission !== null;
/** The service's own code for it: `<service>_missing_permission_<key>`, dots and dashes as `_`. */
const anyGrantedCode = (d, key) =>
  `${d.name.replace(/-/g, "_")}_missing_permission_${key.replace(/\./g, "_")}`;

/** `db: false` (a read): the handler opens no transaction, the wrapper no `getOrm()` / `withTenant`. */
const usesDb = (e) => e.db !== false;
/** `permission.or`: the other keys that are enough besides `permission.key` (a read open to two roles). */
const orKeys = (e) => (hasPermissionKey(e) ? (e.permission.or ?? []) : []);

/** The scope helper of an endpoint's permission (`{ from }`), or null (scope null, or "member"). */
const scopeOf = (e) => (hasPermissionKey(e) ? (e.permission.scope?.from ?? null) : null);

/** `revoke:{req.id}` -> the template literal `revoke:${req.id}`; a plain op stays a string literal. */
const opExpr = (op) => (op.includes("{") ? `\`${op.replace(OP_PLACEHOLDER, "${$1}")}\`` : q(op));

function endpoint(e, d) {
  // `http.tags`: written after the path, as declared (lib/read-only.ts reads them); then
  // `sensitive: true` (Encore keeps the request, its headers and the response out of traces).
  // Sensitive by default (ACA-2952 trace leak lane 1): an exposed endpoint is always `auth: true`, so
  // it receives the Authorization header or the session cookie, and is always sensitive; an internal
  // one only when the declaration says `http.sensitive`.
  const tags = e.http.tags === undefined ? "" : `, tags: [${e.http.tags.map(q).join(", ")}]`;
  const sensitive = e.http.sensitive === true || e.http.expose !== false ? ", sensitive: true" : "";
  // an internal endpoint or a cron target (`expose: false`) writes `auth` only when the declaration does
  const exposure =
    e.http.expose === false
      ? `expose: false${e.http.auth === undefined ? "" : `, auth: ${e.http.auth === true}`}`
      : "expose: true, auth: true";
  const options = `{ ${exposure}, method: ${q(e.http.method)}, path: ${q(e.http.path)}${tags}${sensitive} }`;
  const param = e.request === null ? "" : `req: ${e.request}`;
  const reqArg = e.request === null ? "" : ", req";
  const lines = [];
  // the gate answers before the session is read (a switched-off service says so to everyone)
  if (d.gate) lines.push(`${d.gate.export}();`);
  if (noCaller(e)) {
    // no session, no tenant, no permission, no key, no audit (the declaration refuses all of them): the
    // handler gets `{ em }` from one global transaction, or `{}` when it opens no transaction (`db: false`)
    if (e.db === false)
      lines.push(`return ${e.handler.export}({}${e.request === null ? "" : ", req"});`);
    else
      lines.push(
        `const orm = await getOrm();`,
        `return withGlobal(orm, (em) => ${e.handler.export}({ em }${e.request === null ? "" : ", req"}));`,
      );
    return endpointText(e, options, param, lines);
  }
  lines.push(`const a = tenantCaller();`);
  // `meta.module` (ACA-2583): a module switched off for the caller's academy refuses with
  // `module_off` first, before the input check, the permission, `prepare` or any read
  const gated = emittedMeta(e)?.module;
  if (gated) lines.push(`await gate.requireModule(${q(gated)}, a.tenantID);`);
  const scope = scopeOf(e);
  const preparedFirst = e.prepare?.phase === "beforePermission";
  // `prepare.caller`: the function takes the AuthData first (`prepare(a, req)`, `prepare(a)` with no
  // request); `prepare.async`: the wrapper awaits it. Both run before the connection is used.
  const prepareCall = e.prepare
    ? `${e.prepare.async ? "await " : ""}${e.prepare.export}(${[e.prepare.caller ? "a" : null, e.request === null ? null : "req"].filter(Boolean).join(", ")})`
    : null;
  if (e.prepare && preparedFirst) lines.push(`const prepared = ${prepareCall};`);
  if (scope) lines.push(`const scope = ${scope.export}(a);`);
  const or = orKeys(e);
  if (anyGranted(e))
    lines.push(
      `if (!a.grantedPaths.some((p) => can(a, ${q(e.permission.key)}, p))) throw coded.permissionDenied(${q(anyGrantedCode(d, e.permission.key))}, ${q(`missing permission ${e.permission.key}`)});`,
    );
  else if (or.length)
    // either key is enough; the refusal names the FIRST key, with the service's own stable code
    lines.push(
      `if (${[e.permission.key, ...or].map((k) => `!can(a, ${q(k)}, null)`).join(" && ")}) throw coded.permissionDenied(${q(anyGrantedCode(d, e.permission.key))}, ${q(`missing permission ${e.permission.key}`)});`,
    );
  else if (hasPermissionKey(e))
    lines.push(`requirePermission(a, ${q(e.permission.key)}, ${scope ? "scope" : "null"});`);
  // the handler's extra arguments, in this order, each only when declared: prepare, then before
  const extra = `${e.prepare ? ", prepared" : ""}${e.before ? ", early" : ""}`;
  // `meta`, only when it asks: the app gate, then the input check, both after the permission and
  // before `prepare` and the replay. The plan is read through the service's own `tenancy` client.
  const meta = emittedMeta(e);
  if (meta?.app) lines.push(`await assertApp(${q(meta.app)}, () => tenancy.academyPlan());`);
  if (meta?.input) lines.push(`validateInput(${meta.input.export}, req);`);
  if (e.prepare && !preparedFirst) lines.push(`const prepared = ${prepareCall};`);
  const tx = (call) =>
    isGlobal(d) ? `withGlobal(orm, (em) => ${call})` : `withTenant(orm, a, (em) => ${call})`;
  // `finish(out)`, plus the AuthData and the request after it when declared
  const fin = (arg) =>
    `${e.finish.export}(${[arg, e.finish.caller ? "a" : null, e.finish.request ? "req" : null].filter(Boolean).join(", ")})`;
  if (e.kind === "query") {
    if (e.db === false)
      // a read that never used the database: no connection, no transaction
      lines.push(`return ${e.handler.export}({ a }${reqArg}${extra});`);
    else if (e.finish)
      // the transaction closes first; `finish` runs after it, outside it
      lines.push(
        `const orm = await getOrm();`,
        `const out = await ${tx(`${e.handler.export}({ a, em }${reqArg}${extra})`)};`,
        `return ${fin("out")};`,
      );
    else
      lines.push(
        `const orm = await getOrm();`,
        `return ${tx(`${e.handler.export}({ a, em }${reqArg}${extra})`)};`,
      );
  } else if (e.idempotency === null) {
    // a write with no key and no audit line: no replay, one tenant transaction around the handler, which
    // answers the response itself (`finish`, when declared, runs after the transaction closed)
    const call = `${e.handler.export}({ a, em }${reqArg}${extra})`;
    lines.push(`const orm = await getOrm();`);
    if (e.finish) lines.push(`const out = await ${tx(call)};`, `return ${fin("out")};`);
    else lines.push(`return ${tx(call)};`);
  } else {
    const noDb = e.db === false;
    // `db: false` (a write that opens no transaction): `handler({ a }, req, ...)`, no `getOrm()`, no
    // `withTenant`, and nothing for the wrapper to audit (`audit: null`)
    const call = `${e.handler.export}({ a${noDb ? "" : ", em"} }, req${extra})`;
    const exec = (c) => (noDb ? c : tx(c));
    // `before`: an async step inside the replay, ahead of the database (a call to another service)
    const steps = e.before
      ? [
          `const early = await ${e.before.export}(a, req);`,
          ...(noDb ? [] : [`const orm = await getOrm();`]),
        ]
      : noDb
        ? []
        : [`const orm = await getOrm();`];
    // `audit: null`: the handler answers the response itself; otherwise it answers `{ out, audit }`
    // and the wrapper records the declared action once the transaction has committed.
    if (e.audit === null) {
      if (e.finish) steps.push(`const out = await ${exec(call)};`, `return ${fin("out")};`);
      else steps.push(`return ${exec(call)};`);
    } else
      steps.push(
        `const done = await ${tx(call)};`,
        // `afterCommit`: between the commit and the audit line, as such writes do today
        ...(e.afterCommit ? [`await ${e.afterCommit.export}(a, req, done.out);`] : []),
        `if (done.audit)
      await recordAudit(a, a.tenantID, {
        action: ${q(e.audit.action)},
        ...done.audit,
        idempotencyKey: req.idempotencyKey,
      });`,
        // `meta.live`: one record-changed notice per entry the handler listed, after the audit line
        ...(meta?.live
          ? [
              `for (const c of done.live ?? []) await announce(recordChanged.publish(recordChange(a.tenantID, c.scopePath, ${q(meta.live.resource)}, c.id, c.op)));`,
            ]
          : []),
        `return ${e.finish ? fin("done.out") : "done.out"};`,
      );
    lines.push(`return idempotent(
  idempotencyStore,
  { tenant: a.tenantID, actor: idempotencyActor(a), op: ${opExpr(e.idempotency.op)}, key: req.idempotencyKey },
  async () => {
    ${steps.join("\n    ")}
  },
);`);
  }
  return endpointText(e, options, param, lines);
}

/** The exported `api()` of an endpoint: its doc, the options, the guard around the body lines. */
function endpointText(e, options, param, lines) {
  const body = lines.join("\n");
  return `${e.doc === null ? "" : `${docComment(e.doc)}\n`}export const ${e.name} = api(
  ${options},
  async (${param}): Promise<${e.response}> =>
    guard(async () => {
${body}
    }),
);`;
}

// ---- topics, extra subscriptions, cron jobs (not used by structure; tested on a fixture) -----

/** The file (src/infra/topics.ts, or its `file`) each generated topic is written to, as `Map(path inside the service -> topics)`. */
export function topicFiles(d, id) {
  const out = new Map();
  const first = places(id).topics;
  for (const t of d.generated?.topics ?? []) {
    const path = `${(t.file ?? DEFAULT_TOPIC_FILE).slice(2)}.ts`;
    if (!out.has(path)) out.set(path, []);
    out.get(path).push(t);
  }
  // src/infra/topics.ts first (as before), the named files in the order they first appear
  const head = out.has(first) ? [[first, out.get(first)]] : [];
  return new Map([...head, ...[...out].filter(([path]) => path !== first)]);
}

export function topics(d, list = d.generated.topics, id = null, from = null) {
  const im = imports({ id, from });
  im.add("encore.dev/pubsub", "Topic");
  const decls = list.map((t) => {
    for (const ti of t.typeImports ?? [])
      for (const n of ti.names) im.add(ti.from, n, { type: true });
    return `${topicTag(t)}export const ${t.export} = new Topic<${t.payload}>(${q(t.name)}, {\n  deliveryGuarantee: ${q(t.delivery ?? "at-least-once")},\n});`;
  });
  return join(im.render(), ...decls);
}

/**
 * The JSDoc tag event-versions.mjs reads above a topic (G22): `@internal-job` for an internal job topic,
 * `@supersedes <name> [removed]` for a version 2 or later; nothing otherwise, so a v1 topic is written as before.
 */
function topicTag(t) {
  if (t.internalJob === true)
    return "/** @internal-job — only this service publishes and subscribes. */\n";
  const s = supersedesOf(t);
  return s ? `/** @supersedes ${s.name}${s.removed ? " removed" : ""} */\n` : "";
}

/**
 * `workflow-triggers.ts` (`workflows: true`, G23): the durable workflow engine's two triggers, as the
 * hand-written tenancy and notifications services write them. The engine is `workflows()` in ./workflows.
 */
export function workflowTriggers(d, id) {
  const w = workflowOptions(d.workflows);
  const engineFile = fixedHandFiles(id).workflows;
  const n = workflowNames(d.name);
  const X = WORKFLOW_EXPORTS;
  const engine = WORKFLOW_ENGINE.export;
  const width = Math.max(n.topic.length, n.cron.length);
  const im = imports({ id, from: places(id).workflows });
  im.add("encore.dev/api", "api");
  im.add("encore.dev/cron", "CronJob");
  im.add("encore.dev/pubsub", "Subscription");
  im.add("encore.dev/pubsub", "Topic");
  im.add(engineFile, engine);
  return join(
    im.render(),
    blockComment(
      `Durable workflows (BL 14.15): the engine's two triggers, written for \`workflows: true\`. The engine\nis \`${engine}()\` in ${engineFile.slice(2)}.ts.\n\n  ${n.topic.padEnd(width)}  topic and subscription: a poke when a request could not drive its own run\n  ${n.cron.padEnd(width)}  cron, every ${w.every}: timers, retries, crashed-worker leases, outbox leftovers`,
    ),
    `${docComment(`\`${n.topic}\`: a poke for this service's workflow engine. No payload beyond\nthe time; a lost poke only delays the work to the cron.`)}\nexport interface ${X.payload} {\n  version: 1;\n  at: string;\n}`,
    `/** @internal-job — only ${d.name} publishes and subscribes. */\nexport const ${X.topic} = new Topic<${X.payload}>(${q(n.topic)}, {\n  deliveryGuarantee: "at-least-once",\n});`,
    `export const ${X.subscription} = new Subscription(${X.topic}, ${q(n.subscription)}, {\n  handler: async () => {\n    await (await ${engine}()).tickUntilIdle();\n  },\n  maxConcurrency: ${Number(w.maxConcurrency)},\n});`,
    `/** Internal: the workflow sweeper — runs every due step, timer, timeout and retry. */\nexport const ${X.endpoint} = api(\n  { expose: false, method: "POST", path: ${q(n.path)} },\n  async (): Promise<{ handled: number }> => ({\n    handled: await (await ${engine}()).tickUntilIdle(),\n  }),\n);`,
    `export const ${X.cron} = new CronJob(${q(n.cron)}, {\n  title: ${q(w.title)},\n  every: ${q(w.every)},\n  endpoint: ${X.endpoint},\n});`,
  );
}

export function subscriptions(d, id) {
  const im = imports({ id, from: places(id).subscriptions });
  im.add("encore.dev/pubsub", "Subscription");
  const decls = d.generated.subscriptions.map((s) => {
    im.add(s.topic.file, s.topic.export);
    im.add(s.handler.file, s.handler.export);
    const opts = [`handler: ${s.handler.export},`];
    if (s.ackDeadline !== undefined) opts.push(`ackDeadline: ${q(s.ackDeadline)},`);
    if (s.maxConcurrency !== undefined) opts.push(`maxConcurrency: ${Number(s.maxConcurrency)},`);
    if (s.retryPolicy !== undefined) {
      // the backoffs first, then the count, as the services write them
      const rp = s.retryPolicy;
      const parts = [
        rp.minBackoff !== undefined ? `minBackoff: ${q(rp.minBackoff)}` : null,
        rp.maxBackoff !== undefined ? `maxBackoff: ${q(rp.maxBackoff)}` : null,
        `maxRetries: ${Number(rp.maxRetries)}`,
      ].filter(Boolean);
      opts.push(`retryPolicy: { ${parts.join(", ")} },`);
    }
    return `export const ${s.export} = new Subscription(${s.topic.export}, ${q(s.name)}, {\n  ${opts.join("\n  ")}\n});`;
  });
  return join(im.render(), ...decls);
}

export function cron(d, id) {
  const im = imports({ id, from: places(id).cron });
  im.add("encore.dev/cron", "CronJob");
  const decls = d.generated.crons.map((c) => {
    im.add(c.endpoint.file, c.endpoint.export);
    const when = c.every !== undefined ? `every: ${q(c.every)},` : `schedule: ${q(c.schedule)},`;
    return `export const ${c.export} = new CronJob(${q(c.name)}, {\n  title: ${q(c.title)},\n  ${when}\n  endpoint: ${c.endpoint.export},\n});`;
  });
  return join(im.render(), ...decls);
}

/**
 * Which files a declaration produces, as `[name, text, path]` in a fixed order: `name` is the logical file name
 * (`FILES`; a named topics file is its own path), `path` where it is written, inside the service folder.
 */
export function emitAll(d, id) {
  const home = places(id);
  const out = [[FILES.service, encoreService(d, id), home.service]];
  if (d.database)
    out.push(
      [FILES.db, db(d), home.db],
      [FILES.infraDb, infraDatabase(), home.infraDb],
      [FILES.orm, orm(d, id), home.orm],
    );
  if (d.idempotency) out.push([FILES.cache, cache(d, id), home.cache]);
  if (d.audit) out.push([FILES.audit, auditPublish(d, id), home.audit]);
  if (d.middlewares.includes(IMPERSONATION_TOKEN))
    out.push([FILES.supportRecorder, supportRecorder(), home.supportRecorder]);
  if (d.erasure?.mode === "standard") out.push([FILES.erasure, erasure(d, id), home.erasure]);
  if (d.endpoints.length) out.push([FILES.api, api(d, id), home.api]);
  for (const [path, list] of topicFiles(d, id))
    out.push([path === home.topics ? FILES.topics : path, topics(d, list, id, path), path]);
  if (d.generated?.subscriptions?.length)
    out.push([FILES.subscriptions, subscriptions(d, id), home.subscriptions]);
  if (d.generated?.crons?.length) out.push([FILES.cron, cron(d, id), home.cron]);
  if (workflowOptions(d.workflows))
    out.push([FILES.workflows, workflowTriggers(d, id), home.workflows]);
  return out;
}
