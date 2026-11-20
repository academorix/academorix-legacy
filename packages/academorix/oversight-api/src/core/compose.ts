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
 *
 * The session goes live first. A fixture domain answers for the fixture's own sample official,
 * so it cannot sit behind a real session: with `session` on `http`, every other domain must be
 * on `http` too, and this refuses anything else.
 */
export function composeOversightApi(
  adapters: { fixture: OversightApi; http: OversightApi },
  switches: OversightSwitches = {},
): OversightApi {
  if (switches.session === "http") {
    const stray = OVERSIGHT_DOMAINS.filter((d) => switches[d] !== "http");
    if (stray.length)
      throw new Error(
        `Oversight data switches: the session is on http, so ${stray.join(", ")} cannot stay on the fixture adapter.`,
      );
  }
  const pick = (d: OversightDomain) => (switches[d] === "http" ? adapters.http : adapters.fixture);
  const out: Record<string, unknown> = {
    demo: pick("session").demo,
    buildSignInRedirect: pick("session").buildSignInRedirect,
  };
  for (const [method, domain] of Object.entries(OVERSIGHT_METHOD_DOMAINS)) {
    const source = pick(domain) as unknown as Record<string, (...a: unknown[]) => unknown>;
    out[method] = (...args: unknown[]) => source[method]!(...args);
  }
  return out as unknown as OversightApi & OversightCalls;
}
