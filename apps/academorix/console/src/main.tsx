// ACA-2144: FIRST, before the router, analytics or error reporting read the address, an invite
// link's code is taken out of the address bar and held in memory (lib/invite-flow.ts).
import "./functions/invite-capture.function";
import "@fontsource/barlow/400.css";
import "@fontsource/barlow/500.css";
import "@fontsource/barlow/600.css";
import "@fontsource/barlow/700.css";
import "@fontsource/barlow-condensed/800.css";
import "@fontsource/barlow-condensed/800-italic.css";
import "@fontsource/barlow-condensed/900.css";
import "@fontsource/barlow-condensed/900-italic.css";
import "@fontsource/geist/400.css";
import "@fontsource/geist/600.css";
import "@fontsource/geist-mono/400.css";
// Cyrillic fallback for Barlow / Barlow Condensed (ACADEMORIX_CYRILLIC_FALLBACK). Each file is
// split per subset with unicode-range and Barlow leads the stacks, so Latin text never loads it.
import "@fontsource/roboto/400.css";
import "@fontsource/roboto/500.css";
import "@fontsource/roboto/600.css";
import "@fontsource/roboto/700.css";
import "@fontsource/roboto-condensed/800.css";
import "@fontsource/roboto-condensed/800-italic.css";
import "@fontsource/roboto-condensed/900.css";
import "@fontsource/roboto-condensed/900-italic.css";
// Self-hosted variable faces for the scripts of the newer languages (ur, fa, hi, bn, ml, zh-Hans): the
// per-script stacks in styles.css name them first; unicode-range keeps other pages from fetching them.
// Noto Sans SC's 101 rules (~31 KiB gzip) are not here: they load with the zh-Hans catalogue (lib/i18n.tsx).
import "@fontsource-variable/noto-sans-arabic/wght.css";
import "@fontsource-variable/vazirmatn/wght.css";
import "@fontsource-variable/noto-sans-devanagari/wght.css";
import "@fontsource-variable/noto-sans-bengali/wght.css";
import "@fontsource-variable/noto-sans-malayalam/wght.css";
import "./styles/styles.css";

import { installViteChunkReload } from "@academorix/chunk-reload";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router";

import { Providers } from "./app/providers";
import { prefetchRoute, router } from "./app/router";
import { installBackend } from "./functions/api.function";
import { installDesktopFeel } from "./functions/desktop-feel.function";
import { initErrorReporting } from "./functions/error-reporting.function";
import { installIdentity } from "./functions/identity.function";
import { startStrings } from "./components/i18n/i18n";
import { startConsoleNotice } from "./functions/console-notice";
import { captureInstallPrompt } from "./functions/install-prompt.function";
import { dropRetiredKeys } from "./functions/storage-housekeeping.function";

/** Wire the backend (this build's Encore API) BEFORE the first render, then render. */
function boot() {
  // The shell's strings first: English's is preloaded by index.html, the active language's starts now.
  void startStrings();
  initErrorReporting();
  // Desktop app only: no browser tells (a no-op in a browser; not in the web build at all).
  if (__DESKTOP__) installDesktopFeel();
  // A new deploy removed the chunk a lazy route needs: load the new build once per session, not a dead page.
  installViteChunkReload();
  // Keys this console no longer reads (the retired per-page Focus toggle): gone once per load.
  dropRetiredKeys();
  // Before React: Chromium fires the install prompt early and only once (11.17).
  captureInstallPrompt();
  installBackend();
  installIdentity();
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <Providers>
        <RouterProvider router={router} />
      </Providers>
    </StrictMode>,
  );
  // The DevTools warning, the desktop app's window included (ACA-2865): production builds only.
  startConsoleNotice(import.meta.env.PROD);
}

/**
 * Warm the sign-in and dashboard chunks once the page is idle, and any link on hover / focus. The
 * settings window too: it opens from the account menu (no link to hover), and its first open must
 * show the window over the page, not a wait (ui.md 5e Overlays).
 */
function warmRoutes() {
  const idle = window.requestIdleCallback ?? ((cb: () => void) => window.setTimeout(cb, 1500));
  idle(() => {
    prefetchRoute("/sign-in");
    prefetchRoute("/");
    prefetchRoute("/settings");
  });
  const onIntent = (e: Event) => {
    const a = (e.target as Element | null)?.closest?.("a[href^='/']");
    if (a instanceof HTMLAnchorElement) prefetchRoute(a.pathname);
  };
  document.addEventListener("pointerover", onIntent, { passive: true });
  document.addEventListener("focusin", onIntent);
}

boot();
warmRoutes();
