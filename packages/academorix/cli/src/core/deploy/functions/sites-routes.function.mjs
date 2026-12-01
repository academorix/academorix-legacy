// The academy-websites zone checks of packages/academorix/cli/src/core/scripts/deploy/cf-host-routes.script.mjs (ACA-2095), as pure
// functions so they are tested without Cloudflare.
//
// Academy sites live on domains of their own (ADR-0021 §4, 25 Nov launch): `<slug>.academorix.site`
// (production Worker `academorix-sites`) and `<slug>.academorix.online` (staging Worker
// `academorix-sites-staging`), by the zone routes apps/sites/renderer/wrangler.jsonc creates on deploy.
// After a sites deploy, the environment's wildcard route must exist on its zone and point at its
// own Worker, and a slug host must answer from the sites Worker, never from a console (a wrong
// zone setting or a missing route would hand a slug host to something else).

/** Per environment: the zone, its wildcard route, the Worker it belongs to and a slug host to probe. */
export const SITES_ENVS = {
  prod: {
    zone: "academorix.site",
    pattern: "*.academorix.site/*",
    worker: "academorix-sites",
    // A label no academy has (a slug of 3 to 32 letters, digits and dashes): the sites Worker
    // answers an unknown academy with its own not-found page, which is all the check needs.
    probeHost: "routecheck.academorix.site",
  },
  staging: {
    // The internal hosts on this zone (360, pitch, design, brand, hub) keep their own, more
    // specific routes; the wildcard is the staging sites Worker's.
    zone: "academorix.online",
    pattern: "*.academorix.online/*",
    worker: "academorix-sites-staging",
    probeHost: "routecheck.academorix.online",
  },
};

/**
 * Problems with the zone's routes for one environment (empty = fine). `routes` are the zone's
 * Workers routes as the API lists them: `{ pattern, script }`.
 */
export function sitesRouteProblems(env, routes) {
  const want = SITES_ENVS[env];
  if (!want) return [`unknown sites environment "${env}" (prod or staging)`];
  const mine = routes.filter((r) => r.pattern === want.pattern);
  if (mine.length === 0) return [`missing zone route ${want.pattern} for Worker ${want.worker}`];
  const wrong = mine.filter((r) => r.script !== want.worker);
  return wrong.map(
    (r) => `zone route ${r.pattern} points at ${r.script ?? "no Worker"}, not ${want.worker}`,
  );
}

/**
 * What a probe of a slug host says (empty = fine). `res` is `{ status, appHeader, body }`; the
 * console marks every answer with `X-Academorix-App: console` and its sign-in page carries its
 * title. An unreachable host or a 5xx is a failure here: the Worker is meant to answer.
 */
export function sitesProbeProblems(host, res) {
  if (!res) return [`${host} did not answer`];
  if (res.appHeader === "console" || (res.body ?? "").includes("<title>Academorix Console"))
    return [`${host} answers from the console Worker (HTTP ${res.status})`];
  if (res.status >= 500) return [`${host} answers HTTP ${res.status}`];
  return [];
}
