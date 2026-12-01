import type { AcademorixPermission } from "@academorix/iam";

import type { ActionMeta } from "./action-meta";

/*
 * The types of `service.declaration.ts` (cbc6fc6270:docs/plans/encore-generator-study-2026-11.md). One
 * `defineService({...})` per service; the compiler checks it while editing, tools/scripts/
 * gen-service.mjs READS it (it never runs it) and writes the service's boilerplate files.
 *
 * Literals only: a string, a number, a boolean, null, an array or an object. A function, a
 * variable or a call inside the declaration is refused by the generator (G8).
 *
 * Two formats (cbc6fc6270:docs/plans/encore-declaration-format-2026-11.md), read by the same generator into one model:
 *   split   `service.declaration.ts` holds `defineService({...})` without `endpoints`, with `order`; every
 *           endpoint is its own file, `<kebab-name>.action.ts` / `<kebab-name>.query.ts`, holding one
 *           `export const <name> = defineAction({...})` / `defineQuery({...})` (`ActionFile`, `QueryFile`):
 *           `key`, `doc`, `endpoint: { method, path }`, `permission`, `idempotency`, `audit`, `prepare`,
 *           `finish`, `input`, `output`, `typeImports`, `handler`, `meta`, ... File references are relative
 *           to the file that holds them, like an import ("../custom-attributes" from actions/).
 *   inline  the old format, until M2 removes it: `endpoints: [defineQuery({ kind-less legacy entry })]`
 *           (the `Legacy*` types), references relative to the service folder.
 *
 * `doc`, `request` and `response` are text copied character for character from the source they
 * replace: the typed client copies each endpoint's doc, and the catalogue records each request
 * text, so a changed character is a changed artefact.
 */

/** The middlewares the generator knows, by name; the list is ordered and the order is kept. */
export type MiddlewareToken =
  | "principalGuard"
  | "readOnlyAuthExposed"
  | "readOnlyAuthInternal"
  | "readOnlyGuard"
  | "humanOnly"
  | "suspendedGuard"
  | "retryAfterHeader"
  | "noStore"
  | "impersonationGuard(supportRecorder)";

export interface ExportRef {
  /** Relative to the service folder, without extension: "./tree". */
  file: string;
  export: string;
}

export interface TypeImport {
  from: string;
  names: readonly string[];
}

/** An input check of the request; `phase` says when the wrapper runs it. */
export interface PrepareDeclaration extends ExportRef {
  /**
   * Absent: after the permission check (the default). `"beforePermission"`: right after the
   * session is read and before the permission line, for a write that answers malformed input
   * before a permission refusal today.
   */
  phase?: "beforePermission";
  /**
   * The function takes the session's AuthData first: `prepare(a, req)`, or `prepare(a)` for an
   * endpoint with no request (then `caller` is what lets it have no request).
   */
  caller?: true;
  /** The wrapper awaits it (it may call another service); still before the connection is used. */
  async?: true;
}

/**
 * The tags a generated endpoint may carry: the owner-reviewed words of platform/service-kit/read-only.ts,
 * platform/service-kit/read-only-auth-rule.ts and platform/service-kit/support-access.ts that decide who may call it while an academy is
 * read-only or suspended and inside a support session. `"writes-as-caller"` (`WRITES_AS_CALLER`): an
 * internal endpoint (`expose: false`) that writes as its caller, which a read-only AuthData is refused at.
 * `"operator-system"` (`OPERATOR_SYSTEM_TAG`): an endpoint that also serves a platform operator's system view.
 * Another known tag is added here, and to the generator, when a service needs it.
 */
export type EndpointTag =
  | "safety-always"
  | "safety-read"
  | "financial"
  | "writes-as-caller"
  | "operator-system";

/** `finish(out)`, then the session's AuthData and the request, each only when declared. */
export interface FinishDeclaration extends ExportRef {
  /** `finish(out, a)`: also gets the session's AuthData (a live notice, a filter by scope). */
  caller?: true;
  /** `finish(out, a?, req)`: also gets the request (the filters it applies after the read). Needs a request. */
  request?: true;
}

interface HttpBase {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  /** Starts with "/"; `:id` for a path parameter. */
  path: string;
  /** Written as `tags: [...]` in the `api()` options, in this order, each at most once. */
  tags?: readonly EndpointTag[];
  /**
   * Written as `sensitive: true` in the `api()` options, after `tags`: Encore keeps the request and the
   * response out of traces. `true` or absent (not `meta.sensitive`, which marks special-category data).
   */
  sensitive?: true;
}

/**
 * An exposed endpoint is `expose: true, auth: true`. An internal endpoint or a cron target is
 * `expose: false`, with `auth` true, false or absent; the options are written into `api()` exactly as given
 * (an absent `auth` is not written). The values are the literals true and false.
 */
export type HttpDeclaration = HttpBase &
  ({ expose: true; auth: true } | { expose: false; auth?: boolean });

export interface PermissionDeclaration {
  key: AcademorixPermission;
  /**
   * `null`: the permission counts wherever the caller holds it in the tree. `{ from }`: the
   * wrapper first calls `from(a)` (the caller's AuthData, `a`) and checks the permission at the
   * scope path it answers, e.g. the academy root; the function may throw its own coded error.
   * Name it so it does not start with `require` or `assert`. `"anyGranted"`: the permission counts
   * if the caller holds it on ANY granted path, and a refusal is the service's own stable code
   * `<service>_missing_permission_<key>` (dots and dashes as `_`), written by the wrapper.
   */
  scope: null | "anyGranted" | { from: ExportRef };
  /**
   * A read open to either of two roles: these keys are enough as well as `key`. Only with
   * `scope: null`: the wrapper writes `if (!can(a, key, null) && !can(a, other, null)) throw
   * coded.permissionDenied(<service>_missing_permission_<key>, "missing permission <key>")`,
   * so the refusal names the first key.
   */
  or?: readonly AcademorixPermission[];
}

interface LegacyEndpointBase {
  name: string;
  /** The JSDoc text, verbatim (line breaks kept); `null` when the endpoint has none today. */
  doc: string | null;
  http: HttpDeclaration;
  /**
   * The text of the request type, or null for none. A write's request includes `Idem`, or is one
   * imported interface that declares `idempotencyKey: Header<"Idempotency-Key">` itself (the typed
   * client names that interface).
   */
  request: string | null;
  /** The text of the response type (inside `Promise<...>`). */
  response: string;
  /** Where each named type of `request` and `response` comes from. */
  typeImports: readonly TypeImport[];
  handler: ExportRef;
  /**
   * What the endpoint says about itself beyond the HTTP shape (action-meta.ts), literals only. The
   * wrapper acts on it only when it asks, in this order after the permission check: `app` (not
   * null) -> `await assertApp("<app>", () => tenancy.academyPlan())`; `input` ->
   * `validateInput(<input.export>, req)` (the request is not null); and, on a write that audits,
   * `live: true` (with `resource`, or `liveResource` for the notice's word when it differs) -> one
   * record-changed notice per `ActionResult.live` entry after the audit line. On a read only `app` and `input` are written, and `live` is refused. The rest
   * of the object feeds the catalogue.
   */
  meta?: ActionMeta;
}

/** The inline format: a read, `(ctx, req?) => Promise<Res>`. No idempotency, no audit. */
export interface LegacyQueryDeclaration extends LegacyEndpointBase {
  kind: "query";
  /** A permission, "member" for any member of the tenant, or "none": no caller (an internal endpoint with no session). */
  permission: PermissionDeclaration | "member" | "none";
  /**
   * A read that is a POST because its request is a body (a filter object): the one sentence that says
   * why. Only with `http.method: "POST"` (a POST read without it, and a PUT / PATCH / DELETE read, are
   * refused); the wrapper is the same as for a GET.
   */
  postReason?: string;
  /**
   * Runs after the permission check and before the transaction: input checks (a malformed key is
   * refused before a connection is used). Its answer is the handler's third argument.
   */
  prepare?: PrepareDeclaration;
  /**
   * Runs after the transaction has closed, outside it: `(out, a?, req?) => Res | Promise<Res>`. The
   * handler's answer is its input and its own answer is the response (names read from other
   * services, rows filtered by scope: work a connection should not be held for). The order is
   * session, permission, prepare, `getOrm`, transaction, finish.
   */
  finish?: FinishDeclaration;
  /**
   * `false`: the handler opens no transaction (a read that never used the database); the wrapper
   * writes no `getOrm()` and no `withTenant`, and the handler is `({ a }, req?, prepared?)`. Not with
   * `finish`.
   */
  db?: false;
}

/**
 * How a write is replayed and recorded: either keyed (`idempotency: { op }`, with an audit action or
 * `audit: null`), or not keyed at all (`idempotency: null`), which goes only with `audit: null`: a write
 * that records an audit line needs the key (the generator refuses `idempotency: null` with an audit).
 */
export type ActionRecording =
  | {
      /**
       * `op` is the cache key of a retry. Plain text plus `{a.userID}`, `{a.tenantID}` and
       * `{req.<field>}`, written as a template literal: `revoke:{req.id}` -> `revoke:${req.id}`.
       * `key: "body"`: the request carries the key as a plain `idempotencyKey: string` field of its body, not
       * as the `Idempotency-Key` header (the default, `Idem`); the wrapper reads `req.idempotencyKey` either way.
       */
      idempotency: { op: string; key?: "body" };
      /**
       * The audit action the wrapper records after the commit when the handler's `ActionResult`
       * carries an audit. `null`: a write that records no audit line today; the handler then answers
       * the response itself (not an `ActionResult`) and the wrapper records nothing. Never defaulted:
       * a write that audits nothing says so.
       */
      audit: { action: string } | null;
    }
  | {
      /**
       * `null`: a write with no key and no audit line. The wrapper is the guard, the session, the permission,
       * `prepare` (as declared), then ONE tenant transaction around the handler: no replay (`idempotent`), no
       * `recordAudit`. The request carries no `Idem` and no `idempotencyKey` (and may be `null`); the handler
       * answers the response itself. Not with `db: false`, `before`, `afterCommit` or `meta.live`.
       */
      idempotency: null;
      audit: null;
    };

/**
 * The inline format: a write. Permission first, then the request check, then the replay, one
 * transaction, then the audit line; `(ctx, req, prepared) => Promise<ActionResult<Res>>`
 * (platform/service-kit/kit/action.ts).
 */
export type LegacyActionDeclaration = LegacyActionBase & ActionRecording;

interface LegacyActionBase extends LegacyEndpointBase {
  kind: "action";
  /** "member": no check before the replay; the rule stays in the handler (it reads the row). */
  permission: PermissionDeclaration | "member" | "none";
  /**
   * `false`: the write opens no transaction (it queues a job through another service and touches
   * no row of its own); the wrapper writes no `getOrm()` and no `withTenant`, and the handler is
   * `({ a }, req, prepared?, early?) => Promise<Res>`. Only with `audit: null` and no `afterCommit`.
   */
  db?: false;
  /** Runs after the permission check and before the replay: input checks, `parseId`. */
  prepare?: PrepareDeclaration;
  /**
   * Runs after the transaction and the audit step, still inside the replay: `(out, a?, req?) =>
   * Res`. Its answer is the response and it may throw, so an error raised after the commit is not
   * stored.
   */
  finish?: FinishDeclaration;
  /**
   * Runs INSIDE the replay, first (before `getOrm`): `(a, req) => Promise<X>`, a call to another
   * service whose answer the transaction needs. X is the handler's argument after `prepared` (the
   * third argument when there is no `prepare`).
   */
  before?: ExportRef;
  /**
   * Runs after the transaction and BEFORE the audit line, inside the replay: `(a, req, out) =>
   * Promise<void>` (a publish or a delete that happens between the commit and the audit today).
   * Only for a write that audits.
   */
  afterCommit?: ExportRef;
}

// ---- the split format: one file per action or query ----------------------------------------------

/**
 * `endpoint` of a file: the HTTP shape. `expose` and `auth` are true for an exposed endpoint and are not
 * written (the generator adds them); an internal endpoint or a cron target writes `expose: false` (and
 * `auth`); `tags` is written as `tags: [...]` in the `api()` options.
 */
export type EndpointOptions = HttpBase &
  (
    | { expose?: undefined; auth?: undefined }
    /**
     * An internal endpoint or a cron target: `expose: false` is the only value ever written (an exposed
     * endpoint is the default and writes neither key), and `auth` goes only with it.
     */
    | { expose: false; auth?: boolean }
  );

/**
 * What a `<name>.action.ts` / `<name>.query.ts` holds, shared by both kinds. The export identifier is
 * the endpoint's name (`createCustomAttribute` in `create-custom-attribute.action.ts`); references
 * (`handler.file`, `typeImports[].from`, ...) are relative to the file, without extension.
 */
interface EndpointFileBase {
  /**
   * The endpoint's identity: `<resource>.<verb>`, two snake_case words, unique in the service (the
   * module and the version are added by Stackra's `Action({ key })`, not written). Not in the
   * declaration hash: renaming it makes no generated file stale.
   */
  key: string;
  /** The JSDoc text, verbatim (line breaks kept); `null` when the endpoint has none today. */
  doc: string | null;
  endpoint: EndpointOptions;
  /**
   * The text of the request type, or null for none (the old `request`). A write's input includes
   * `Idem`, or is one imported interface that declares `idempotencyKey: Header<"Idempotency-Key">`.
   */
  input: string | null;
  /** The text of the response type, inside `Promise<...>` (the old `response`). */
  output: string;
  /** Where each named type of `input` and `output` comes from. */
  typeImports: readonly TypeImport[];
  handler: ExportRef;
  /**
   * What the endpoint says about itself beyond the HTTP shape (action-meta.ts); nested, literals only.
   * `meta.input.file` is relative to this file, like every other reference.
   */
  meta?: ActionMeta;
}

/** A read, in its own `<name>.query.ts`: `(ctx, req?) => Promise<Res>`. */
export interface QueryFile extends EndpointFileBase {
  /** A permission, "member" for any member of the tenant, or "none": no caller (an internal endpoint with no session). */
  permission: PermissionDeclaration | "member" | "none";
  /** Runs after the permission check and before the transaction; its answer is the handler's third argument. */
  prepare?: PrepareDeclaration;
  /** Runs after the transaction has closed, outside it (see `LegacyQueryDeclaration.finish`). */
  finish?: FinishDeclaration;
  /** `false`: the handler opens no transaction (not with `finish`). */
  db?: false;
  /** A read that is a POST: the one sentence that says why (see `LegacyQueryDeclaration.postReason`). */
  postReason?: string;
}

/**
 * A write, in its own `<name>.action.ts`: `(ctx, req, prepared) => Promise<ActionResult<Res>>`. `idempotency`
 * and `audit` are an `ActionRecording`: `idempotency: { op, key? }` with `audit: { action } | null` (op is
 * the cache key of a retry; `key: "body"` makes the key a plain `idempotencyKey: string` field of the input),
 * or `idempotency: null` with `audit: null` (no key, no audit line, one tenant transaction).
 */
export type ActionFile = ActionFileBase & ActionRecording;

interface ActionFileBase extends EndpointFileBase {
  /** "member": no check before the replay; the rule stays in the handler (it reads the row). */
  permission: PermissionDeclaration | "member" | "none";
  /** Runs after the permission check and before the replay (see `LegacyActionDeclaration.prepare`). */
  prepare?: PrepareDeclaration;
  /** Runs inside the replay, first, before `getOrm` (a call to another service). */
  before?: ExportRef;
  /** Runs after the transaction and before the audit line, inside the replay. */
  afterCommit?: ExportRef;
  /** Runs after the transaction and the audit step, still inside the replay; its answer is the response. */
  finish?: FinishDeclaration;
  /** `false`: no transaction (a job queued through another service); only with `audit: null`, no `afterCommit`, and a key. */
  db?: false;
}

export interface ServiceDeclaration {
  /** `new Service("<name>")`; also the idempotency keyspace prefix. */
  name: string;
  /** The doc comment of encore.service.ts. */
  summary: string;
  /**
   * A preset of `services/app.declaration.ts` (`defineApp`): its middlewares, idempotency, audit and the
   * defaults of generated topics and subscriptions fill what this declaration leaves out (G24).
   */
  preset?: string;
  /** Required unless the `preset` gives them. */
  middlewares?: readonly MiddlewareToken[];
  database?: {
    name: string;
    migrations: "./migrations";
    /** Exported by ./entities; the order is kept. */
    entities: readonly string[];
    /**
     * `"global"`: the service sets no tenant and its tables carry no RLS, so each wrapper opens
     * `withGlobal(orm, ...)`. Absent: `withTenant(orm, a, ...)`.
     */
    access?: "global";
  };
  /**
   * A function `() => void` called first in every generated wrapper, before the session is read
   * (a switched-off service answers its own refusal to everyone). Name it so it does not start
   * with `require` or `assert`.
   */
  gate?: ExportRef;
  /**
   * `true`: encore.service.ts registers the proof of the client IP our own Workers forward
   * (the EdgeWorkerSharedSecret secret bound to a const, `registerEdgeProof(() => readAppSecret(...))`, the block 13
   * services share). It names the secret and never a value: a human sets it.
   */
  edgeProof?: true;
  /** The keyspace pattern is `<name>/idem/:tenant/:op/:key` and cannot be declared. */
  idempotency?: { keyspace: "idempotencyStore"; hours: number };
  audit?: { recorders: readonly ("recordAudit" | "recordSystemAudit")[] };
  /**
   * `name`: the word reported to tenancy and the subscription's prefix when it is not the Encore
   * service name (front-desk reports "front-desk", its Encore service is "frontdesk").
   */
  erasure?: { mode: "standard"; summary: string; name?: string } | { mode: "hand" };
  /** Resources written by hand, only checked to exist. */
  resources?: { topics?: readonly { name: string; export: string; file: string }[] };
  /** Resources the generator writes: topics.ts, subscriptions.ts, cron.ts. */
  generated?: {
    topics?: readonly {
      name: string;
      export: string;
      payload: string;
      typeImports?: readonly TypeImport[];
      delivery?: "at-least-once" | "exactly-once";
      /**
       * The payload's literal `version: N` (apps/academorix/help/src/internal/standards/event-versioning.md, G22). Required unless
       * `internalJob`. A topic named `<name>-vN` has version N; a version 2 or later is a topic of its own.
       */
      version?: number;
      /**
       * A version 2 or later names the topic of version N-1, declared in this declaration, or
       * `{ name, removed: true }` once that topic is gone. Written as the `@supersedes` JSDoc tag.
       */
      supersedes?: string | { name: string; removed?: true };
      /** Only this service publishes and subscribes: exempt from versioning (`@internal-job`). */
      internalJob?: true;
      /**
       * The generated file this topic is written to: `./<name>` (no extension, one segment of the service
       * folder) writes `<name>.ts`; absent = `topics.ts`. Topics that name the same file share it. For a
       * service whose events other services already import (`./events`): the file is generated (header) and
       * may not be another generated file's name or a hand-written file (G21).
       */
      file?: `./${string}`;
    }[];
    subscriptions?: readonly {
      name: string;
      export: string;
      topic: ExportRef;
      handler: ExportRef;
      ackDeadline?: string;
      maxConcurrency?: number;
      /**
       * Written as `retryPolicy: { minBackoff, maxBackoff, maxRetries }` after the other options;
       * the backoffs are durations of one unit ("30s", "10m", "1h") and optional.
       */
      retryPolicy?: { minBackoff?: string; maxBackoff?: string; maxRetries: number };
    }[];
    crons?: readonly (
      | { name: string; export: string; title: string; every: string; endpoint: ExportRef }
      | { name: string; export: string; title: string; schedule: string; endpoint: ExportRef }
    )[];
  };
  /**
   * `true`: the durable workflow engine's triggers are generated into `workflow-triggers.ts` (G23): the
   * `<name>-workflow-tick` topic and its subscription, the `POST /internal/<name>/workflows/tick` sweeper and
   * the `<name>-workflows` cron. The engine is the service's own `workflows()` in `./workflows`.
   */
  workflows?: true | { title?: string; every?: string; maxConcurrency?: number };
  /**
   * The inline format, until M2 removes it: absent in the split format, where each endpoint is its own
   * file. Both at once is refused (G18); after M2 this is refused (G19).
   */
  endpoints?: readonly (LegacyActionDeclaration | LegacyQueryDeclaration)[];
  /**
   * The split format: the endpoint names (the export identifiers of the action and query files) in the
   * order api.ts is written, each once, exactly the files found (G16). Absent: the files' paths, in
   * code-unit order. It is part of nothing hashed but the order of the endpoints.
   */
  order?: readonly string[];
  /** Every other `api(` export of the folder: the generator checks the list is complete (G7). */
  handWritten: { endpoints: readonly { export: string; file: string }[] };
}

export function defineService<const D extends ServiceDeclaration>(declaration: D): D {
  return declaration;
}

/** The service defaults one preset gives (`services/app.declaration.ts`). A service's own value wins. */
export interface ServicePreset {
  middlewares?: readonly MiddlewareToken[];
  /** Taken only by a service with a keyed write. */
  idempotency?: { keyspace: "idempotencyStore"; hours: number };
  /** Taken only by a service with an audited write. */
  audit?: { recorders: readonly ("recordAudit" | "recordSystemAudit")[] };
  /** The default of every generated topic. */
  topics?: { delivery?: "at-least-once" | "exactly-once" };
  /** The defaults of every generated subscription. */
  subscriptions?: {
    ackDeadline?: string;
    maxConcurrency?: number;
    retryPolicy?: { minBackoff?: string; maxBackoff?: string; maxRetries: number };
  };
}

/**
 * `services/app.declaration.ts`: the app's service presets, by lower kebab name. The gateway and CORS stay
 * in `services/encore.app` (one gateway per product) and are refused here. Read by the generator, never run.
 */
export interface AppDeclaration {
  presets?: Readonly<Record<string, ServicePreset>>;
}

export function defineApp<const D extends AppDeclaration>(declaration: D): D {
  return declaration;
}

/** `Omit<T, "kind">` over each member of a union (a plain `Omit` would merge the members of `ActionRecording`). */
type WithoutKind<T> = T extends unknown ? Omit<T, "kind"> : never;

/** A read: in a `*.query.ts` the split `QueryFile`; inside `endpoints` the inline (legacy) entry. */
export function defineQuery<const D extends QueryFile>(d: D): D;
export function defineQuery(d: Omit<LegacyQueryDeclaration, "kind">): LegacyQueryDeclaration;
export function defineQuery(d: QueryFile | Omit<LegacyQueryDeclaration, "kind">): unknown {
  return "key" in d ? d : { kind: "query", ...d };
}

/** A write: in a `*.action.ts` the split `ActionFile`; inside `endpoints` the inline (legacy) entry. */
export function defineAction<const D extends ActionFile>(d: D): D;
export function defineAction(d: WithoutKind<LegacyActionDeclaration>): LegacyActionDeclaration;
export function defineAction(d: ActionFile | WithoutKind<LegacyActionDeclaration>): unknown {
  return "key" in d ? d : { kind: "action", ...d };
}
