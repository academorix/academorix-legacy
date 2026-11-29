import "@fontsource/barlow/400.css";
import "@fontsource/barlow/500.css";
import "@fontsource/barlow/600.css";
import "@fontsource/barlow/700.css";
import "@fontsource/barlow-condensed/800.css";
import "@fontsource/barlow-condensed/800-italic.css";
import "@fontsource/barlow-condensed/900-italic.css";
import "@fontsource/barlow-condensed/900.css";
import "@fontsource/geist/500.css";
import "@fontsource/geist/600.css";
import "@fontsource/geist/700.css";
import "./styles/styles.css";
import "./styles/styles-languages.css";

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App } from "./app";
import { loadApi } from "./functions/backend";
import { mustStop } from "./functions/config-failure";
import { installGlobalErrorReporting } from "./functions/error-reporting";
import { buildId, config, configProblems, isDemo } from "./functions/mode";
import { registerWorker } from "./functions/pwa";
import { announceUpdate } from "./functions/update-ready";

// Faults nobody caught reach the one reporter (a no-op until one is wired, `functions/error-reporting.ts`).
installGlobalErrorReporting(window);

if (mustStop(configProblems, config.mode)) {
  // A wrong setting of this build (production: any; demo: an unknown mode word) says which one and stops.
  const { showConfigFailure } = await import("./boot/config-failure");
  await showConfigFailure(configProblems);
} else {
  // The demo's simulated device proofs (a signature and a handshake code anyone can write): their own chunk,
  // loaded here only in a demo build, so a production build holds none (`src/functions/demo/device-proofs.ts`).
  if (isDemo) await import("./functions/demo/device-proofs");
  // The client of this build (the fixture is its own chunk, loaded here only in a demo build).
  const api = await loadApi();

  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <App api={api} />
    </StrictMode>,
  );

  // The offline worker (production build only; `functions/pwa.ts`): after the first paint, never in its way.
  void registerWorker({
    production: !isDemo && !import.meta.env.DEV,
    buildId,
    navigator,
    secure: window.isSecureContext,
    onUpdateReady: announceUpdate,
  });
}
