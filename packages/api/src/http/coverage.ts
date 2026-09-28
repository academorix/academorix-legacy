import type { AcademorixClient } from "../client";
import { DEFAULT_HTTP_SERVICES, HTTP_ROUTES, type HttpRoutes } from "./routes";

/*
 * Which contract methods the HTTP adapter serves from Encore and which still run on the
 * fixture. Derived from `HTTP_ROUTES` — nothing to keep in sync by hand except TASKS.md,
 * which `pnpm api:coverage --markdown` prints.
 */

/**
 * `http` — served by Encore with the given services switched on; `ready` — mapped to an
 * endpoint, but its service is still off (its read models are not all there yet);
 * `fixture` — no endpoint yet.
 */
export type Backing = "http" | "ready" | "fixture";

export interface CoverageRow {
  method: string;
  backing: Backing;
  /** `METHOD /path` for http / ready rows. */
  endpoint: string | null;
  service: string | null;
}

export interface CoverageReport {
  rows: readonly CoverageRow[];
  http: number;
  ready: number;
  fixture: number;
  total: number;
}

/** Session plumbing never has an endpoint of its own (Better Auth does sign-in). */
const SESSION_ONLY = new Set(["signIn", "signOut", "setToken", "me", "demoAccounts"]);

/**
 * @param client any `AcademorixClient` instance whose own keys are the contract's methods —
 * the fixture client is the complete one (`createFixtureClient({ latencyMs: 0 })`).
 */
export function apiCoverage(
  client: AcademorixClient,
  opts: { routes?: HttpRoutes; services?: readonly string[] | "all" } = {},
): CoverageReport {
  const routes = opts.routes ?? HTTP_ROUTES;
  const services = opts.services ?? DEFAULT_HTTP_SERVICES;
  const fx = client as unknown as Record<string, unknown>;
  const names = [
    ...new Set([
      ...Object.keys(fx).filter((k) => typeof fx[k] === "function"),
      ...Object.keys(routes),
    ]),
  ].sort();
  const rows = names.map((method): CoverageRow => {
    const route = SESSION_ONLY.has(method) ? undefined : routes[method as keyof AcademorixClient];
    if (!route) return { method, backing: "fixture", endpoint: null, service: null };
    const on = services === "all" || services.includes(route.service);
    return {
      method,
      backing: on ? "http" : "ready",
      endpoint: route.endpoint,
      service: route.service,
    };
  });
  const count = (b: Backing) => rows.filter((r) => r.backing === b).length;
  return {
    rows,
    http: count("http"),
    ready: count("ready"),
    fixture: count("fixture"),
    total: rows.length,
  };
}
