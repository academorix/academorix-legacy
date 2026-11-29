import { SESSION_METHODS } from "../generated/academorix-client";
import { DEFAULT_HTTP_SERVICES, HTTP_ROUTES, type HttpRoutes } from "./routes";

/*
 * Which contract methods the HTTP adapter serves from Encore and which are not available.
 * Derived from `HTTP_ROUTES` — nothing to keep in sync by hand
 * (`pnpm academorix api coverage --markdown` prints the table).
 */

/**
 * `http` — served by Encore with the given services switched on; `off` — mapped to an
 * endpoint, but its service is switched off (rejects with `NotAvailableError`); `none` — no
 * endpoint (session plumbing: signIn / signOut / setToken / demoAccounts).
 */
export type Backing = "http" | "off" | "none";

export interface CoverageRow {
  method: string;
  backing: Backing;
  /** `METHOD /path` for http / off rows. */
  endpoint: string | null;
  service: string | null;
}

export interface CoverageReport {
  rows: readonly CoverageRow[];
  http: number;
  off: number;
  none: number;
  total: number;
}

/** Session plumbing never has an endpoint of its own (Better Auth does sign-in). */
const SESSION_ONLY = new Set<string>(SESSION_METHODS);

/**
 * The report over the method map plus the session plumbing. Contract methods with no endpoint
 * at all aren't listed (the contract is a TypeScript interface — there is no runtime list of it
 * without an implementation); the client rejects them with `NotAvailableError` all the same.
 */
export function apiCoverage(
  opts: { routes?: HttpRoutes; services?: readonly string[] | "all" } = {},
): CoverageReport {
  const routes = opts.routes ?? HTTP_ROUTES;
  const services = opts.services ?? DEFAULT_HTTP_SERVICES;
  const names = [...new Set([...Object.keys(routes), ...SESSION_ONLY])].sort();
  const rows = names.map((method): CoverageRow => {
    // Read through a plain record: indexing by `keyof AcademorixClient` builds a union of every
    // route's type, which TypeScript refuses past ~1,000 methods (TS2590).
    const table = routes as unknown as Record<
      string,
      { service: string; endpoint: string } | undefined
    >;
    const route = SESSION_ONLY.has(method) ? undefined : table[method];
    if (!route) return { method, backing: "none", endpoint: null, service: null };
    const on = services === "all" || services.includes(route.service);
    return {
      method,
      backing: on || method === "me" ? "http" : "off",
      endpoint: route.endpoint,
      service: route.service,
    };
  });
  const count = (b: Backing) => rows.filter((r) => r.backing === b).length;
  return {
    rows,
    http: count("http"),
    off: count("off"),
    none: count("none"),
    total: rows.length,
  };
}
