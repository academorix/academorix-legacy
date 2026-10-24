// Its own module so the shell can call rememberRoute without loading the settings registry.
const LAST_KEY = "academorix.console.lastRoute";

/** Remember the last route outside settings (for "← Settings"). Called by ConsoleShell. */
export function rememberRoute(pathname: string, search: string) {
  if (pathname.startsWith("/settings")) return;
  try {
    window.sessionStorage.setItem(LAST_KEY, pathname + search);
  } catch {
    /* storage blocked */
  }
}

export function lastRoute(): string {
  try {
    return window.sessionStorage.getItem(LAST_KEY) ?? "/";
  } catch {
    return "/";
  }
}
