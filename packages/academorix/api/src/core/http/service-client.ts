import type Client from "../generated/encore-client";
import { SERVICE_CLIENTS } from "../generated/encore";
import { BaseClient, type BaseURL, type ClientOptions } from "../generated/encore/base";

/*
 * The generated Encore client with each service's code loaded on its first call
 * (cbc6fc6270:docs/plans/console-client-split-2026-11-12.md).
 *
 * `gen:client` writes one module per service (`generated/encore/<service>.ts`) and a loader table
 * (`SERVICE_CLIENTS`: `import()` per service; identity and config bundled with it). The routes keep
 * calling `c.enc.<service>.<method>(…)`: `enc.<service>` is a stand-in whose methods load the
 * service's module, build its `ServiceClient` once on the one shared `BaseClient` (the fetcher with
 * auth, retries, step-up and the Idempotency-Key header lives there, created once), and make the
 * call. Every generated method is `async`, so a caller sees the same promise it always did; a
 * failed load rejects the call like a failed request (`toApiError` makes it a network
 * `ApiError`), and the console's stale-chunk reload (`vite:preloadError`) still applies.
 */

/** A service's `ServiceClient` class, as the loader table hands it over. */
type ServiceClass = new (base: BaseClient) => object;
/** The loader table: a service name → its `ServiceClient` class, loaded on demand. */
export type ServiceLoaders = Readonly<Record<string, () => Promise<ServiceClass>>>;

/** Property reads that must not look like methods (promise / serializer / test-runner probes). */
const PROBES = new Set([
  "then",
  "catch",
  "finally",
  "toJSON",
  "constructor",
  "asymmetricMatch",
  "nodeType",
]);

/**
 * The Encore client for `target`, loading each service when it is first called. `loaders` defaults
 * to the generated table (tests pass their own).
 */
export function lazyEncoreClient(
  target: BaseURL,
  options: ClientOptions,
  loaders: ServiceLoaders = SERVICE_CLIENTS,
): Client {
  const base = new BaseClient(target, options);
  const has = (name: string) => Object.prototype.hasOwnProperty.call(loaders, name);

  /** One `ServiceClient` per service, built once its module is in; a failed load is retried next call. */
  const instances = new Map<string, Promise<object>>();
  const instance = (name: string): Promise<object> => {
    const ready = instances.get(name);
    if (ready) return ready;
    const load = loaders[name];
    if (!load) return Promise.reject(new TypeError(`No Encore service is called ${name}.`));
    // One retry at once: a dropped connection while the chunk was on its way.
    const made = load()
      .catch(() => load())
      .then((ServiceClient) => new ServiceClient(base));
    instances.set(name, made);
    made.catch(() => instances.delete(name));
    return made;
  };

  /** `enc.<service>`: each method read returns a function that loads the service, then calls it. */
  const stand = new Map<string, object>();
  const service = (name: string): object => {
    const known = stand.get(name);
    if (known) return known;
    const proxy = new Proxy(
      {},
      {
        get(_, method) {
          if (typeof method !== "string" || PROBES.has(method)) return undefined;
          return (...args: unknown[]) =>
            instance(name).then((client) => {
              const fn: unknown = Reflect.get(client, method);
              if (typeof fn !== "function")
                throw new TypeError(`The ${name} service has no method ${method}.`);
              return fn.apply(client, args);
            });
        },
      },
    );
    stand.set(name, proxy);
    return proxy;
  };

  // Typed as the generated `Client` its callers already use (types only: `encore-client` is never
  // loaded at runtime). The shape is the same for every call a route makes: a service, then an
  // async method; `with()` and the private fields of the eager `Client` are not offered. The keys
  // are the table's, read, tested and enumerated alike (`Object.keys(enc)` lists the services).
  const client = new Proxy(
    {},
    {
      get: (_, prop) => (typeof prop === "string" && has(prop) ? service(prop) : undefined),
      has: (_, prop) => typeof prop === "string" && has(prop),
      ownKeys: () => Object.keys(loaders),
      getOwnPropertyDescriptor: (_, prop) =>
        typeof prop === "string" && has(prop)
          ? { value: service(prop), enumerable: true, configurable: true, writable: false }
          : undefined,
    },
  );
  return client as Client; // Sound: every Client key lazily loads that service's own generated ServiceClient class (same shape); the key-equality test in service-client.test.ts pins the keys both ways.
}
