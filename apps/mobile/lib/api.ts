import type { AcademorixClient } from "@academorix/api";
import { createUnavailableClient } from "@academorix/api/http";

import { CONFIG_ERROR } from "./config";
import type * as FixturesModule from "./fixtures";
import type * as LiveModule from "./live";

type Live = typeof LiveModule;
type Fixtures = typeof FixturesModule;

/**
 * The one client the app talks to.
 *
 *   development (default)  the in-memory fixture adapter (Elite Sports Academy). With
 *                          `EXPO_PUBLIC_API_MODE=http` + `EXPO_PUBLIC_API_URL`, the Encore
 *                          adapter (`./live`): each method from its endpoint where one exists,
 *                          from the fixture otherwise. Screens never change.
 *   staging / production   `EXPO_PUBLIC_APP_ENV=staging|production` builds are http and
 *                          `strict`: a method without an endpoint is a clear "not available"
 *                          error, never demo data, and `./fixtures` is not in the bundle.
 *
 * The comparisons are literal on purpose: Metro inlines `EXPO_PUBLIC_*` and folds the dead
 * branch away before it collects `require`s, so a strict build never bundles the fixtures.
 */
const live: Live["backend"] =
  process.env.EXPO_PUBLIC_API_MODE === "http"
    ? // eslint-disable-next-line @typescript-eslint/no-require-imports
      (require("./live") as Live).backend
    : null;

/** The live backend (API origin, http client, Better Auth identity) — null on fixtures. */
export const liveBackend = live;

/** The demo-data module: only in builds that allow fixtures, and only when not live. */
export const fixtures: Fixtures | null =
  process.env.EXPO_PUBLIC_APP_ENV === "production" || process.env.EXPO_PUBLIC_APP_ENV === "staging"
    ? null
    : live
      ? null
      : // eslint-disable-next-line @typescript-eslint/no-require-imports
        (require("./fixtures") as Fixtures);

/**
 * A strict build without a backend gets a client that refuses everything (the root layout
 * renders `CONFIG_ERROR` instead), never a fixture.
 */
export const api: AcademorixClient =
  live?.api ??
  fixtures?.createFixtureApi() ??
  createUnavailableClient(CONFIG_ERROR ?? "No backend is configured for this build.");
