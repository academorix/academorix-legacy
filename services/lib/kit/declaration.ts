import type { AcademorixPermission } from "@academorix/iam";

/*
 * The types of `service.declaration.ts` (docs/plans/encore-generator-study-2026-11.md). One
 * `defineService({...})` per service; the compiler checks it while editing, tools/scripts/
 * gen-service.mjs READS it (it never runs it) and writes the service's boilerplate files.
 *
 * Literals only: a string, a number, a boolean, null, an array or an object. A function, a
 * variable or a call inside the declaration is refused by the generator (G8). The one call it
 * accepts is `defineQuery({...})` / `defineAction({...})` as an element of `endpoints`.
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
}

export interface HttpDeclaration {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  /** Starts with "/"; `:id` for a path parameter. */
  path: string;
  expose: true;
  auth: true;
}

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
}

interface EndpointBase {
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
}

/** A read: `(ctx, req?) => Promise<Res>`. No idempotency, no audit. */
export interface QueryDeclaration extends EndpointBase {
  kind: "query";
  /** A permission, or "member" for any member of the tenant. */
  permission: PermissionDeclaration | "member";
  /**
   * Runs after the permission check and before the transaction: input checks (a malformed key is
   * refused before a connection is used). Its answer is the handler's third argument.
   */
  prepare?: PrepareDeclaration;
}

/**
 * A write: permission first, then the request check, then the replay, one transaction, then the
 * audit line; `(ctx, req, prepared) => Promise<ActionResult<Res>>` (lib/kit/action.ts).
 */
export interface ActionDeclaration extends EndpointBase {
  kind: "action";
  /** "member": no check before the replay; the rule stays in the handler (it reads the row). */
  permission: PermissionDeclaration | "member";
  /**
   * `op` is the cache key of a retry. Plain text plus `{a.userID}`, `{a.tenantID}` and
   * `{req.<field>}`, written as a template literal: `revoke:{req.id}` -> `revoke:${req.id}`.
   */
  idempotency: { op: string };
  /**
   * The audit action the wrapper records after the commit when the handler's `ActionResult`
   * carries an audit. `null`: a write that records no audit line today; the handler then answers
   * the response itself (not an `ActionResult`) and the wrapper records nothing. Never defaulted:
   * a write that audits nothing says so.
   */
  audit: { action: string } | null;
  /** Runs after the permission check and before the replay: input checks, `parseId`. */
  prepare?: PrepareDeclaration;
  /**
   * Runs after the transaction and the audit step, still inside the replay: `(out) => Res`. Its
   * answer is the response and it may throw, so an error raised after the commit is not stored.
   */
  finish?: ExportRef;
}

export interface ServiceDeclaration {
  /** `new Service("<name>")`; also the idempotency keyspace prefix. */
  name: string;
  /** The doc comment of encore.service.ts. */
  summary: string;
  middlewares: readonly MiddlewareToken[];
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
  /** The keyspace pattern is `<name>/idem/:tenant/:op/:key` and cannot be declared. */
  idempotency?: { keyspace: "idempotencyStore"; hours: number };
  audit?: { recorders: readonly ("recordAudit" | "recordSystemAudit")[] };
  erasure?: { mode: "standard"; summary: string } | { mode: "hand" };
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
    }[];
    subscriptions?: readonly {
      name: string;
      export: string;
      topic: ExportRef;
      handler: ExportRef;
      ackDeadline?: string;
      maxConcurrency?: number;
      /** Written as `retryPolicy: { maxRetries }` after the other options. */
      retryPolicy?: { maxRetries: number };
    }[];
    crons?: readonly (
      | { name: string; export: string; title: string; every: string; endpoint: ExportRef }
      | { name: string; export: string; title: string; schedule: string; endpoint: ExportRef }
    )[];
  };
  endpoints: readonly (ActionDeclaration | QueryDeclaration)[];
  /** Every other `api(` export of the folder: the generator checks the list is complete (G7). */
  handWritten: { endpoints: readonly { export: string; file: string }[] };
}

export function defineService<const D extends ServiceDeclaration>(declaration: D): D {
  return declaration;
}

export function defineQuery(d: Omit<QueryDeclaration, "kind">): QueryDeclaration {
  return { kind: "query", ...d };
}

export function defineAction(d: Omit<ActionDeclaration, "kind">): ActionDeclaration {
  return { kind: "action", ...d };
}
