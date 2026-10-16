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
import "./styles.css";

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router";

import { Providers } from "./app/providers";
import { prefetchRoute, router } from "./app/router";
import { installBackend } from "./lib/api";
import { API_MODE } from "./lib/config";
import { installIdentity } from "./lib/identity";
import { primeHostWorkspace, resolveHostWorkspace } from "./lib/workspace-host";

/** Wire the backend (this build's Encore API) BEFORE the first render, then render. */
async function boot() {
  installBackend();
  installIdentity();

  // Resolve workspace hint from the host (custom domain) before the first render.
  if (typeof window !== "undefined" && API_MODE.mode === "http") {
    const slug = await resolveHostWorkspace(
      window.location.host,
      window.location.search,
      fetch,
      API_MODE.baseURL,
    );
    if (slug) primeHostWorkspace(slug);
  }

  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <Providers>
        <RouterProvider router={router} />
      </Providers>
    </StrictMode>,
  );
}

/** Warm the sign-in and dashboard chunks once the page is idle, and any link on hover / focus. */
function warmRoutes() {
  const idle = window.requestIdleCallback ?? ((cb: () => void) => window.setTimeout(cb, 1500));
  idle(() => {
    prefetchRoute("/sign-in");
    prefetchRoute("/");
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
