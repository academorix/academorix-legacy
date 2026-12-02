import "@fontsource/barlow/400.css";
import "@fontsource/barlow/500.css";
import "@fontsource/barlow/600.css";
import "@fontsource/barlow/700.css";
import "@fontsource/barlow-condensed/800.css";
import "@fontsource/barlow-condensed/800-italic.css";
import "@fontsource/barlow-condensed/900.css";
import "@fontsource/barlow-condensed/900-italic.css";
// Self-hosted variable faces for the scripts of the newer languages (ur, fa, hi, bn, ml, zh-Hans): the per-script
// stacks in @academorix/theming's roles.css name them first; unicode-range keeps other pages from fetching them.
// Noto Sans SC's rules load with the zh-Hans catalogue (components/i18n/venue-i18n.tsx).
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
import { router } from "./app/router";
import { installBackend } from "./functions/backend.function";

/** Wire the backend (this build's Encore API) BEFORE the first render, then render. */
function boot() {
  // A new deploy removed the chunk a lazy route needs: load the new build once per session, not a dead page.
  installViteChunkReload();
  installBackend();
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <Providers>
        <RouterProvider router={router} />
      </Providers>
    </StrictMode>,
  );
}

boot();
