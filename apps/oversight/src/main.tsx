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
import "./styles.css";
import "./styles-languages.css";

import { installViteChunkReload } from "@academorix/chunk-reload";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App } from "./app";
import { loadApi } from "./lib/backend";
import { startConsoleNotice } from "./lib/console-notice";
import { mustStop } from "./lib/config-failure";
import { installGlobalErrorReporting } from "./lib/error-reporting";
import { buildId, config, configProblems, isDemo } from "./lib/mode";
import { registerWorker } from "./lib/pwa";
import { afterFirstPaint, startErrorReporter } from "./lib/sentry";
import { announceUpdate } from "./lib/update-ready";

// A new deploy removed the chunk a lazy route needs: load the new build once per session, before any import().
installViteChunkReload();

// Faults nobody caught reach the one reporter (`lib/error-reporting.ts`).
installGlobalErrorReporting(window);
// The reporter itself when this build has a DSN (ADR 0008, `lib/sentry.ts`): the SDK loads after the first paint,
// never in the first load, and a fault before then waits in a short queue. Without a DSN nothing is reported.
if (config.reporterDsn)
  void startErrorReporter(
    { dsn: config.reporterDsn, release: buildId, environment: config.mode },
    () => import("./lib/sentry-sdk"),
    afterFirstPaint,
  );

if (mustStop(configProblems, config.mode)) {
  // A wrong setting of this build (production: any; demo: an unknown mode word) says which one and stops.
  const { showConfigFailure } = await import("./config-failure");
  await showConfigFailure(configProblems);
} else {
  // The demo's simulated device proofs (a signature and a handshake code anyone can write): their own chunk,
  // loaded here only in a demo build, so a production build holds none (`src/demo/device-proofs.ts`).
  if (isDemo) await import("./demo/device-proofs");
  // The client of this build (the fixture is its own chunk, loaded here only in a demo build).
  const api = await loadApi();

  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <App api={api} />
    </StrictMode>,
  );

  // The DevTools warning (ACA-2865): a production build that is not the demo, as for the worker below.
  startConsoleNotice(!isDemo && !import.meta.env.DEV);

  // The offline worker (production build only; `lib/pwa.ts`): after the first paint, never in its way.
  void registerWorker({
    production: !isDemo && !import.meta.env.DEV,
    buildId,
    navigator,
    secure: window.isSecureContext,
    onUpdateReady: announceUpdate,
  });
}
