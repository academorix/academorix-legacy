// The host → app table of the edge Worker (ACA-2088). One module, pure data plus pure functions, so
// the Worker (src/main.ts), its tests and the deploy scripts (packages/academorix/cli/src/core/scripts/deploy/cf-edge-routes.script.mjs,
// packages/academorix/cli/src/core/scripts/deploy/edge-host-check.script.mjs) all read the same table. Runbook: apps/academorix/docs/src/internal/runbooks/edge.md.
//
// Staging and production differ only in which table they read (`EDGE_ENV` in wrangler.jsonc).
// Which hosts the edge actually OWNS on the zone is a separate, per-environment list
// (src/functions/owned.function.ts): a host is moved to the edge by adding its route pattern there, and moved back by
// taking it out.
//
// Erasable TypeScript only (no enums, no parameter properties): Node runs this file as it is.

/** The apps behind the edge, each reached through a service binding of the same upper-case name. */
export type AppKey = "console" | "docs" | "ops" | "web" | "sites" | "oversight" | "pitch";

export type EdgeEnv = "staging" | "production";

export const EDGE_ENVS: readonly EdgeEnv[] = ["staging", "production"];

/** Service binding name per app (wrangler.jsonc `services[].binding`). */
export const BINDINGS: Readonly<Record<AppKey, string>> = {
  console: "CONSOLE",
  docs: "DOCS",
  ops: "OPS",
  web: "WEB",
  sites: "SITES",
  oversight: "OVERSIGHT",
  pitch: "PITCH",
};

/**
 * Apps of the host table whose Worker does not exist in an environment yet (ACA-2088, the staging
 * deploy fix of 29 Nov: `academorix-oversight-staging` is not in the account). Wrangler binds nothing
 * for them (a service binding to a Worker that is missing fails the whole deploy), src/owned.ts
 * attaches no route for their hosts, and a request that still reaches the edge for one is answered
 * with the branded 404 (src/index.ts `bindingOf`). Bringing one back, once its Worker is deployed, is
 * one change: its binding in workers/platform/edge/wrangler.jsonc, its route in src/owned.ts, its matrix row and
 * browser spec in workers/platform/edge/src/__tests__, and its name out of this list. src/edge.test.ts pins all of it.
 */
export const PENDING_WORKERS: Readonly<Record<EdgeEnv, readonly AppKey[]>> = {
  production: [],
  staging: ["oversight"],
};

/** The edge Worker's own name per environment (wrangler.jsonc). */
export const EDGE_WORKER: Readonly<Record<EdgeEnv, string>> = {
  staging: "academorix-edge-staging",
  production: "academorix-edge",
};

export const ZONE = "academorix.com";

/**
 * Hosts that stay OUT of the edge, in every environment (ACA-2088, owner 29 Nov): `api.` and
 * `staging.api.` are Encore's gateway (DNS-only, never through a Worker), `downloads.`, `assets.`
 * and `investors.` are served by their own Workers or buckets. The edge never owns a route for them
 * (`ROUTES` lists each with `excluded: true`, no Worker to fall back to), and a request for one that
 * still reaches the edge is answered 404, never handed to an app and never to the console's
 * academy-host catch-all. workers/platform/edge/wrangler.jsonc names the same list (`EDGE_EXCLUDED_HOSTS`);
 * edge.test.ts keeps the two in step.
 */
export const EXCLUDED_HOSTS: readonly string[] = [
  "api.academorix.com",
  "staging.api.academorix.com",
  "downloads.academorix.com",
  "assets.academorix.com",
  "investors.academorix.com",
];

export interface HostTable {
  /** Exact hosts → app. */
  readonly exact: Readonly<Record<string, AppKey>>;
  /**
   * `<one label><join><suffix>` → app (academy websites). `join` "." (the default) is the
   * `*.<suffix>` family, a host one level under `suffix`; `join` "-" is the single-level
   * `*-<suffix>` family (`<slug>-sites-staging.academorix.com`, ACA-2171), which the Universal SSL
   * certificate for `*.academorix.com` covers.
   */
  readonly families: readonly {
    readonly suffix: string;
    readonly app: AppKey;
    readonly join?: "." | "-";
  }[];
  /** Hosts that answer a permanent redirect (301) to another host, path and query kept: `docs.` → `help.`. */
  readonly redirects: Readonly<Record<string, string>>;
  /** Hosts that stay out of the edge (EXCLUDED_HOSTS): 404 from the edge if one ever arrives. */
  readonly excluded: readonly string[];
  /**
   * Hosts nobody serves yet: 404 from the edge itself (support, crm, errors until their apps exist;
   * Oversight in production until after launch).
   */
  readonly reserved: readonly string[];
  /**
   * Any other single label under the zone (`<slug>.academorix.com`) → this app, which decides
   * academy slug / slug move / reserved label itself, exactly as the console's catch-all route
   * does today. null = 404.
   */
  readonly slugApp: AppKey | null;
  /**
   * Hosts outside the zone (an academy's own domain, Cloudflare for SaaS) → this app by default;
   * the optional lookup (src/main.ts, `CUSTOM_HOST_LOOKUP`) can send a verified website domain to
   * the sites app instead. null = 404.
   */
  readonly customDomains: AppKey | null;
}

export const TABLES: Readonly<Record<EdgeEnv, HostTable>> = {
  production: {
    exact: {
      // The landing (apex + www; the app redirects www to the apex).
      "academorix.com": "web",
      "www.academorix.com": "web",
      // The console's own hosts (ADR 0014 §1, owner 25 Nov): console., auth., go. (links). The
      // retired app. is left to the console Worker's own Custom Domain, which 301s it to console.
      "auth.academorix.com": "console",
      "console.academorix.com": "console",
      "go.academorix.com": "console",
      // The apps store (ACA-2603, CTO: a route group of apps/academorix/landing served on this host).
      "apps.academorix.com": "web",
      "help.academorix.com": "docs",
      "ops.academorix.com": "ops",
      "pitch.academorix.com": "pitch",
    },
    // docs. is the help centre's old name: a permanent redirect to help.
    redirects: { "docs.academorix.com": "help.academorix.com" },
    excluded: EXCLUDED_HOSTS,
    // Academy websites: the interim apex `<slug>.sites.academorix.com` (ADR-0021 §4 amendment) and
    // their own domain `<slug>.academorix.site` (ACA-2095).
    families: [
      { suffix: "sites.academorix.com", app: "sites" },
      { suffix: "academorix.site", app: "sites" },
    ],
    // ACA-2119 (support, Zoho Desk) and ACA-2121 (errors, GlitchTip); crm until its app
    // exists. Oversight is "Beta, by invitation": no production Worker, no binding (owner 29 Nov), so
    // its hosts answer the branded 404, never the console's catch-all. The staging hosts belong to the
    // staging edge: the production edge never serves them, even as a slug.
    reserved: [
      "support.academorix.com",
      "crm.academorix.com",
      "errors.academorix.com",
      "oversight-demo.academorix.com",
      "oversight.academorix.com",
      "staging.academorix.com",
      "apps-staging.academorix.com",
      "oversight-staging.academorix.com",
    ],
    slugApp: "console",
    customDomains: "console",
  },
  staging: {
    exact: {
      "staging.academorix.com": "web",
      "staging.console.academorix.com": "console",
      "staging.help.academorix.com": "docs",
      "staging.ops.academorix.com": "ops",
      // The apps store and Oversight (staging only), one label under the zone like the staging
      // sites (ACA-2171): Universal SSL covers `<name>-staging.academorix.com`, a two-level
      // `staging.<name>` host would need its own certificate. Oversight has no production host, and
      // its staging Worker is missing (PENDING_WORKERS): the host stays in the table, has no binding,
      // and answers the branded 404 until the Worker is deployed.
      "apps-staging.academorix.com": "web",
      "oversight-staging.academorix.com": "oversight",
    },
    redirects: {},
    excluded: EXCLUDED_HOSTS,
    // ACA-2171 (CTO decision 26 Nov): staging academy sites on the single-level host
    // `<slug>-sites-staging.academorix.com`, covered by the Universal SSL `*.academorix.com`
    // certificate. The two-level `<slug>.sites-staging.academorix.com` never had a certificate (no
    // TLS handshake); it stays in the table only so its retired route resolves (ROUTES below).
    families: [
      { suffix: "sites-staging.academorix.com", app: "sites", join: "-" },
      { suffix: "sites-staging.academorix.com", app: "sites" },
    ],
    reserved: [],
    // Staging has no host map (the staging console's APEX is ""): no slug hosts, no custom domains.
    slugApp: null,
    customDomains: null,
  },
};

export type Resolution =
  | { readonly kind: "app"; readonly app: AppKey; readonly binding: string }
  | { readonly kind: "slug"; readonly app: AppKey; readonly binding: string }
  | { readonly kind: "custom"; readonly app: AppKey; readonly binding: string }
  /** A permanent redirect to `to` (a host of the same zone), path and query kept. */
  | { readonly kind: "redirect"; readonly to: string }
  | { readonly kind: "reserved" }
  | { readonly kind: "excluded" }
  | { readonly kind: "unknown" };

/** Lower case, no port, no trailing dot. */
export function normaliseHost(host: string): string {
  let h = host.trim().toLowerCase();
  if (h.startsWith("[")) return h; // an IPv6 literal is never ours
  const colon = h.lastIndexOf(":");
  if (colon > -1) h = h.slice(0, colon);
  return h.replace(/\.$/, "");
}

const app = (kind: "app" | "slug" | "custom", key: AppKey): Resolution => ({
  kind,
  app: key,
  binding: BINDINGS[key],
});

/**
 * Ours or local: never a custom domain. A COPY of `PLATFORM_SUFFIXES` in `@academorix/domain`
 * (packages/academorix/domain/src/core/platform/platform-hosts.ts, ACA-3137 FLAG 9), the one source of
 * truth: this Worker imports no workspace package. runway.yaml `platformSuffixes` (the generated
 * table) carries it too; edge.test.ts fails when either differs from the source.
 */
export const PLATFORM_SUFFIXES: readonly string[] = [
  "academorix.com",
  "academorix.app",
  "academorix.dev",
  "academorix.online",
  "academorix.site",
  "workers.dev",
  "localhost",
];

/** A label an academy slug or a website slug can be (ADR 0014 §2). */
const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/** RFC 3492 section 6.4: the largest value any running number may reach (a 32-bit signed int). */
const PUNY_MAX_INT = 0x7fffffff;

/**
 * One punycode label (`xn--…`) back to Unicode (RFC 3492); the label itself if it is not valid.
 * Never throws: a label longer than 63 characters, a digit sequence that would overflow (RFC 3492
 * section 6.4: without the check the numbers become Infinity or NaN, and `String.fromCodePoint`
 * throws a RangeError inside the edge's request path), or a code point outside Unicode is not
 * decoded and the label comes back as it was.
 */
export function punycodeLabel(label: string): string {
  if (!/^xn--/i.test(label) || label.length > 63) return label;
  const s = label.slice(4).toLowerCase();
  const adapt = (delta: number, points: number, first: boolean) => {
    delta = first ? Math.floor(delta / 700) : delta >> 1;
    delta += Math.floor(delta / points);
    let k = 0;
    for (; delta > 455; k += 36) delta = Math.floor(delta / 35);
    return k + Math.floor((36 * delta) / (delta + 38));
  };
  const dash = s.lastIndexOf("-");
  const out: string[] = dash > 0 ? Array.from(s.slice(0, dash)) : [];
  let n = 128;
  let i = 0;
  let bias = 72;
  for (let p = dash > 0 ? dash + 1 : 0; p < s.length;) {
    const old = i;
    for (let w = 1, k = 36; ; k += 36) {
      if (p >= s.length) return label;
      const c = s.charCodeAt(p++);
      const digit = c >= 48 && c <= 57 ? c - 22 : c >= 97 && c <= 122 ? c - 97 : 36;
      if (digit >= 36) return label;
      if (digit > Math.floor((PUNY_MAX_INT - i) / w)) return label;
      i += digit * w;
      const t = k <= bias ? 1 : k >= bias + 26 ? 26 : k - bias;
      if (digit < t) break;
      if (w > Math.floor(PUNY_MAX_INT / (36 - t))) return label;
      w *= 36 - t;
    }
    bias = adapt(i - old, out.length + 1, old === 0);
    if (Math.floor(i / (out.length + 1)) > PUNY_MAX_INT - n) return label;
    n += Math.floor(i / (out.length + 1));
    i %= out.length + 1;
    if (n > 0x10ffff) return label;
    out.splice(i++, 0, String.fromCodePoint(n));
  }
  return out.join("");
}

/** Letters of other scripts and digits that pass for the Latin ones in "academorix" (UTS #39). */
const CONFUSABLE: Readonly<Record<string, string>> = {
  "\u0430": "a",
  "\u0251": "a",
  "\u03b1": "a",
  "\u0250": "a",
  "\u0441": "c",
  "\u03f2": "c",
  "\u1d04": "c",
  "\u0501": "d",
  "\u0257": "d",
  "\u0435": "e",
  "\u0454": "e",
  "\u04bd": "e",
  "\u212e": "e",
  "\u0456": "i",
  "\u0131": "i",
  "\u03b9": "i",
  "\u0269": "i",
  "\u04cf": "i",
  "1": "i",
  "\u043c": "m",
  "\u1d0d": "m",
  "\u0271": "m",
  "\u043e": "o",
  "\u03bf": "o",
  "\u0585": "o",
  "\u1d0f": "o",
  "0": "o",
  "\u0433": "r",
  "\u1d26": "r",
  "\u0445": "x",
  "\u03c7": "x",
};

/**
 * Is `host` (outside our domains) dressed up as ours: `academorix.com.evil.com`,
 * `evilacademorix.com`, `acad\u0435morix.com` (xn--…)? Accents dropped, look-alike letters mapped,
 * `rn` read as `m`, separators ignored.
 */
export function looksLikeUs(host: string): boolean {
  const skeleton = host
    .split(".")
    .map(punycodeLabel)
    .join("")
    .normalize("NFKD")
    // marks and the characters that draw nothing (zero-width, soft hyphen, bidi controls)
    .replace(/[\p{M}\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff]/gu, "")
    .toLowerCase()
    .replace(/./gsu, (ch) => CONFUSABLE[ch] ?? ch)
    .replace(/[^a-z]/g, "")
    .replace(/rn/g, "m");
  return skeleton.includes("academorix");
}

/** Which app serves `host` in this table. Pure: no lookup, no I/O. */
export function resolveHost(rawHost: string, table: HostTable): Resolution {
  const host = normaliseHost(rawHost);
  if (!host || host.startsWith("[") || /^[\d.]+$/.test(host)) return { kind: "unknown" };
  if (table.excluded.includes(host)) return { kind: "excluded" };
  if (table.reserved.includes(host)) return { kind: "reserved" };
  const exact = table.exact[host];
  if (exact) return app("app", exact);
  const to = table.redirects[host];
  if (to) return { kind: "redirect", to };
  for (const f of table.families) {
    const tail = `${f.join ?? "."}${f.suffix}`;
    if (!host.endsWith(tail)) continue;
    const label = host.slice(0, -tail.length);
    return LABEL.test(label) ? app("app", f.app) : { kind: "unknown" };
  }
  if (host === ZONE || host.endsWith(`.${ZONE}`)) {
    if (host === ZONE) return { kind: "unknown" };
    const label = host.slice(0, -(ZONE.length + 1));
    // One label: an academy host. Deeper unknown hosts (a.b.academorix.com) have no app and no
    // certificate: 404.
    if (table.slugApp && LABEL.test(label)) return app("slug", table.slugApp);
    return { kind: "unknown" };
  }
  // Our other domains, workers.dev and localhost are never an academy's domain (the console's
  // PLATFORM_SUFFIXES, apps/academorix/console/src/worker/custom-host.ts).
  if (!host.includes(".") || PLATFORM_SUFFIXES.some((s) => host === s || host.endsWith(`.${s}`)))
    return { kind: "unknown" };
  // A look-alike of ours is never an academy's domain: it must not borrow the console's sign-in.
  if (looksLikeUs(host)) return { kind: "unknown" };
  return table.customDomains ? app("custom", table.customDomains) : { kind: "unknown" };
}

/**
 * A zone route the edge can own, with what it falls back to when the host is taken off the edge
 * (src/functions/owned.function.ts): `fallback: null` = a route with NO Worker, so the app's own Custom Domain serves
 * the host again (the ACA-2032 exclusion); a Worker name = that Worker gets the route back.
 * `probe` is the host the post-move check requests; `expect` what it must answer.
 */
export interface EdgeRoute {
  readonly pattern: string;
  readonly fallback: string | null;
  readonly probe: string;
  readonly expect: "2xx-3xx" | "404" | "below-500";
  /**
   * A route the edge must never own again (ACA-2171: a host no certificate covers). It stays listed
   * only so packages/academorix/cli/src/core/scripts/deploy/cf-edge-routes.script.mjs hands it back to `fallback` if it still points at the
   * edge; src/functions/owned.function.ts never names it.
   */
  readonly retired?: true;
  /**
   * A host that stays OUT of the edge (EXCLUDED_HOSTS): listed so cf-edge-routes hands the route back
   * to no Worker if it ever points at the edge; src/owned.ts never names it.
   */
  readonly excluded?: true;
  /**
   * The zone the pattern lives on when it is not ZONE (`*.academorix.site/*`). cf-edge-routes only
   * manages ZONE, so such a pattern is declared and tested here but never owned until it learns the
   * other zone (src/owned.ts must not name it).
   */
  readonly zone?: string;
}

export const ROUTES: Readonly<Record<EdgeEnv, readonly EdgeRoute[]>> = {
  production: [
    // Move order (runbook): help → sites → console + website (+ ops, pitch, go, apps, docs, reserved).
    // Oversight has no production route: no Worker, no binding until after launch (owner 29 Nov);
    // its hosts are `reserved` in the table and the catch-all hands them to the edge's 404.
    {
      pattern: "help.academorix.com/*",
      fallback: null,
      probe: "help.academorix.com",
      expect: "2xx-3xx",
    },
    {
      pattern: "*.sites.academorix.com/*",
      fallback: "academorix-sites",
      // No academy has this slug: the sites Worker answers its own 404 page.
      probe: "edge-check.sites.academorix.com",
      expect: "below-500",
    },
    // Academy websites on their own domain (ACA-2095): the sites Worker's zone route on the
    // academorix.site zone, not this one.
    {
      pattern: "*.academorix.site/*",
      fallback: "academorix-sites",
      probe: "edge-check.academorix.site",
      expect: "below-500",
      zone: "academorix.site",
    },
    { pattern: "academorix.com/*", fallback: null, probe: "academorix.com", expect: "2xx-3xx" },
    {
      pattern: "www.academorix.com/*",
      fallback: null,
      probe: "www.academorix.com",
      expect: "2xx-3xx",
    },
    {
      pattern: "auth.academorix.com/*",
      fallback: null,
      probe: "auth.academorix.com",
      expect: "2xx-3xx",
    },
    {
      pattern: "console.academorix.com/*",
      fallback: null,
      probe: "console.academorix.com",
      expect: "2xx-3xx",
    },
    // go. has no Custom Domain: the console's catch-all serves it today, so it falls back to the console.
    {
      pattern: "go.academorix.com/*",
      fallback: "academorix-console",
      probe: "go.academorix.com",
      expect: "2xx-3xx",
    },
    {
      pattern: "ops.academorix.com/*",
      fallback: null,
      probe: "ops.academorix.com",
      expect: "2xx-3xx",
    },
    {
      pattern: "pitch.academorix.com/*",
      fallback: null,
      probe: "pitch.academorix.com",
      expect: "2xx-3xx",
    },
    // The help centre's old name: the docs Worker's Custom Domain, answered by the edge as a 301 to help.
    {
      pattern: "docs.academorix.com/*",
      fallback: null,
      probe: "docs.academorix.com",
      expect: "2xx-3xx",
    },
    // The apps store (ACA-2603): a route group of the landing Worker, which holds the host as its own
    // Custom Domain (apps/academorix/landing/wrangler.jsonc), so a route handed back goes to no Worker and that
    // Custom Domain serves it. Below 500, not 2xx: production answers 404 until the owner opens the
    // store (APPS_STORE_IN_PRODUCTION in apps/academorix/landing/src/functions/apps-store/hosts.function.mjs).
    {
      pattern: "apps.academorix.com/*",
      fallback: null,
      probe: "apps.academorix.com",
      expect: "below-500",
    },
    {
      pattern: "support.academorix.com/*",
      fallback: "academorix-console",
      probe: "support.academorix.com",
      expect: "404",
    },
    {
      pattern: "crm.academorix.com/*",
      fallback: "academorix-console",
      probe: "crm.academorix.com",
      expect: "404",
    },
    {
      pattern: "errors.academorix.com/*",
      fallback: "academorix-console",
      probe: "errors.academorix.com",
      expect: "404",
    },
    // Hosts that stay out of the edge (EXCLUDED_HOSTS): never owned, handed back to no Worker.
    {
      pattern: "api.academorix.com/*",
      fallback: null,
      probe: "api.academorix.com",
      expect: "below-500",
      excluded: true,
    },
    {
      pattern: "staging.api.academorix.com/*",
      fallback: null,
      probe: "staging.api.academorix.com",
      expect: "below-500",
      excluded: true,
    },
    {
      pattern: "downloads.academorix.com/*",
      fallback: null,
      probe: "downloads.academorix.com",
      expect: "below-500",
      excluded: true,
    },
    {
      pattern: "assets.academorix.com/*",
      fallback: null,
      probe: "assets.academorix.com",
      expect: "below-500",
      excluded: true,
    },
    {
      pattern: "investors.academorix.com/*",
      fallback: null,
      probe: "investors.academorix.com",
      expect: "below-500",
      excluded: true,
    },
    // The console's two catch-alls, last: academy slug hosts and academies' own domains.
    {
      pattern: "*.academorix.com/*",
      fallback: "academorix-console",
      // An unused slug: the console answers its sign-in page (2xx/3xx).
      probe: "edge-check.academorix.com",
      expect: "2xx-3xx",
    },
    {
      pattern: "*/*",
      fallback: "academorix-console",
      probe: "console.academorix.com",
      expect: "2xx-3xx",
    },
  ],
  staging: [
    {
      pattern: "staging.help.academorix.com/*",
      fallback: null,
      probe: "staging.help.academorix.com",
      expect: "2xx-3xx",
    },
    // ACA-2171: staging academy sites, one label under the zone (`<slug>-sites-staging`), so
    // Universal SSL covers them. No academy has the probe slug: the sites Worker answers its 404.
    // A leading-wildcard pattern, more specific than production's `*.academorix.com/*`, so it wins.
    {
      pattern: "*-sites-staging.academorix.com/*",
      fallback: "academorix-sites-staging",
      probe: "edge-check-sites-staging.academorix.com",
      expect: "below-500",
    },
    // Retired by ACA-2171: two levels deep, no certificate covers it (the TLS handshake fails).
    // Never owned again (src/functions/owned.function.ts); listed so cf-edge-routes hands the route back to the sites
    // Worker instead of leaving it on the edge. The owner deletes the route (apps/academorix/docs/src/internal/runbooks/edge.md).
    {
      pattern: "*.sites-staging.academorix.com/*",
      fallback: "academorix-sites-staging",
      probe: "edge-check.sites-staging.academorix.com",
      expect: "below-500",
      retired: true,
    },
    {
      pattern: "staging.ops.academorix.com/*",
      fallback: null,
      probe: "staging.ops.academorix.com",
      expect: "2xx-3xx",
    },
    {
      pattern: "staging.console.academorix.com/*",
      fallback: null,
      probe: "staging.console.academorix.com",
      expect: "2xx-3xx",
    },
    {
      pattern: "staging.academorix.com/*",
      fallback: null,
      probe: "staging.academorix.com",
      expect: "2xx-3xx",
    },
    // The apps store and Oversight, staging only. One label under the zone, so Universal SSL and the
    // proxied `*.academorix.com` record cover them (no DNS change). The Worker named as fallback is the
    // app's own staging Worker (apps/academorix/landing; apps/oversight once its Worker exists).
    {
      pattern: "apps-staging.academorix.com/*",
      fallback: "academorix-web-staging",
      probe: "apps-staging.academorix.com",
      expect: "2xx-3xx",
    },
    // Oversight's staging Worker does not exist yet (PENDING_WORKERS): the route is catalogued, never
    // attached (src/owned.ts), and handed back to NO Worker if it ever points at the edge, never to a
    // Worker that is not in the account. Once the Worker exists the fallback is `academorix-oversight-staging`.
    {
      pattern: "oversight-staging.academorix.com/*",
      fallback: null,
      probe: "oversight-staging.academorix.com",
      expect: "below-500",
    },
    // Hosts that stay out of the edge (EXCLUDED_HOSTS).
    {
      pattern: "api.academorix.com/*",
      fallback: null,
      probe: "api.academorix.com",
      expect: "below-500",
      excluded: true,
    },
    {
      pattern: "staging.api.academorix.com/*",
      fallback: null,
      probe: "staging.api.academorix.com",
      expect: "below-500",
      excluded: true,
    },
    {
      pattern: "downloads.academorix.com/*",
      fallback: null,
      probe: "downloads.academorix.com",
      expect: "below-500",
      excluded: true,
    },
    {
      pattern: "assets.academorix.com/*",
      fallback: null,
      probe: "assets.academorix.com",
      expect: "below-500",
      excluded: true,
    },
    {
      pattern: "investors.academorix.com/*",
      fallback: null,
      probe: "investors.academorix.com",
      expect: "below-500",
      excluded: true,
    },
  ],
};

/** The host part of a route pattern (`*.sites.academorix.com/*` → `*.sites.academorix.com`). */
export const patternHost = (pattern: string): string => pattern.replace(/\/.*$/, "");
