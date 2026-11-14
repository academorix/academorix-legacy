import {
  OVERSIGHT_DOMAINS,
  OVERSIGHT_METHOD_DOMAINS,
  type OversightApi,
  type OversightCalls,
  type OversightDataSource,
  type OversightDomain,
} from "../contracts/api";

export type OversightSwitches = Partial<Record<OversightDomain, OversightDataSource>>;

/**
 * Reads the per-domain switches from an env-like record:
 * `VITE_OVERSIGHT_DATA_SESSION=http`. Anything else, or nothing, is `fixture`.
 */
export function readOversightSwitches(
  env: Readonly<Record<string, string | boolean | undefined>>,
  prefix = "VITE_OVERSIGHT_DATA_",
): Record<OversightDomain, OversightDataSource> {
  const out = {} as Record<OversightDomain, OversightDataSource>;
  for (const d of OVERSIGHT_DOMAINS)
    out[d] = env[`${prefix}${d.toUpperCase()}`] === "http" ? "http" : "fixture";
  return out;
}

/**
 * One client from two adapters: each call goes to the adapter its domain is switched to, so
 * screens go live one domain at a time. The demo extension exists only while the session domain
 * is on the fixture adapter.
 */
export function composeOversightApi(
  adapters: { fixture: OversightApi; http: OversightApi },
  switches: OversightSwitches = {},
): OversightApi {
  const pick = (d: OversightDomain) => (switches[d] === "http" ? adapters.http : adapters.fixture);
  const out: Record<string, unknown> = { demo: pick("session").demo };
  for (const [method, domain] of Object.entries(OVERSIGHT_METHOD_DOMAINS)) {
    const source = pick(domain) as unknown as Record<string, (...a: unknown[]) => unknown>;
    out[method] = (...args: unknown[]) => source[method]!(...args);
  }
  return out as unknown as OversightApi & OversightCalls;
}
