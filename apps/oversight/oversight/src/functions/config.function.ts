/*
 * The environment configuration of the app, read once and checked (README "Environment configuration"). Pure: it
 * takes the environment as an argument, so the node test runs it as it is and `lib/mode.ts` is the one place
 * that hands it `import.meta.env`.
 *
 * Nothing here is a secret. Every value is public configuration baked in at build time (a Vite `VITE_` variable);
 * a key, a token or a licence value never goes in one (a URL that carries one is a problem, below). The values
 * the Worker takes at run time (`API_ORIGIN`, `AUTH_ORIGIN`, `MAP_TILE_ORIGINS`, ...) are listed in the same table
 * so the README, the Worker and this file agree; `config.test.ts` fails when a variable here is not in the README.
 */

export type AppMode = "demo" | "production";

/** The CARTO public styles the demo and the first deployments use (no key); a later provider is one variable. */
export const DEFAULT_MAP_STYLES = {
  light: "https://basemaps.cartocdn.com/gl/positron-gl-style/style.json",
  dark: "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json",
} as const;

export interface AppConfig {
  mode: AppMode;
  /** The API's base: `/api` (the page's own host proxies it) or an https origin. */
  apiBaseUrl: string;
  /** The map's style documents (the tiles, glyphs and sprite they point to are named in the Worker's `MAP_TILE_ORIGINS`). */
  mapStyles: { light: string; dark: string };
  /** The build's id for support (the commit it was made from), or `dev`. */
  buildId: string;
  /** Public DSN of the error reporter, or `null`: without it nothing is reported (lib/error-reporting.ts). */
  reporterDsn: string | null;
}

/** What is wrong with the configuration: the variable's name only, never its value. */
export interface ConfigProblem {
  variable: string;
  reason:
    | "unknown_mode"
    | "not_a_url"
    | "not_https"
    | "carries_a_key"
    | "bad_build_id"
    | "not_a_dsn";
}

export type ConfigEnv = Readonly<Record<string, string | boolean | undefined>>;

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

/** A query parameter or a path word that says the URL carries a credential. */
const KEY_LIKE = /(^|[?&;/])(key|api[_-]?key|apikey|token|access[_-]?token|secret|signature|sig)=/i;

/** `/api`, or an `https:` origin with an optional path; `http:` only for a local address. */
function checkApiBase(value: string, strict: boolean): ConfigProblem["reason"] | null {
  if (value.startsWith("/") && !value.startsWith("//")) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return "not_a_url";
  }
  const local =
    /^(localhost|127\.0\.0\.1|\[::1\])$/.test(url.hostname) || url.hostname.endsWith(".localhost");
  if (url.protocol === "https:" || (url.protocol === "http:" && local && !strict)) return null;
  // A parsed address that is not an acceptable https one (http off a local host, ftp, ...) is `not_https`, as in `checkStyle`.
  return "not_https";
}

function checkStyle(value: string, strict: boolean): ConfigProblem["reason"] | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return "not_a_url";
  }
  if (url.protocol !== "https:") return strict || url.protocol !== "http:" ? "not_https" : null;
  if (KEY_LIKE.test(url.search) || url.username || url.password) return "carries_a_key";
  return null;
}

/**
 * The error reporter's DSN (`https://<public key>@<host>/<project>`): https (http only for a local address outside
 * production), a public key and a numeric project, nothing else. A DSN is public (it only lets a client send an
 * event); a legacy DSN with a secret key (`public:secret@`) is refused, so a secret never rides in a build.
 */
function checkDsn(value: string, strict: boolean): ConfigProblem["reason"] | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return "not_a_url";
  }
  const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && local && !strict))
    return "not_https";
  if (url.password) return "carries_a_key";
  if (!url.username || url.search || url.hash || !/^\/(?:[\w.-]+\/)*\d+$/.test(url.pathname))
    return "not_a_dsn";
  return null;
}

/**
 * The configuration and what is wrong with it. In production mode a problem is a failure at start (the page says
 * which variable); in the demo it is only returned, and the default stands.
 */
export function parseConfig(env: ConfigEnv): { config: AppConfig; problems: ConfigProblem[] } {
  const problems: ConfigProblem[] = [];
  const modeText = text(env.VITE_OVERSIGHT_MODE);
  // Unset is the demo for now; a word that is neither is a problem, and never silently the other mode.
  if (modeText !== "" && modeText !== "demo" && modeText !== "production")
    problems.push({ variable: "VITE_OVERSIGHT_MODE", reason: "unknown_mode" });
  const mode: AppMode = modeText === "production" ? "production" : "demo";
  const strict = mode === "production";

  let apiBaseUrl = text(env.VITE_OVERSIGHT_API_URL) || "/api";
  const apiProblem = checkApiBase(apiBaseUrl, strict);
  if (apiProblem) {
    problems.push({ variable: "VITE_OVERSIGHT_API_URL", reason: apiProblem });
    apiBaseUrl = "/api";
  }

  const mapStyles = { ...DEFAULT_MAP_STYLES } as { light: string; dark: string };
  for (const [variable, side] of [
    ["VITE_OVERSIGHT_MAP_STYLE_LIGHT", "light"],
    ["VITE_OVERSIGHT_MAP_STYLE_DARK", "dark"],
  ] as const) {
    const value = text(env[variable]);
    if (value === "") continue;
    const problem = checkStyle(value, strict);
    if (problem) problems.push({ variable, reason: problem });
    else mapStyles[side] = value;
  }

  let buildId = text(env.VITE_OVERSIGHT_BUILD_ID) || "dev";
  // A short, plain id: it is printed on error pages and sent to support, so it never carries anything else.
  if (!/^[A-Za-z0-9._-]{1,40}$/.test(buildId)) {
    problems.push({ variable: "VITE_OVERSIGHT_BUILD_ID", reason: "bad_build_id" });
    buildId = "dev";
  }

  // The reporter's DSN: unset reports nothing; a wrong one is a problem and reports nothing either.
  let reporterDsn: string | null = text(env.VITE_OVERSIGHT_SENTRY_DSN) || null;
  const dsnProblem = reporterDsn ? checkDsn(reporterDsn, strict) : null;
  if (dsnProblem) {
    problems.push({ variable: "VITE_OVERSIGHT_SENTRY_DSN", reason: dsnProblem });
    reporterDsn = null;
  }
  return {
    config: { mode, apiBaseUrl, mapStyles, buildId, reporterDsn },
    problems,
  };
}

/** The host a style comes from, for the page that says where the tiles are served. */
export function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "";
  }
}

export interface ConfigVariable {
  name: string;
  /** `build`: a Vite variable, baked in when the app is built. `worker`: a Worker binding, read at run time. */
  where: "build" | "worker";
  /** Whether a deployment must set it (production). */
  required: boolean;
  /** Always `false`: nothing in this table is a secret; the optional secret binding is named in `secretNames`. */
  secret: false;
  default: string;
  purpose: string;
}

/** Every variable the app and its Worker read. The README's "Environment configuration" lists the same names. */
export const CONFIG_VARIABLES: readonly ConfigVariable[] = [
  {
    name: "VITE_OVERSIGHT_MODE",
    where: "build",
    required: true,
    secret: false,
    default: "demo",
    purpose:
      "`demo` (the beta on sample data) or `production` (no demo menu, no sample world, no beta pages)",
  },
  {
    name: "VITE_OVERSIGHT_API_URL",
    where: "build",
    required: false,
    secret: false,
    default: "/api",
    purpose: "the API's base; `/api` is the page's own host proxying it (the Worker)",
  },
  {
    name: "VITE_OVERSIGHT_MAP_STYLE_LIGHT",
    where: "build",
    required: false,
    secret: false,
    default: DEFAULT_MAP_STYLES.light,
    purpose: "the light map style document (https, no key in the URL)",
  },
  {
    name: "VITE_OVERSIGHT_MAP_STYLE_DARK",
    where: "build",
    required: false,
    secret: false,
    default: DEFAULT_MAP_STYLES.dark,
    purpose: "the dark map style document (https, no key in the URL)",
  },
  {
    name: "VITE_OVERSIGHT_BUILD_ID",
    where: "build",
    required: false,
    secret: false,
    default: "the commit's short id, else dev",
    purpose:
      "the build id support asks for (vite.config.ts fills it from OVERSIGHT_BUILD_ID or GITHUB_SHA)",
  },
  {
    name: "VITE_OVERSIGHT_SENTRY_DSN",
    where: "build",
    required: false,
    secret: false,
    default: "unset",
    purpose:
      "the public DSN of the error reporter (lib/sentry.ts, ADR 0008: no personal data); unset reports nothing",
  },
  {
    name: "API_ORIGIN",
    where: "worker",
    required: true,
    secret: false,
    default: "none",
    purpose: "the Encore API the proxy forwards to",
  },
  {
    name: "AUTH_ORIGIN",
    where: "worker",
    required: true,
    secret: false,
    default: "none",
    purpose: "the Academorix sign-in host the browser is sent to",
  },
  {
    name: "ENVIRONMENT",
    where: "worker",
    required: true,
    secret: false,
    default: "local",
    purpose:
      "`local`, `demo`, `staging` or `production`; `demo` is never indexed and never serves a public page to search",
  },
  {
    name: "BUILD_ID",
    where: "worker",
    required: false,
    secret: false,
    default: "unset",
    purpose:
      "sent as `X-Oversight-Build` on every response, so support can tell which build answered",
  },
  {
    name: "MAP_TILE_ORIGINS",
    where: "worker",
    required: false,
    secret: false,
    default: "https://basemaps.cartocdn.com https://tiles.basemaps.cartocdn.com",
    purpose:
      "the origins the map's style, tiles, glyphs and sprite come from (CSP connect-src and img-src)",
  },
  {
    name: "OBJECT_STORE_ORIGIN",
    where: "worker",
    required: false,
    secret: false,
    default: "unset",
    purpose:
      "the object store's origin that signed file links point to (CSP connect-src); unset names none",
  },
  {
    name: "ERROR_REPORTER_ORIGIN",
    where: "worker",
    required: false,
    secret: false,
    default: "unset",
    purpose:
      "the origin of the error reporter's DSN host (CSP connect-src); set it with VITE_OVERSIGHT_SENTRY_DSN, unset names none",
  },
  {
    name: "EDGE_WORKER_SHARED_SECRET",
    where: "worker",
    required: false,
    secret: false,
    default: "unset",
    purpose:
      "name of the optional secret binding (the owner sets it through Infisical); never a value in a file",
  },
];
