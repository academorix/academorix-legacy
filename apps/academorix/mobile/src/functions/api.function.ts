import type { AcademorixClient } from "@academorix/api";
import { createUnavailableClient } from "@academorix/api/http";

import { CONFIG_ERROR } from "./config.function";
import { backend } from "./live.function";

/**
 * The one client the app talks to: the Encore API of this build's environment
 * (`EXPO_PUBLIC_APP_ENV` → `EXPO_PUBLIC_API_URL`, local Encore by default in development).
 * There is no demo data: a method without an endpoint answers "not available", and a build
 * without a usable API origin gets a client that refuses everything while the root layout
 * renders `CONFIG_ERROR`.
 */
export { backend };

export const api: AcademorixClient =
  backend?.api ??
  createUnavailableClient(CONFIG_ERROR ?? "No backend is configured for this build.");
