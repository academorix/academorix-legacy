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

import { installViteChunkReload } from "@academorix/chunk-reload";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App } from "./app";
import { startStrings } from "./components/i18n/i18n";
import { loadApi } from "./functions/backend.function";
import { startConsoleNotice } from "./functions/console-notice";
import { mustStop } from "./functions/config-failure.function";
import { installGlobalErrorReporting } from "./functions/error-reporting.function";
import { buildId, config, configProblems, isDemo } from "./functions/mode.function";
import { registerWorker } from "./functions/pwa.function";
import { afterFirstPaint, startErrorReporter } from "./functions/sentry";
import { announceUpdate } from "./functions/update-ready.function";

// A new deploy removed the chunk a lazy route needs: load the new build once per session, before any import().
installViteChunkReload();

// The strings first (ACA-836): English's core is preloaded by index.html and the saved language's starts now,
// while the client below is still loading; the app paints once both are in (`OversightI18n`).
void startStrings();

// Faults nobody caught reach the one reporter (`functions/error-reporting.function.ts`).
installGlobalErrorReporting(window);
// The reporter itself when this build has a DSN (ADR 0008, `functions/sentry.ts`): the SDK loads after the first paint,
// never in the first load, and a fault before then waits in a short queue. Without a DSN nothing is reported.
if (config.reporterDsn)
  void startErrorReporter(
    { dsn: config.reporterDsn, release: buildId, environment: config.mode },
    () => import("./functions/sentry-sdk"),
    afterFirstPaint,
  );

if (mustStop(configProblems, config.mode)) {
  // A wrong setting of this build (production: any; demo: an unknown mode word) says which one and stops.
  const { showConfigFailure } = await import("./functions/boot/config-failure.function");
  await showConfigFailure(configProblems);
} else {
  // The demo's simulated device proofs (a signature and a handshake code anyone can write): their own chunk,
  // loaded here only in a demo build, so a production build holds none (`src/functions/demo/device-proofs.function.ts`).
  if (isDemo) await import("./functions/demo/device-proofs.function");
  // The client of this build (the fixture is its own chunk, loaded here only in a demo build).
  const api = await loadApi();

  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <App api={api} />
    </StrictMode>,
  );

  // The DevTools warning (ACA-2865): a production build that is not the demo, as for the worker below.
  startConsoleNotice(!isDemo && !import.meta.env.DEV);

  // The offline worker (production build only; `functions/pwa.function.ts`): after the first paint, never in its way.
  void registerWorker({
    production: !isDemo && !import.meta.env.DEV,
    buildId,
    navigator,
    secure: window.isSecureContext,
    onUpdateReady: announceUpdate,
  });
}
