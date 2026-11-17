// The templates: one function per generated file. Each returns the text without its header; the
// caller adds the two header lines and runs the repository's formatter, so the files are what the
// pre-commit hook would leave. Nothing here reads the clock or a random value.
import {
  FILES,
  IMPERSONATION_TOKEN,
  MIDDLEWARES,
  OP_PLACEHOLDER,
  SCOPE_ANY_GRANTED,
  servicesPrefix,
} from "./registry.mjs";

const q = (s) => JSON.stringify(s);
const WIDTH = 100;

// ---- imports --------------------------------------------------------------------------------

/** A set of imports: `add(module, name, { type })`; `render()` groups packages, `../`, then `./`. */
export function imports() {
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
    const groups = [[], [], []];
    for (const module of sort(new Set(mods.keys()))) {
      const g = module.startsWith("./") ? 2 : module.startsWith("../") ? 1 : 0;
      groups[g].push(line(module, mods.get(module)));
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
  const lib = `${servicesPrefix(id)}lib/`;
  const im = imports();
  im.add("encore.dev/service", "Service");
  const names = [];
  for (const token of d.middlewares) {
    const m = MIDDLEWARES[token];
    im.add(m.local ?? `${lib}${m.lib}`, m.import);
    if (m.needs) im.add(m.needs.local, m.needs.import);
    names.push(token === IMPERSONATION_TOKEN ? "impersonationGuard(supportRecorder)" : m.import);
  }
  return join(
    im.render(),
    `/**\n${commentLines(d.summary)}\n */\nexport default new Service(${q(d.name)}, {\n  middlewares: [\n${names.map((n) => `    ${n},`).join("\n")}\n  ],\n});`,
  );
}

export function db(d) {
  const name = d.database.name;
  return join(
    `import { SQLDatabase } from "encore.dev/storage/sqldb";`,
    `/**\n * ${capitalise(name)}'s own Postgres database (Encore provisions one per service).\n * Migrations are plain SQL in ./migrations/.\n */\nexport const db = new SQLDatabase(${q(name)}, { migrations: ${q(d.database.migrations)} });`,
  );
}

export function orm(d) {
  const im = imports();
  im.add("@academorix/db", "serviceOrm");
  im.add("./db", "db");
  for (const e of d.database.entities) im.add("./entities", e);
  return join(
    im.render(),
    `export const getOrm = serviceOrm({\n  connectionString: () => db.connectionString,\n  entities: [${d.database.entities.join(", ")}],\n});`,
  );
}

export function cache(d, id) {
  const lib = `${servicesPrefix(id)}lib/`;
  const im = imports();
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
    id === "platform/audit" ? "./events" : `${servicesPrefix(id)}platform/audit/events`;
  const im = imports();
  im.add(events, "auditRecorded");
  im.add(`${servicesPrefix(id)}lib/kit/audit`, "makeAuditRecorders");
  return join(
    im.render(),
    `const recorders = makeAuditRecorders((m) => auditRecorded.publish(m));`,
    d.audit.recorders.map((r) => `export const ${r} = recorders.${r};`).join("\n"),
  );
}

/** The 13-line file that 30 services share, byte for byte (the header is added by the caller). */
export function supportRecorder() {
  return `import { support } from "~encore/clients";

import type { ImpersonationRecorder } from "../../lib/impersonation";

/**
 * Records every request this service serves inside an Impersonation Session (spec 046) through
 * the Support Service — mounted by \`impersonationGuard\` in encore.service.ts. Lives in this
 * service's own file so Encore attributes the calls to this service (see lib/impersonation.ts).
 */
export const supportRecorder: ImpersonationRecorder = {
  begin: (route) => support.beginImpersonatedRequest(route),
  end: (req) => support.endImpersonatedRequest(req),
};
`;
}

export function erasure(d, id) {
  const prefix = servicesPrefix(id);
  return join(
    `import { Subscription } from "encore.dev/pubsub";

import { handleTenantErasure, type TenantErasureResult } from "${prefix}lib/tenant-erasure";
import {
  tenantErasureHandled,
  tenantErasureRequested,
  type TenantErasureRequestedV1,
} from "${prefix}platform/tenancy/events";
import { getOrm } from "./orm";`,
    `${blockComment(d.erasure.summary)}
export async function onTenantErasure(
  msg: TenantErasureRequestedV1,
): Promise<TenantErasureResult | null> {
  return handleTenantErasure(
    (m) => tenantErasureHandled.publish(m),
    ${q(d.name)},
    await getOrm(),
    msg,
  );
}`,
    `export const _tenantErasure = new Subscription(tenantErasureRequested, ${q(`${d.name}-tenant-erasure`)}, {
  handler: onTenantErasure,
});`,
  );
}

// ---- api.ts ---------------------------------------------------------------------------------

export function api(d, id) {
  const lib = `${servicesPrefix(id)}lib/`;
  const im = imports();
  im.add("encore.dev/api", "api");
  im.add(`${lib}errors`, "guard");
  im.add(`${lib}authz`, "tenantCaller");
  im.add("@academorix/db", isGlobal(d) ? "withGlobal" : "withTenant");
  im.add("./orm", "getOrm");
  if (d.gate) im.add(d.gate.file, d.gate.export);
  if (d.endpoints.some(anyGranted)) {
    im.add(`${lib}authz`, "can");
    im.add(`${lib}errors`, "coded");
  }
  const texts = d.endpoints.flatMap((e) => [e.request ?? "", e.response]);
  const hasAction = d.endpoints.some((e) => e.kind === "action");
  const idemAlias = texts.some((t) => /\bIdem\b/.test(t));
  if (idemAlias || texts.some((t) => /\bHeader\b/.test(t)))
    im.add("encore.dev/api", "Header", { type: true });
  if (texts.some((t) => /\bQuery\b/.test(t))) im.add("encore.dev/api", "Query", { type: true });
  if (d.endpoints.some((e) => e.permission !== "member" && !anyGranted(e)))
    im.add(`${lib}authz`, "requirePermission");
  if (hasAction) {
    im.add(`${lib}idempotency`, "idempotent");
    im.add(`${lib}idempotency`, "idempotencyActor");
    im.add("./cache", "idempotencyStore");
    // a write that records no audit line (`audit: null`) needs no recorder
    if (d.endpoints.some((e) => e.kind === "action" && e.audit !== null))
      im.add("./audit-publish", "recordAudit");
  }
  for (const e of d.endpoints) {
    im.add(e.handler.file, e.handler.export);
    if (e.prepare) im.add(e.prepare.file, e.prepare.export);
    if (e.finish) im.add(e.finish.file, e.finish.export);
    const scope = scopeOf(e);
    if (scope) im.add(scope.file, scope.export);
    for (const t of e.typeImports) for (const n of t.names) im.add(t.from, n, { type: true });
  }
  const alias = idemAlias ? `type Idem = { idempotencyKey: Header<"Idempotency-Key"> };` : null;
  return join(im.render(), alias, ...d.endpoints.map((e) => endpoint(e, d)));
}

/** `database.access: "global"`: no tenant is set; the wrapper opens `withGlobal(orm, ...)`. */
const isGlobal = (d) => d.database?.access === "global";
/** `permission.scope: "anyGranted"`: the permission is held on any granted path, own stable code. */
const anyGranted = (e) => e.permission !== "member" && e.permission.scope === SCOPE_ANY_GRANTED;
/** The service's own code for it: `<service>_missing_permission_<key>`, dots and dashes as `_`. */
const anyGrantedCode = (d, key) =>
  `${d.name.replace(/-/g, "_")}_missing_permission_${key.replace(/\./g, "_")}`;

/** The scope helper of an endpoint's permission (`{ from }`), or null (scope null, or "member"). */
const scopeOf = (e) => (e.permission !== "member" ? (e.permission.scope?.from ?? null) : null);

/** `revoke:{req.id}` -> the template literal `revoke:${req.id}`; a plain op stays a string literal. */
const opExpr = (op) => (op.includes("{") ? `\`${op.replace(OP_PLACEHOLDER, "${$1}")}\`` : q(op));

function endpoint(e, d) {
  const options = `{ expose: true, auth: true, method: ${q(e.http.method)}, path: ${q(e.http.path)} }`;
  const param = e.request === null ? "" : `req: ${e.request}`;
  const reqArg = e.request === null ? "" : ", req";
  const lines = [];
  // the gate answers before the session is read (a switched-off service says so to everyone)
  if (d.gate) lines.push(`${d.gate.export}();`);
  lines.push(`const a = tenantCaller();`);
  const scope = scopeOf(e);
  const preparedFirst = e.prepare?.phase === "beforePermission";
  if (e.prepare && preparedFirst) lines.push(`const prepared = ${e.prepare.export}(req);`);
  if (scope) lines.push(`const scope = ${scope.export}(a);`);
  if (anyGranted(e))
    lines.push(
      `if (!a.grantedPaths.some((p) => can(a, ${q(e.permission.key)}, p))) throw coded.permissionDenied(${q(anyGrantedCode(d, e.permission.key))}, ${q(`missing permission ${e.permission.key}`)});`,
    );
  else if (e.permission !== "member")
    lines.push(`requirePermission(a, ${q(e.permission.key)}, ${scope ? "scope" : "null"});`);
  const prepared = e.prepare ? ", prepared" : "";
  if (e.prepare && !preparedFirst) lines.push(`const prepared = ${e.prepare.export}(req);`);
  const tx = (call) =>
    isGlobal(d) ? `withGlobal(orm, (em) => ${call})` : `withTenant(orm, a, (em) => ${call})`;
  if (e.kind === "query") {
    lines.push(
      `const orm = await getOrm();`,
      `return ${tx(`${e.handler.export}({ a, em }${reqArg}${prepared})`)};`,
    );
  } else {
    const call = `${e.handler.export}({ a, em }, req${prepared})`;
    // `audit: null`: the handler answers the response itself; otherwise it answers `{ out, audit }`
    // and the wrapper records the declared action once the transaction has committed.
    const steps = [`const orm = await getOrm();`];
    if (e.audit === null) {
      if (e.finish) steps.push(`const out = await ${tx(call)};`, `return ${e.finish.export}(out);`);
      else steps.push(`return ${tx(call)};`);
    } else
      steps.push(
        `const done = await ${tx(call)};`,
        `if (done.audit)
      await recordAudit(a, a.tenantID, {
        action: ${q(e.audit.action)},
        ...done.audit,
        idempotencyKey: req.idempotencyKey,
      });`,
        `return ${e.finish ? `${e.finish.export}(done.out)` : "done.out"};`,
      );
    lines.push(`return idempotent(
  idempotencyStore,
  { tenant: a.tenantID, actor: idempotencyActor(a), op: ${opExpr(e.idempotency.op)}, key: req.idempotencyKey },
  async () => {
    ${steps.join("\n    ")}
  },
);`);
  }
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

export function topics(d) {
  const im = imports();
  im.add("encore.dev/pubsub", "Topic");
  const decls = d.generated.topics.map((t) => {
    for (const ti of t.typeImports ?? [])
      for (const n of ti.names) im.add(ti.from, n, { type: true });
    return `export const ${t.export} = new Topic<${t.payload}>(${q(t.name)}, {\n  deliveryGuarantee: ${q(t.delivery ?? "at-least-once")},\n});`;
  });
  return join(im.render(), ...decls);
}

export function subscriptions(d) {
  const im = imports();
  im.add("encore.dev/pubsub", "Subscription");
  const decls = d.generated.subscriptions.map((s) => {
    im.add(s.topic.file, s.topic.export);
    im.add(s.handler.file, s.handler.export);
    const opts = [`handler: ${s.handler.export},`];
    if (s.ackDeadline !== undefined) opts.push(`ackDeadline: ${q(s.ackDeadline)},`);
    if (s.maxConcurrency !== undefined) opts.push(`maxConcurrency: ${Number(s.maxConcurrency)},`);
    if (s.retryPolicy !== undefined)
      opts.push(`retryPolicy: { maxRetries: ${Number(s.retryPolicy.maxRetries)} },`);
    return `export const ${s.export} = new Subscription(${s.topic.export}, ${q(s.name)}, {\n  ${opts.join("\n  ")}\n});`;
  });
  return join(im.render(), ...decls);
}

export function cron(d) {
  const im = imports();
  im.add("encore.dev/cron", "CronJob");
  const decls = d.generated.crons.map((c) => {
    im.add(c.endpoint.file, c.endpoint.export);
    const when = c.every !== undefined ? `every: ${q(c.every)},` : `schedule: ${q(c.schedule)},`;
    return `export const ${c.export} = new CronJob(${q(c.name)}, {\n  title: ${q(c.title)},\n  ${when}\n  endpoint: ${c.endpoint.export},\n});`;
  });
  return join(im.render(), ...decls);
}

/** Which files a declaration produces, as `[fileName, text]` in a fixed order. */
export function emitAll(d, id) {
  const out = [[FILES.service, encoreService(d, id)]];
  if (d.database) out.push([FILES.db, db(d)], [FILES.orm, orm(d)]);
  if (d.idempotency) out.push([FILES.cache, cache(d, id)]);
  if (d.audit) out.push([FILES.audit, auditPublish(d, id)]);
  if (d.middlewares.includes(IMPERSONATION_TOKEN))
    out.push([FILES.supportRecorder, supportRecorder()]);
  if (d.erasure?.mode === "standard") out.push([FILES.erasure, erasure(d, id)]);
  if (d.endpoints.length) out.push([FILES.api, api(d, id)]);
  if (d.generated?.topics?.length) out.push([FILES.topics, topics(d)]);
  if (d.generated?.subscriptions?.length) out.push([FILES.subscriptions, subscriptions(d)]);
  if (d.generated?.crons?.length) out.push([FILES.cron, cron(d)]);
  return out;
}
