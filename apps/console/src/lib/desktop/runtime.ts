/*
 * The desktop shell's seam (docs/adr/0023, spec 059). The console is one codebase: the web build and
 * the Tauri build differ only in what this module answers.
 *
 *   IS_DESKTOP_BUILD  a build-time constant (`VITE_TARGET=desktop`, which `tauri.conf.json`'s
 *                     before-build / before-dev commands set), so the web bundle drops every desktop
 *                     branch (the keychain token store, the browser sign-in screen, the kiosk entry).
 *   isDesktop()       also true at run time: the page really runs inside the Tauri webview.
 *
 * Everything native goes through `invoke` (our own commands, each one listed in
 * `src-tauri/build.rs` and allowed per window in `capabilities/`) or `listen` (events the Rust side
 * emits). Tauri's `withGlobalTauri` puts `__TAURI__` on the page, so the console bundles no
 * `@tauri-apps/*` package and a browser simply has no such object.
 */

import { normaliseConsoleEnv, resolveConsoleApex } from "../console-hosts.ts";

/** Replaced by `define` in vite.config.ts (`VITE_TARGET=desktop`); absent under the Node test runner. */
declare const __DESKTOP__: boolean | undefined;

type Invoke = (command: string, args?: Record<string, unknown>) => Promise<unknown>;
type Listen = (event: string, handler: (e: { payload: unknown }) => void) => Promise<() => void>;
interface TauriGlobal {
  core?: { invoke?: Invoke };
  event?: { listen?: Listen };
  window?: { getCurrentWindow?: () => { label?: string } };
}

const tauri = (): TauriGlobal | undefined => (globalThis as { __TAURI__?: TauriGlobal }).__TAURI__;

/**
 * Whether this bundle was built for the desktop app. A literal in the build (so the web bundle
 * drops every desktop branch); false when the constant is absent.
 */
export const IS_DESKTOP_BUILD: boolean = typeof __DESKTOP__ !== "undefined" && __DESKTOP__;

/** True inside the Tauri webview of a desktop build. */
export function isDesktop(): boolean {
  return IS_DESKTOP_BUILD && typeof tauri()?.core?.invoke === "function";
}

/**
 * The web console's origin, where the system browser signs the member in. `VITE_CONSOLE_URL`
 * overrides it (a staging stack on another host); otherwise it is the console host this build
 * already knows for its channel (`console-hosts.ts`, the same apex the workspace links use), and
 * a development build points at the dev server (`pnpm dev:desktop`). Public build config.
 */
export function consoleOrigin(env: Record<string, string | undefined>): string | null {
  const explicit = env.VITE_CONSOLE_URL?.trim();
  try {
    if (explicit) return new URL(explicit).origin;
    const channel = normaliseConsoleEnv(env.VITE_APP_ENV);
    if (channel === "development") return "http://localhost:3200";
    return `https://${resolveConsoleApex(channel, env.VITE_CONSOLE_APEX)}`;
  } catch {
    return null;
  }
}

export const CONSOLE_ORIGIN: string | null = consoleOrigin(
  (import.meta as { env?: Record<string, string | undefined> }).env ?? {},
);

/** Run one of our Rust commands. Rejects with the command's own message string. */
export async function invoke<T = void>(
  command: string,
  args?: Record<string, unknown>,
): Promise<T> {
  const call = tauri()?.core?.invoke;
  if (!call) throw new Error("Not running in the desktop app.");
  return (await call(command, args)) as T;
}

/** Subscribe to an event the Rust side emits. Resolves to the unsubscribe function. */
export async function listen<T>(event: string, handler: (payload: T) => void): Promise<() => void> {
  const on = tauri()?.event?.listen;
  if (!on) return () => {};
  return on(event, (e) => handler(e.payload as T));
}

/** The label of this webview's window (`main`, `kiosk`), as set in `src-tauri`. */
export function windowLabel(): string {
  return tauri()?.window?.getCurrentWindow?.().label ?? "main";
}
