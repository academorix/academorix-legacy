/*
 * `defineEndpoint()` and the endpoint registry (backlog 14.17, cbc6fc6270:docs/plans/define-app.md).
 *
 * Build time only as far as Encore is concerned: `figentra encore compose` imports a package's
 * `src/api/` exports, keeps the ones with `kind: "endpoint"`, emits a literal `api()` wrapper per
 * endpoint from `encoreApiOptions()` and writes `buildEndpointRegistry()` to `services/endpoints.json`.
 * At runtime the wrapper calls `run(req)`, which only adds the context. No Encore import here.
 */

import type {
  EndpointContext,
  EndpointDefinition,
  EndpointOptions,
  EndpointRegistry,
  EndpointRegistryEntry,
  HttpMethod,
} from "#contracts";

export type * from "#contracts";

const WRITES: ReadonlySet<HttpMethod> = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const METHODS: ReadonlySet<string> = new Set(["GET", ...WRITES]);
const KEY_ORDER: (keyof EndpointRegistryEntry)[] = [
  "expose",
  "auth",
  "method",
  "path",
  "resource",
  "invalidates",
  "idempotent",
  "permission",
  "specialCategory",
  "audit",
  "tool",
];

/**
 * A `defineEndpoint` whose handlers receive `context()` (e.g. `{ auth: currentAuth() }`) on every call.
 * A service package calls this once and exports the result as its own `defineEndpoint`.
 */
export function createDefineEndpoint<Extra extends object>(context: () => Extra) {
  return function defineEndpoint<Req, Res>(
    options: EndpointOptions,
    handler: (req: Req, ctx: EndpointContext<Extra>) => Promise<Res>,
  ): EndpointDefinition<Req, Res, Extra> {
    const frozen = Object.freeze({ ...options });
    return Object.freeze({
      kind: "endpoint" as const,
      options: frozen,
      handler,
      run: (...args: [req?: Req]) => handler(args[0] as Req, { ...context(), options: frozen }),
    });
  };
}

/** `defineEndpoint()` with no service context: the handler gets only its options. */
export const defineEndpoint = createDefineEndpoint(() => ({}));

export function isEndpoint(value: unknown): value is EndpointDefinition<unknown, unknown> {
  return (
    typeof value === "object" && value !== null && (value as { kind?: unknown }).kind === "endpoint"
  );
}

/** The literal options compose writes into `api({ … })`, in Encore's usual key order. */
export function encoreApiOptions(options: EndpointOptions): {
  expose: boolean;
  auth?: boolean;
  method?: HttpMethod;
  path?: string;
} {
  const expose = options.expose ?? true;
  if (!expose) return { expose };
  return { expose, auth: options.auth ?? true, method: options.method, path: options.path };
}

/** Every rule an endpoint breaks; empty when valid. `name` is `<service>.<export>`. */
export function validateEndpoint(name: string, options: EndpointOptions): string[] {
  const errors: string[] = [];
  const fail = (msg: string) => errors.push(`${name}: ${msg}`);

  if (!isLiteral(options))
    fail("options must be plain literals (no functions, dates or undefined values)");
  const expose = options.expose ?? true;
  if (options.method !== undefined && !METHODS.has(options.method))
    fail(`unknown method ${options.method}`);
  if (options.path !== undefined && !options.path.startsWith("/")) fail("path must start with /");
  if (expose && (!options.method || !options.path))
    fail("an exposed endpoint needs method and path");
  if (options.method && WRITES.has(options.method)) {
    if (!options.idempotent) fail("a write must be idempotent");
    if (!options.permission) fail("a write needs a permission");
    if (!options.audit) fail("a write needs an audit action");
  }
  if (options.idempotent && options.method === "GET") fail("a GET is not idempotent-keyed");
  if (options.invalidates?.length && !options.resource) fail("invalidates needs a resource");
  if (options.specialCategory && options.tool?.expose)
    fail("a special-category endpoint can't be an AI/MCP tool");
  if (options.tool?.expose && !options.permission) fail("an AI/MCP tool needs a permission");
  return errors;
}

/**
 * `services/endpoints.json` from `{ service: { exportName: definition } }`. Non-endpoint exports are
 * ignored. Throws with every rule broken, so compose `--check` fails on any invalid endpoint.
 */
export function buildEndpointRegistry(
  services: Record<string, Record<string, unknown>>,
): EndpointRegistry {
  const entries: [string, EndpointRegistryEntry][] = [];
  const errors: string[] = [];
  const routes = new Map<string, string>();

  for (const [service, exports] of Object.entries(services)) {
    for (const [exportName, value] of Object.entries(exports)) {
      if (!isEndpoint(value)) continue;
      const name = `${service}.${exportName}`;
      errors.push(...validateEndpoint(name, value.options));
      if (value.options.method && value.options.path) {
        const route = `${value.options.method} ${value.options.path}`;
        const other = routes.get(route);
        if (other) errors.push(`${name}: ${route} is already ${other}`);
        else routes.set(route, name);
      }
      entries.push([name, registryEntry(value.options)]);
    }
  }
  if (errors.length) throw new Error(`Invalid endpoints:\n${errors.join("\n")}`);
  return Object.fromEntries(entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}

function registryEntry(options: EndpointOptions): EndpointRegistryEntry {
  const full: EndpointOptions = {
    ...options,
    expose: options.expose ?? true,
    auth: options.auth ?? true,
  };
  const entry: Partial<Record<keyof EndpointRegistryEntry, unknown>> = {};
  for (const key of KEY_ORDER) if (full[key] !== undefined) entry[key] = full[key];
  return entry as EndpointRegistryEntry;
}

function isLiteral(value: unknown): boolean {
  if (value === null || ["string", "number", "boolean"].includes(typeof value)) return true;
  if (Array.isArray(value)) return value.every(isLiteral);
  if (typeof value !== "object" || Object.getPrototypeOf(value) !== Object.prototype) return false;
  return Object.values(value as object).every(isLiteral);
}
