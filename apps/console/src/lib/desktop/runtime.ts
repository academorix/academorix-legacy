/*
 * Which build this is (docs/adr/0025, spec 059). The console is one codebase: the web build and the
 * Tauri build differ only in what this constant says.
 *
 *   IS_DESKTOP_BUILD  a build-time literal (`VITE_TARGET=desktop`, which `tauri.conf.json`'s
 *                     before-build / before-dev commands set: `pnpm build:desktop`,
 *                     `pnpm dev:desktop`), so the web bundle drops every branch behind it (the
 *                     connection banner). The build also drops the service worker: a webview on a
 *                     custom scheme has none, and the Tauri updater replaces the PWA's.
 *
 * What the page can do natively is `../desktop.ts` and `../desktop-shell.ts` (the shell's commands)
 * and `../desktop-auth.ts` (sign-in); this only tells a build from a build.
 */

/** Replaced by `define` in vite.config.ts (`VITE_TARGET=desktop`); absent under the Node test runner. */
declare const __DESKTOP__: boolean | undefined;

/** Whether this bundle was built for the desktop app. False when the constant is absent. */
export const IS_DESKTOP_BUILD: boolean = typeof __DESKTOP__ !== "undefined" && __DESKTOP__;
