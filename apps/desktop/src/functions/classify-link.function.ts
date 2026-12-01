// Academorix file contract:
// Purpose: which links the desktop window loads, routes in-app, hands to the system browser or drops (port of src-tauri links.rs).
// Boundary: pure; only a path (plus query) ever leaves as an in-app route, never a host, scheme or fragment.
// Runtime: Electron main process.
// Governing contract: ADR 0251 (navigation guard), ADR 0014 (console and workspace hosts); apps/desktop/README.md.

import {
  APP_ORIGIN,
  CONSOLE_APEXES,
  NOT_THE_CONSOLE,
  PRODUCTION_SCHEME,
  STAGING_SCHEME,
} from "../constants/origin.constant.ts";

/** What the app does with a URL the window wants to go to (or open in a new window). */
export type Link =
  /** The app itself (app://console): let the window load it. */
  | { kind: "app" }
  /** A console link: show this in-app path, never load the remote page. */
  | { kind: "route"; path: string }
  /** Somewhere else on the web, or a mail / phone link: the system browser opens it. */
  | { kind: "external" }
  /** Anything else (file:, javascript:, data:, an unknown scheme): nothing happens. */
  | { kind: "drop" };

export interface LinkRules {
  /** This app's own URL scheme; the other channel's links are not ours. */
  scheme: string;
  /** The console apexes this build recognises. */
  apexes: readonly string[];
}

/** The scheme of the channel a bundle identifier names. */
export const schemeFor = (appId: string): string =>
  appId.endsWith(".staging") ? STAGING_SCHEME : PRODUCTION_SCHEME;

/** The apexes for a build: the fixed two plus `VITE_CONSOLE_APEX` when set. */
export function consoleApexes(extra: string | null): string[] {
  const out = [...CONSOLE_APEXES];
  const e = (extra ?? "").trim().toLowerCase();
  if (e && !out.includes(e)) out.push(e);
  return out;
}

function parse(raw: string): URL | null {
  try {
    return new URL(raw);
  } catch {
    return null;
  }
}

/** The app's own pages: app://console and the empty page a new window starts on. */
export function isAppOrigin(url: URL): boolean {
  if (url.href === "about:blank") return true;
  return url.origin === APP_ORIGIN || `${url.protocol}//${url.host}` === APP_ORIGIN;
}

function isSlug(label: string): boolean {
  return (
    label.length > 0 &&
    label.length <= 63 &&
    /^[a-z0-9-]+$/.test(label) &&
    !label.startsWith("-") &&
    !label.endsWith("-")
  );
}

/** `{ slug: null }` = the console itself, `{ slug }` = a workspace host, `null` = not ours. */
function consoleHost(rawHost: string, apexes: readonly string[]): { slug: string | null } | null {
  const host = rawHost.toLowerCase();
  if (apexes.includes(host)) return { slug: null };
  for (const apex of apexes) {
    const suffix = `.${apex}`;
    if (host.endsWith(suffix)) {
      const label = host.slice(0, -suffix.length);
      if (isSlug(label)) return { slug: label };
    }
  }
  if (!host.endsWith(".academorix.com")) return null;
  const label = host.slice(0, -".academorix.com".length);
  if (label === "app" || label === "auth") return { slug: null };
  if (NOT_THE_CONSOLE.includes(label)) return null;
  return isSlug(label) ? { slug: label } : null;
}

/** A path the console may be steered to: absolute, never protocol-relative, no backslash or control. */
export function safePath(path: string): boolean {
  if (!path.startsWith("/") || path.startsWith("//") || path.length > 2048) return false;
  return !hasControlOrBackslash(path);
}

/** A backslash or a control character (C0 or DEL) anywhere in `text`. */
export function hasControlOrBackslash(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c < 32 || c === 127 || c === 92) return true;
  }
  return false;
}

/** The in-app `path?query` for `raw`, or null when the link isn't one of ours. */
export function inAppPath(raw: string, rules: LinkRules): string | null {
  const url = parse(raw);
  if (!url) return null;
  const scheme = url.protocol.replace(/:$/, "");
  let workspace: string | null = null;
  let path: string;
  if (scheme === "https") {
    const host = consoleHost(url.hostname, rules.apexes);
    if (!host) return null;
    workspace = host.slug;
    path = url.pathname;
  } else if (scheme === rules.scheme) {
    const host = url.hostname.toLowerCase();
    if (!host && !url.pathname.startsWith("/")) {
      // academorix:athletes/1 (an opaque path)
      path = `/${url.pathname}`;
    } else {
      const ours = host ? consoleHost(host, rules.apexes) : null;
      if (ours) {
        workspace = ours.slug;
        path = url.pathname;
      } else if (!host) {
        path = url.pathname;
      } else {
        // academorix://athletes/456: the first segment sits in the host slot.
        path = `/${host}${url.pathname}`;
      }
    }
  } else {
    return null;
  }
  if (!path) path = "/";
  if (!safePath(path)) return null;
  const query = url.search.replace(/^\?/, "");
  const hasWorkspace = new URLSearchParams(query).has("workspace");
  if (query && workspace && !hasWorkspace) return `${path}?${query}&workspace=${workspace}`;
  if (!query && workspace) return `${path}?workspace=${workspace}`;
  if (query) return `${path}?${query}`;
  return path;
}

/** The desktop window only ever shows the console's own routes: see `Link`. */
export function classifyLink(raw: string, rules: LinkRules): Link {
  const url = parse(raw);
  if (!url) return { kind: "drop" };
  if (isAppOrigin(url)) return { kind: "app" };
  const path = inAppPath(raw, rules);
  if (path !== null) return { kind: "route", path };
  if ((url.protocol === "https:" || url.protocol === "http:") && url.hostname)
    return { kind: "external" };
  if (url.protocol === "mailto:" || url.protocol === "tel:") return { kind: "external" };
  return { kind: "drop" };
}
