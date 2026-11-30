import type { SplashAcademy } from "@/components/boot-splash/boot-splash";
import { cachedBootstrap } from "@/functions/remote-config.function";

/**
 * The academy for the loading screen: the Bootstrap Config this browser had stored when the page
 * started, which is what the page's own boot markup read (index.html). Taken once, so the screen
 * shows the same academy (or Academorix) from first paint until the console is ready: while the
 * language catalogue loads (lib/i18n.tsx) and while the session resolves (app/root.tsx).
 */
export const BOOT_ACADEMY: SplashAcademy | null = (() => {
  const a = cachedBootstrap()?.payload.academy;
  if (!a?.name) return null;
  const https = (v: string | null | undefined) => (v?.startsWith("https://") ? v : null);
  return { name: a.name, light: https(a.logo?.light), dark: https(a.logo?.dark) };
})();
