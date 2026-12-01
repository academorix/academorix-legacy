// Desktop-only code in the console build (console bundle diet, round 2; CTO ruling 28 Nov).
// The Electron app (apps/desktop, ACA-1201) builds the console the same way with
// `ACADEMORIX_DESKTOP_SHELL=electron` (`pnpm build:desktop:electron`), so both shells share one flag.
//
// The desktop app (Tauri, `src-tauri`) builds the console itself, through `beforeBuildCommand`
// (`pnpm build:desktop`) and `beforeDevCommand`, and Tauri's CLI sets `TAURI_ENV_PLATFORM` for
// those commands (`desktop-release.yml`, `desktop-e2e.yml` and `pnpm tauri:build` all build that
// way). Only that build carries the shell's own code: the native menu, the first-run welcome,
// sign-in through the system browser and the keychain token, the shell's live sockets, the window
// feel and the desktop strings. vite.config.ts defines `__DESKTOP__` from `desktopBuild`, so in the
// web console every import of that code folds away; `scripts/no-desktop-in-web.mjs` then scans a
// web `dist` for the markers below. What the web console needs stays in both builds: the
// `/desktop/authorize` page (the browser half of the app's sign-in), `lib/desktop-env.ts` and the
// shell bridge web pages call (`lib/desktop.ts`, a no-op in a browser). Their Electron half (the
// desktop layer, `lib/electron-commands.ts`) sits behind `__DESKTOP__` and folds away with it.

/**
 * Which desktop shell this build is for: Tauri's CLI is running it (`TAURI_ENV_PLATFORM`), or the
 * Electron app's build asked for it (`ACADEMORIX_DESKTOP_SHELL=electron`, `pnpm build:desktop:electron`,
 * apps/desktop README "Building"); null for the web console.
 */
export function desktopShell(
  env: Readonly<Record<string, string | undefined>>,
): "tauri" | "electron" | null {
  if ((env.TAURI_ENV_PLATFORM ?? "").trim() !== "") return "tauri";
  if ((env.ACADEMORIX_DESKTOP_SHELL ?? "").trim().toLowerCase() === "electron") return "electron";
  return null;
}

/** Whether this build is a desktop app's (Tauri or Electron): it carries the desktop-only code. */
export function desktopBuild(env: Readonly<Record<string, string | undefined>>): boolean {
  return desktopShell(env) !== null;
}

/** The desktop-only modules: no web source map may list one. */
export const DESKTOP_ONLY_SOURCES: readonly string[] = [
  "src/components/onboarding/desktop-welcome.tsx",
  "src/functions/desktop-welcome-model.function.ts",
  "src/components/dashboard/desktop-menu.tsx",
  "src/components/auth/desktop-browser-sign-in.tsx",
  "src/components/auth/desktop-passkey-note.tsx",
  "src/components/platform/desktop-shell-preferences.tsx",
  "src/components/platform/command-center/desktop-shortcuts.tsx",
  "src/functions/desktop-i18n.function.ts",
  "src/desktop-strings/",
  "src/desktop-assets/",
  "src/functions/desktop-auth.function.ts",
  "src/functions/desktop-socket.function.ts",
  "src/functions/desktop-feel.function.ts",
  "src/functions/desktop-feel-model.function.ts",
  "src/functions/desktop-session-end.function.ts",
  "src/lib/electron-shell.ts",
  "src/lib/electron-session.ts",
  "src/lib/electron-commands.ts",
  "src/lib/electron-launcher-model.ts",
  "src/components/dashboard/electron-launcher.tsx",
];

/**
 * Text no web bundle holds: the shell commands only desktop code calls (keychain token, system
 * browser sign-in, live sockets, window theme), the desktop sign-in's test id and the desktop
 * strings' keys.
 */
export const DESKTOP_MARKERS: readonly string[] = [
  "auth_get_token",
  "auth_open_browser",
  "live_connect",
  "desktop_set_theme",
  "desktop-sign-in-browser",
  "console.desktop.menu.",
  "academorixDesktop",
  "auth.sign_out",
  "launcher.set_today",
  "welcome.status",
  "menu.set_typing",
  "shell.set_open_at_login",
  "notify.allow",
  "shell.ready",
];

export interface DistFile {
  path: string;
  text: string;
}

export interface DesktopLeak {
  path: string;
  marker: string;
}

/** Every desktop marker in a web `dist`, and every source map that lists a desktop-only module. */
export function desktopLeaks(files: readonly DistFile[]): DesktopLeak[] {
  const leaks: DesktopLeak[] = [];
  for (const f of files) {
    if (f.path.endsWith(".map")) {
      for (const source of mapSources(f.text))
        for (const only of DESKTOP_ONLY_SOURCES)
          if (source.includes(only)) leaks.push({ path: f.path, marker: source });
      continue;
    }
    for (const marker of DESKTOP_MARKERS)
      if (f.text.includes(marker)) leaks.push({ path: f.path, marker });
  }
  return leaks;
}

/** A source map's `sources`, or none when the text is not a map. */
function mapSources(text: string): string[] {
  try {
    const map: unknown = JSON.parse(text);
    if (!map || typeof map !== "object" || !("sources" in map) || !Array.isArray(map.sources))
      return [];
    return map.sources.filter((s): s is string => typeof s === "string");
  } catch {
    return [];
  }
}
