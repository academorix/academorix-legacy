import type { AcademorixClient } from "@academorix/api";
import { createFixtureClient } from "@academorix/api/fixtures";

import type * as LiveModule from "./live";

type Live = typeof LiveModule;

/**
 * The one client the app talks to. Default: the in-memory fixture adapter (Elite Sports
 * Academy). With `EXPO_PUBLIC_API_MODE=http` + `EXPO_PUBLIC_API_URL`, the Encore adapter
 * (`./live`): each method from its endpoint where one exists, from the fixture otherwise.
 * Screens never change. `./live` is only evaluated in http mode.
 */
const live: Live["backend"] =
  process.env.EXPO_PUBLIC_API_MODE === "http"
    ? // eslint-disable-next-line @typescript-eslint/no-require-imports
      (require("./live") as Live).backend
    : null;

/** The live backend (API origin, http client, Better Auth identity) — null on fixtures. */
export const liveBackend = live;

export const api: AcademorixClient = live?.api ?? createFixtureClient({ latencyMs: 350 });
