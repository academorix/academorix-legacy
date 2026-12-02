import { newIdempotencyKey } from "./idempotency";

/*
 * Hooks-generator rules (REMAINING-TASKS 14.3, cbc6fc6270:docs/plans/api-hooks-generator.md).
 *
 * One entry of the endpoint registry (`services/endpoints.json`, emitted from `defineEndpoint()`
 * options, row 14.17) and the rules every generated hook obeys:
 *
 *   - every write carries an idempotency key, added inside the hook   withIdempotencyKey()
 *   - every write declares ≥ 1 invalidation, each a known resource     validateRegistry()
 *   - `specialCategory` reads are never kept once unused (`gcTime: 0`) cacheOptions()
 *   - tenant and scope are never parameters (they come from the session, AGENTS.md rule 10)
 *   - streaming endpoints are reads wrapped over the realtime connection, never writes
 *   - cursor lists page with `cursor` / `nextCursor`, `limit` ≤ 100               pageParams()
 *
 * Pure and product-neutral: no resource names, so it can ship with `@figentra/encore-query` (14.13).
 */

export type EndpointOp = "list" | "get" | "create" | "update" | "action" | "delete" | "stream";

export interface EndpointSpec {
  readonly resource: string;
  readonly op: EndpointOp;
  readonly method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  /** Request field names (path, query and body), as the generated client declares them. */
  readonly params?: readonly string[];
  /** Resources whose reads a successful (or failed) write refreshes. */
  readonly invalidates?: readonly string[];
  /**
   * A write that changes what the caller may see at all (joining or leaving a household): every
   * read is refreshed, not only the declared resources.
   */
  readonly refreshAll?: boolean;
  /** Writes are idempotent unless this says `false` — which the rules reject. */
  readonly idempotent?: boolean;
  /** Special category (medical, safeguarding, pickup): never cached, never persisted. */
  readonly specialCategory?: boolean;
  readonly paginated?: "cursor";
  /** The one endpoint whose tenant id is a hint checked against memberships (`switchTenant`). */
  readonly tenantHint?: boolean;
  /**
   * Transition only (14.4): the `[root, name]` a read keeps instead of `[resource, op]` while
   * hand-written hooks still invalidate that root. Set by the generator from the product's
   * `hooks.config.json`; gone once every hook that invalidates the root is generated.
   */
  readonly key?: readonly [string, string];
}

export type EndpointRegistry = Readonly<Record<string, EndpointSpec>>;

export type RuleId =
  | "write-invalidates"
  | "write-idempotent"
  | "unknown-invalidation"
  | "tenant-scope-param"
  | "stream-write";

export interface RuleViolation {
  readonly endpoint: string;
  readonly rule: RuleId;
  readonly message: string;
}

const WRITE_OPS: ReadonlySet<EndpointOp> = new Set(["create", "update", "action", "delete"]);

export function isWrite(spec: EndpointSpec): boolean {
  if (spec.op === "stream") return false;
  return WRITE_OPS.has(spec.op) || (spec.method !== undefined && spec.method !== "GET");
}

// Normalised (lower case, no `_`/`-`) names a client must never send: the session decides them.
const SESSION_PARAMS: ReadonlySet<string> = new Set([
  "tenant",
  "tenantid",
  "activetenantid",
  "scope",
  "scopeid",
  "scopepath",
  "activescopepath",
]);

export function isSessionParam(name: string): boolean {
  return SESSION_PARAMS.has(name.replace(/[_-]/g, "").toLowerCase());
}

/** Every rule the registry breaks; an empty list means the generator may emit hooks for it. */
export function validateRegistry(registry: EndpointRegistry): RuleViolation[] {
  const resources = new Set(Object.values(registry).map((s) => s.resource));
  const out: RuleViolation[] = [];
  for (const [endpoint, spec] of Object.entries(registry)) {
    const v = (rule: RuleId, message: string) => out.push({ endpoint, rule, message });
    if (spec.op === "stream" && spec.method !== undefined && spec.method !== "GET") {
      v("stream-write", "a streaming endpoint is a read; writes go through a mutation");
    }
    if (isWrite(spec)) {
      if (!spec.invalidates?.length) v("write-invalidates", "a write declares ≥ 1 invalidation");
      if (spec.idempotent === false)
        v("write-idempotent", "every write carries an idempotency key");
    }
    for (const r of spec.invalidates ?? []) {
      if (!resources.has(r)) v("unknown-invalidation", `invalidates unknown resource "${r}"`);
    }
    for (const p of spec.params ?? []) {
      if (isSessionParam(p) && !(spec.tenantHint && p.toLowerCase().startsWith("tenant"))) {
        v("tenant-scope-param", `"${p}" comes from the session, never from a parameter`);
      }
    }
  }
  return out;
}

/** The generated query key: `[resource, op, params]`. */
export function endpointKey(spec: EndpointSpec, params?: object): readonly unknown[] {
  const [root, name] = spec.key ?? [spec.resource, spec.op];
  return [root, name, params ?? {}];
}

/** The key of a cursor list read page by page (`useInfiniteX`): beside the single-page key. */
export function infiniteKey(spec: EndpointSpec, params?: object): readonly unknown[] {
  return [...endpointKey(spec, params), "infinite"];
}

/** The most rows a cursor list returns per page; a larger `limit` is clamped, never sent. */
export const MAX_PAGE_LIMIT = 100;

/** A cursor list's request for one page: the caller's filters, `limit` ≤ 100, and the cursor. */
export function pageParams<P extends object>(params: P, cursor: string | null): P {
  const { limit } = params as { limit?: unknown };
  return {
    ...params,
    ...(typeof limit === "number" ? { limit: Math.min(Math.max(1, limit), MAX_PAGE_LIMIT) } : {}),
    ...(cursor === null ? {} : { cursor }),
  };
}

/** Query-key roots a write refreshes; `[]` (every read) for a `refreshAll` write. */
export function invalidationKeys(spec: EndpointSpec): readonly (readonly string[])[] {
  if (spec.refreshAll) return [[]];
  return (spec.invalidates ?? []).map((r) => [r] as const);
}

/** Cache options for a read: special-category data is dropped once unused and never persisted. */
export function cacheOptions(spec: EndpointSpec): { gcTime?: 0; meta?: { persist: false } } {
  return spec.specialCategory ? { gcTime: 0, meta: { persist: false } } : {};
}

/** A write's input with its idempotency key; a caller retrying the same intent may pass its own. */
export function withIdempotencyKey<T extends object>(input: T): T & { idempotencyKey: string } {
  const given = (input as { idempotencyKey?: string }).idempotencyKey;
  return { ...input, idempotencyKey: given ?? newIdempotencyKey() };
}
