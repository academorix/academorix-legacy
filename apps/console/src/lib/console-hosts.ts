/*
 * Where the console is served, per build environment — pure, no `import.meta`, so the Vite
 * bundle (`workspace-host.ts`) and the desktop build script (`scripts/desktop-config.mjs`,
 * Node) read the same rule.
 *
 * Workspaces live under the console's own host: `<slug>.console.academorix.com` (staging:
 * `<slug>.staging.console.academorix.com`), one wildcard certificate, no cookie sharing with the
 * marketing site. Which domain family that is (`.com` or a separate `.app`, REMAINING-TASKS 3.14)
 * is the owner's decision; once made, it is set with `VITE_CONSOLE_APEX` in the build env — no
 * code changes. The defaults below only apply when a build doesn't set it.
 */

export type ConsoleEnv = "production" | "staging" | "development";

const DEFAULT_APEX: Readonly<Record<ConsoleEnv, string>> = {
  production: "console.academorix.com",
  staging: "staging.console.academorix.com",
  development: "console.academorix.com",
};

/** `VITE_APP_ENV` as a console environment (`prod` / `stage` are accepted, anything else is development). */
export function normaliseConsoleEnv(raw: string | undefined): ConsoleEnv {
  const v = (raw ?? "").trim().toLowerCase();
  if (v === "production" || v === "prod") return "production";
  if (v === "staging" || v === "stage") return "staging";
  return "development";
}

const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/** A bare DNS name with at least two labels: no scheme, port, path or wildcard. */
export function isConsoleApex(s: string): boolean {
  const labels = s.split(".");
  return labels.length >= 2 && labels.every((l) => LABEL.test(l));
}

/**
 * The apex the console is served from for `rawEnv`: the explicit override when given (it must be a
 * bare host name, else this throws — a wrong value would silently mis-route every workspace link),
 * otherwise the per-environment default.
 */
export function resolveConsoleApex(rawEnv: string | undefined, override?: string): string {
  const o = (override ?? "").trim().toLowerCase();
  if (o) {
    if (!isConsoleApex(o))
      throw new Error(
        `VITE_CONSOLE_APEX must be a bare host name like console.example.com (got "${o}").`,
      );
    return o;
  }
  return DEFAULT_APEX[normaliseConsoleEnv(rawEnv)];
}

/** Hosts that are the console itself, not a workspace. */
const RESERVED = new Set([
  "www",
  "app",
  "console",
  "staging",
  "api",
  "admin",
  "auth",
  "static",
  "assets",
]);

export function isWorkspaceSlug(s: string): boolean {
  return LABEL.test(s) && !RESERVED.has(s);
}

/** The workspace slug in `host` (`elite.console.academorix.com` → `elite`) for `apex`, or null. */
export function workspaceFromHost(host: string, apex: string): string | null {
  const h = host.toLowerCase().replace(/:\d+$/, "");
  if (!h.endsWith(`.${apex}`)) return null;
  const label = h.slice(0, -(apex.length + 1));
  return !label.includes(".") && isWorkspaceSlug(label) ? label : null;
}

/** The workspace slug of an `https://<slug>.<apex>/…` link (a desktop deep link), or null. */
export function workspaceFromUrl(url: string, apex: string): string | null {
  try {
    const u = new URL(url);
    return u.protocol === "https:" ? workspaceFromHost(u.host, apex) : null;
  } catch {
    return null;
  }
}
