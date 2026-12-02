import type { SplashAcademy } from "@academorix/web-ui";

/*
 * The academy for the loading screen: the Bootstrap Config this browser had stored when the page started (the
 * console writes it under this key on the same origin), which is what the page's own boot markup read
 * (index.html). Taken once, so the screen shows the same academy (or Academorix) from first paint until the app
 * is ready.
 */
const BOOTSTRAP_KEY = "academorix.config.bootstrap";

interface StoredBootstrap {
  payload?: {
    academy?: { name?: string; logo?: { light?: string | null; dark?: string | null } } | null;
  };
}

const https = (v: string | null | undefined) => (v?.startsWith("https://") ? v : null);

export const BOOT_ACADEMY: SplashAcademy | null = (() => {
  try {
    const stored = JSON.parse(
      window.localStorage.getItem(BOOTSTRAP_KEY) ?? "null",
    ) as StoredBootstrap | null;
    const academy = stored?.payload?.academy;
    if (!academy?.name) return null;
    return {
      name: academy.name,
      light: https(academy.logo?.light),
      dark: https(academy.logo?.dark),
    };
  } catch {
    return null;
  }
})();
